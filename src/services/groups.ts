import type { Group, PrismaClient, Tariff } from '@prisma/client';
import { InputFile, type Api } from 'grammy';
import type { Chat, ChatMember } from 'grammy/types';
import type { Logger } from '../logger';

export const DEFAULT_TARIFFS: ReadonlyArray<{ hours: number; price: number }> = [
  { hours: 6, price: 25_000 },
  { hours: 12, price: 45_000 },
  { hours: 24, price: 80_000 },
];

const CACHE_MS = 30_000;
const ADMINS_TTL_MS = 10 * 60_000;
/** Title, photo and member count are re-read from Telegram at most this often. */
const REFRESH_EVERY_MS = 15 * 60_000;

export type Downloader = (fileId: string) => Promise<Buffer | null>;

export type GroupWithTariffs = Group & { tariffs: Tariff[] };

/** Groups the bot guards: registry, Telegram info (title, photo, members), group admins, tariffs. */
export class GroupService {
  private byChatId = new Map<string, Group>();
  private byId = new Map<number, Group>();
  private loadedAt = 0;
  private chatAdmins = new Map<string, { ids: Set<number>; at: number }>();

  constructor(
    private readonly prisma: PrismaClient,
    private readonly api: Api,
    private readonly botId: number,
    private readonly logger: Logger,
    private readonly download: Downloader,
  ) {}

  // ───────────────────────── cache ─────────────────────────

  private async load(): Promise<void> {
    if (Date.now() - this.loadedAt < CACHE_MS) return;
    const rows = await this.prisma.group.findMany({ orderBy: [{ position: 'asc' }, { id: 'asc' }] });
    this.byChatId = new Map(rows.map((g) => [String(g.chatId), g]));
    this.byId = new Map(rows.map((g) => [g.id, g]));
    this.loadedAt = Date.now();
  }

  invalidate(): void {
    this.loadedAt = 0;
  }

  async byChat(chatId: number | bigint): Promise<Group | undefined> {
    await this.load();
    return this.byChatId.get(String(chatId));
  }

  async get(id: number): Promise<Group | undefined> {
    await this.load();
    return this.byId.get(id);
  }

  async all(): Promise<Group[]> {
    await this.load();
    return [...this.byId.values()];
  }

  /** Groups where subscriptions are enforced. */
  async working(): Promise<Group[]> {
    return (await this.all()).filter((g) => g.approved && !g.leftAt);
  }

  /** Groups offered to advertisers in the showcase. */
  async listed(): Promise<Group[]> {
    return (await this.working()).filter((g) => g.listed);
  }

  withTariffs(id: number): Promise<GroupWithTariffs | null> {
    return this.prisma.group.findUnique({ where: { id }, include: { tariffs: { orderBy: { hours: 'asc' } } } });
  }

  // ───────────────────────── registration ─────────────────────────

  /**
   * The bot's own membership in a group changed (my_chat_member). Creates the group on first sight.
   * A group is approved automatically only when a bot admin added the bot; otherwise an owner decides.
   */
  async onBotMember(chat: Chat, member: ChatMember, byAdmin: boolean, byUserId: number): Promise<{ group: Group; created: boolean }> {
    const title = 'title' in chat && chat.title ? chat.title : 'Guruh';
    const username = 'username' in chat ? (chat.username ?? null) : null;
    const isAdmin = member.status === 'administrator';
    const gone = member.status === 'left' || member.status === 'kicked';
    const canDelete = member.status === 'administrator' && !!member.can_delete_messages;
    const existing = await this.prisma.group.findUnique({ where: { chatId: BigInt(chat.id) } });
    let group: Group;
    if (existing) {
      group = await this.prisma.group.update({
        where: { id: existing.id },
        data: {
          title,
          username,
          botIsAdmin: isAdmin,
          botCanDelete: canDelete,
          leftAt: gone ? new Date() : null,
          // Re-added by an admin after being removed → working again.
          approved: existing.approved || (byAdmin && !gone),
        },
      });
    } else {
      group = await this.prisma.group.create({
        data: {
          chatId: BigInt(chat.id),
          title,
          username,
          botIsAdmin: isAdmin,
          botCanDelete: canDelete,
          leftAt: gone ? new Date() : null,
          approved: byAdmin && !gone,
          addedById: BigInt(byUserId),
          tariffs: { create: DEFAULT_TARIFFS.map((t) => ({ ...t })) },
        },
      });
    }
    this.invalidate();
    return { group, created: !existing };
  }

  /** «Group → supergroup» upgrade gives the chat a new id. */
  async migrate(oldChatId: number, newChatId: number): Promise<void> {
    const old = await this.prisma.group.findUnique({ where: { chatId: BigInt(oldChatId) } });
    if (!old) return;
    const dup = await this.prisma.group.findUnique({ where: { chatId: BigInt(newChatId) }, include: { _count: { select: { orders: true } } } });
    if (dup && dup.id !== old.id) {
      if (dup._count.orders > 0) return; // both have history — leave as is, admins can tidy up
      await this.prisma.group.delete({ where: { id: dup.id } });
    }
    await this.prisma.group.update({ where: { id: old.id }, data: { chatId: BigInt(newChatId) } });
    this.invalidate();
  }

  async update(id: number, data: Partial<Pick<Group, 'approved' | 'listed' | 'announce' | 'slots' | 'about' | 'bannerFileId' | 'position'>>): Promise<Group> {
    const g = await this.prisma.group.update({ where: { id }, data });
    this.invalidate();
    return g;
  }

  async remove(id: number): Promise<void> {
    await this.prisma.group.delete({ where: { id } });
    this.invalidate();
  }

  // ───────────────────────── Telegram info ─────────────────────────

  /** Re-reads title, photo, invite link, member count and the bot's rights. Never throws. */
  async refresh(g: Group, force = false): Promise<Group> {
    if (!force && g.refreshedAt && Date.now() - g.refreshedAt.getTime() < REFRESH_EVERY_MS) return g;
    const data: Partial<Group> = { refreshedAt: new Date() };
    try {
      const chat = await this.api.getChat(Number(g.chatId));
      if ('title' in chat && chat.title) data.title = chat.title;
      data.username = 'username' in chat ? (chat.username ?? null) : null;
      if (chat.invite_link) data.inviteLink = chat.invite_link;
      const unique = chat.photo?.big_file_unique_id ?? null;
      data.photoSrcId = chat.photo?.big_file_id ?? null;
      if (unique !== g.photoUniqueId) {
        data.photoUniqueId = unique;
        data.photoFileId = null; // a new photo → upload it again on the next showcase
      }
    } catch (err) {
      this.logger.warn({ err: String(err), chat: String(g.chatId) }, 'getChat failed');
    }
    try {
      data.memberCount = await this.api.getChatMemberCount(Number(g.chatId));
    } catch {
      /* keep the old number */
    }
    try {
      const me = await this.api.getChatMember(Number(g.chatId), this.botId);
      data.botIsAdmin = me.status === 'administrator';
      data.botCanDelete = me.status === 'administrator' && !!me.can_delete_messages;
      if (me.status === 'left' || me.status === 'kicked') data.leftAt = g.leftAt ?? new Date();
    } catch {
      /* chat unreachable — keep the flags */
    }
    if (!data.inviteLink && !data.username && !g.inviteLink && data.botIsAdmin) {
      try {
        // An extra link for the showcase — exportChatInviteLink would revoke the group's own primary link.
        data.inviteLink = (await this.api.createChatInviteLink(Number(g.chatId), { name: 'Guruh boost vitrina' })).invite_link;
      } catch {
        /* no «invite users» right */
      }
    }
    const fresh = await this.prisma.group.update({ where: { id: g.id }, data });
    this.invalidate();
    return fresh;
  }

  /** Public link for the showcase: t.me/username or an invite link. */
  link(g: Group): string | null {
    if (g.username) return `https://t.me/${g.username}`;
    return g.inviteLink;
  }

  /**
   * Picture for the showcase: the admin's banner, our copy of the chat photo, or the chat photo
   * itself as an upload (Telegram does not let bots re-send a chat-photo file_id).
   */
  async picture(g: Group): Promise<string | InputFile | null> {
    if (g.bannerFileId) return g.bannerFileId;
    if (g.photoFileId) return g.photoFileId;
    if (!g.photoSrcId) return null;
    const buf = await this.download(g.photoSrcId).catch(() => null);
    return buf ? new InputFile(buf, 'group.jpg') : null;
  }

  /** Remembers the file_id Telegram gave our uploaded copy of the chat photo. */
  async savePhotoCopy(id: number, fileId: string): Promise<void> {
    await this.prisma.group.update({ where: { id }, data: { photoFileId: fileId } });
    this.invalidate();
  }

  // ───────────────────────── group admins ─────────────────────────

  /** Group admins write freely. Cached for 10 minutes; on error nobody is treated as admin. */
  async isChatAdmin(chatId: number | bigint, userId: number): Promise<boolean> {
    const key = String(chatId);
    const hit = this.chatAdmins.get(key);
    if (hit && Date.now() - hit.at < ADMINS_TTL_MS) return hit.ids.has(userId);
    try {
      const list = await this.api.getChatAdministrators(Number(chatId));
      const ids = new Set(list.map((m) => m.user.id));
      this.chatAdmins.set(key, { ids, at: Date.now() });
      return ids.has(userId);
    } catch {
      this.chatAdmins.set(key, { ids: new Set(), at: Date.now() - ADMINS_TTL_MS + 60_000 });
      return false;
    }
  }

  forgetChatAdmins(chatId: number | bigint): void {
    this.chatAdmins.delete(String(chatId));
  }

  // ───────────────────────── tariffs ─────────────────────────

  tariffs(groupId: number): Promise<Tariff[]> {
    return this.prisma.tariff.findMany({ where: { groupId }, orderBy: { hours: 'asc' } });
  }

  tariff(id: number): Promise<Tariff | null> {
    return this.prisma.tariff.findUnique({ where: { id } });
  }

  async upsertTariff(groupId: number, hours: number, price: number): Promise<Tariff> {
    return this.prisma.tariff.upsert({
      where: { groupId_hours: { groupId, hours } },
      create: { groupId, hours, price },
      update: { price },
    });
  }

  async setTariffPrice(id: number, price: number): Promise<Tariff> {
    return this.prisma.tariff.update({ where: { id }, data: { price } });
  }

  async removeTariff(id: number): Promise<void> {
    await this.prisma.tariff.deleteMany({ where: { id } });
  }
}

import { PrismaClient } from '@prisma/client';
import { Bot } from 'grammy';
import type { UserFromGetMe } from 'grammy/types';
import pino from 'pino';
import { setupBot } from '../src/bot';
import type { BotContext } from '../src/bot/context';
import { createServices, type Services } from '../src/services';

export const prisma = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL });

export async function resetDb(): Promise<void> {
  await prisma.$executeRawUnsafe(
    'TRUNCATE order_prompts, orders, tariffs, groups, group_daily_stats, group_daily_users, cleanup_tasks, admins, settings, user_states, broadcasts, users RESTART IDENTITY CASCADE',
  );
}

export const ME: UserFromGetMe = {
  id: 9000,
  is_bot: true,
  first_name: 'Guruh boost',
  username: 'guruhboostbot',
  can_join_groups: true,
  can_read_all_group_messages: false,
  supports_inline_queries: false,
  can_connect_to_business: false,
  has_main_web_app: false,
} as UserFromGetMe;

export type TgUser = { id: number; is_bot: boolean; first_name: string; username?: string };
export const OWNER: TgUser = { id: 100000001, is_bot: false, first_name: 'Owner' };
export const ADMIN2: TgUser = { id: 555, is_bot: false, first_name: 'Sardor' };
export const CLIENT: TgUser = { id: 111, is_bot: false, first_name: 'Ali', username: 'ali_kanal' };
export const CLIENT2: TgUser = { id: 222, is_bot: false, first_name: 'Vali' };
export const MEMBER: TgUser = { id: 333, is_bot: false, first_name: 'Guli' };
export const MEMBER2: TgUser = { id: 444, is_bot: false, first_name: 'Zarina' };

export const GROUP = { id: -1001000000001, type: 'supergroup' as const, title: 'Savdo guruhi', username: 'savdo_guruhi' };
export const CHANNEL = { id: -1002000000001, type: 'channel' as const, title: 'Ali kanali', username: 'ali_channel' };
export const CHANNEL2 = { id: -1002000000002, type: 'channel' as const, title: 'Vali kanali', username: 'vali_channel' };
export const PRIVATE_CHANNEL = { id: -1002000000003, type: 'channel' as const, title: 'Yopiq kanal' };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Payload = any;
export type Call = { method: string; payload: Payload };
export type Handler = (payload: Payload) => unknown;

export function fail(code: number, description: string, retryAfter?: number) {
  return { __error: { error_code: code, description, parameters: retryAfter ? { retry_after: retryAfter } : undefined } };
}

let seq = 1;
const next = () => seq++;

const ADMIN_RIGHTS = {
  can_be_edited: false,
  is_anonymous: false,
  can_manage_chat: true,
  can_delete_messages: true,
  can_manage_video_chats: false,
  can_restrict_members: false,
  can_promote_members: false,
  can_change_info: false,
  can_invite_users: true,
  can_post_stories: false,
  can_edit_stories: false,
  can_delete_stories: false,
};

/** The real bot wired to a fake Telegram: every API call is recorded and answered by `handlers` or defaults. */
export class Harness {
  calls: Call[] = [];
  handlers: Record<string, Handler> = {};
  bot: Bot<BotContext>;
  svc: Services;
  /** `${chat}:${user}` of channel subscribers (getChatMember → member). */
  subscribed = new Set<string>();
  /** Chats where the bot is NOT an admin. */
  botNotAdmin = new Set<number>();
  /** Group admins per chat. */
  chatAdmins = new Map<number, number[]>();
  /** Known chats for getChat (by id and by @username). */
  chats = new Map<string, Payload>();

  constructor() {
    this.bot = new Bot<BotContext>('123456:TEST-TOKEN-TEST-TOKEN-TEST-TOKEN-TEST', { botInfo: ME });
    this.bot.api.config.use(async (_prev, method, payload) => {
      this.calls.push({ method, payload });
      const h = this.handlers[method];
      const result = h ? await h(payload) : this.defaultResult(method, payload);
      const err = (result as { __error?: { error_code: number; description: string; parameters?: object } } | undefined)?.__error;
      if (err) return { ok: false, ...err } as never;
      return { ok: true, result } as never;
    });
    this.svc = createServices({
      prisma,
      api: this.bot.api,
      me: ME,
      logger: pino({ level: 'silent' }),
      download: async () => Buffer.from('fake-jpeg'),
      broadcast: { perSecond: 100_000, tickMs: 1_000_000, progressEveryMs: 0 },
    });
    setupBot(this.bot, this.svc);
    for (const c of [GROUP, CHANNEL, CHANNEL2, PRIVATE_CHANNEL]) this.addChat(c);
  }

  addChat(c: Payload): void {
    this.chats.set(String(c.id), c);
    if (c.username) this.chats.set(`@${c.username}`, c);
  }

  subscribe(chatId: number, userId: number): void {
    this.subscribed.add(`${chatId}:${userId}`);
  }

  private defaultResult(method: string, p: Payload): unknown {
    const chat = { id: p.chat_id, type: 'private' as const };
    switch (method) {
      case 'sendMessage':
        return { message_id: next(), date: 0, chat, text: p.text };
      case 'sendPhoto':
        return { message_id: next(), date: 0, chat, caption: p.caption, photo: [{ file_id: typeof p.photo === 'string' ? p.photo : 'UPLOADED-PHOTO', file_unique_id: 'u', width: 1, height: 1 }] };
      case 'sendDocument':
        return { message_id: next(), date: 0, chat, caption: p.caption };
      case 'copyMessage':
        return { message_id: next() };
      case 'getChatMember': {
        if (p.user_id === ME.id) {
          if (this.botNotAdmin.has(p.chat_id)) return { status: 'member', user: ME };
          return { status: 'administrator', user: ME, ...ADMIN_RIGHTS };
        }
        const member = this.subscribed.has(`${p.chat_id}:${p.user_id}`);
        return { status: member ? 'member' : 'left', user: { id: p.user_id, is_bot: false, first_name: 'x' } };
      }
      case 'getChat': {
        const c = this.chats.get(String(p.chat_id));
        if (!c) return fail(400, 'Bad Request: chat not found');
        return { ...c, accent_color_id: 0, max_reaction_count: 0, accepted_gift_types: {} };
      }
      case 'getChatMemberCount':
        return 1234;
      case 'getChatAdministrators':
        return (this.chatAdmins.get(p.chat_id) ?? []).map((id) => ({ status: 'administrator', user: { id, is_bot: false, first_name: 'admin' }, ...ADMIN_RIGHTS }));
      case 'createChatInviteLink':
        return { invite_link: `https://t.me/+LINK${p.chat_id}`, creator: ME, creates_join_request: false, is_primary: false, is_revoked: false };
      case 'exportChatInviteLink':
        return `https://t.me/+EXPORTED${p.chat_id}`;
      default:
        return true;
    }
  }

  of(method: string): Payload[] {
    return this.calls.filter((c) => c.method === method).map((c) => c.payload);
  }

  last(method: string): Payload {
    const all = this.of(method);
    return all[all.length - 1];
  }

  /** Texts/captions the bot sent to a chat (messages, edits, photos), oldest first. */
  textsTo(chatId: number): string[] {
    return this.calls
      .filter((c) => ['sendMessage', 'editMessageText', 'sendPhoto', 'sendDocument', 'editMessageCaption'].includes(c.method) && c.payload.chat_id === chatId)
      .map((c) => String(c.payload.text ?? c.payload.caption ?? ''));
  }

  lastTextTo(chatId: number): string {
    const t = this.textsTo(chatId);
    return t[t.length - 1] ?? '';
  }

  /** callback_data / url of every inline button in the last message to `chatId` that had one. */
  buttonsTo(chatId: number): string[] {
    for (let i = this.calls.length - 1; i >= 0; i--) {
      const p = this.calls[i].payload;
      if (p?.chat_id !== chatId) continue;
      const kb = p?.reply_markup?.inline_keyboard;
      if (kb) return kb.flat().map((b: { callback_data?: string; url?: string }) => b.callback_data ?? b.url);
    }
    return [];
  }

  reset(): void {
    this.calls = [];
  }

  private privateMessage(from: TgUser, extra: object) {
    return {
      update_id: next(),
      message: { message_id: next(), date: Math.floor(Date.now() / 1000), chat: { id: from.id, type: 'private', first_name: from.first_name }, from, ...extra },
    };
  }

  async text(from: TgUser, text: string): Promise<void> {
    const cmd = text.match(/^\/\w+/);
    const entities = cmd ? [{ type: 'bot_command', offset: 0, length: cmd[0].length }] : undefined;
    await this.bot.handleUpdate(this.privateMessage(from, { text, entities }) as never);
  }

  async raw(from: TgUser, extra: object): Promise<void> {
    await this.bot.handleUpdate(this.privateMessage(from, extra) as never);
  }

  async photo(from: TgUser, fileId = 'RECEIPT-PHOTO'): Promise<void> {
    await this.raw(from, { photo: [{ file_id: fileId, file_unique_id: 'UP', width: 90, height: 90 }] });
  }

  async chatShared(from: TgUser, requestId: number, chat: { id: number; title?: string; username?: string }): Promise<void> {
    await this.raw(from, { chat_shared: { request_id: requestId, chat_id: chat.id, title: chat.title, username: chat.username } });
  }

  async press(from: TgUser, data: string, message: object = { text: 'panel' }): Promise<void> {
    await this.bot.handleUpdate({
      update_id: next(),
      callback_query: {
        id: String(next()),
        from,
        chat_instance: 'ci',
        data,
        message: { message_id: next(), date: 0, chat: { id: from.id, type: 'private', first_name: from.first_name }, from: ME, ...message },
      },
    } as never);
  }

  /** A message written in a group. Returns its message_id. */
  async group(from: TgUser | null, text: string, extra: object = {}, chat: Payload = GROUP): Promise<number> {
    const id = next();
    await this.bot.handleUpdate({
      update_id: next(),
      message: { message_id: id, date: Math.floor(Date.now() / 1000), chat, ...(from ? { from } : {}), text, ...extra },
    } as never);
    return id;
  }

  async groupPress(from: TgUser, data: string, messageId = 777, chat: Payload = GROUP): Promise<void> {
    await this.bot.handleUpdate({
      update_id: next(),
      callback_query: { id: String(next()), from, chat_instance: 'ci', data, message: { message_id: messageId, date: 0, chat, from: ME, text: 'warn' } },
    } as never);
  }

  /** The bot's own status in a chat changed. */
  async botStatus(chat: Payload, by: TgUser, status: 'administrator' | 'member' | 'left' | 'kicked', rights: object = ADMIN_RIGHTS): Promise<void> {
    const newMember = status === 'administrator' ? { status, user: ME, ...rights } : { status, user: ME };
    await this.bot.handleUpdate({
      update_id: next(),
      my_chat_member: { chat, from: by, date: 0, old_chat_member: { status: 'left', user: ME }, new_chat_member: newMember },
    } as never);
  }

  /** A user joined (or left) a chat where the bot is an admin. */
  async member(chat: Payload, user: TgUser, joined: boolean): Promise<void> {
    await this.bot.handleUpdate({
      update_id: next(),
      chat_member: {
        chat,
        from: user,
        date: 0,
        old_chat_member: { status: joined ? 'left' : 'member', user },
        new_chat_member: { status: joined ? 'member' : 'left', user },
      },
    } as never);
  }
}

/** Owner seeded, group connected by the owner, one payment card. */
export async function setup(h: Harness): Promise<number> {
  await h.svc.admins.bootstrap([OWNER.id]);
  await h.text(OWNER, '/start');
  await h.botStatus(GROUP, OWNER, 'administrator');
  await h.svc.settings.setCards([{ number: '8600123412345678', holder: 'OMONJON A.' }]);
  const g = await h.svc.groups.byChat(GROUP.id);
  if (!g) throw new Error('group not registered');
  return g.id;
}

/** The client goes through the whole order: tariff → channel (button) → receipt. Returns the order id. */
export async function orderAs(h: Harness, client: TgUser, channel: Payload = CHANNEL, tariffHours = 6): Promise<number> {
  const g = (await h.svc.groups.byChat(GROUP.id))!;
  const t = (await h.svc.groups.tariffs(g.id)).find((x) => x.hours === tariffHours)!;
  await h.press(client, `u:t:${t.id}`);
  await h.chatShared(client, 1, { id: channel.id, title: channel.title, username: channel.username });
  await h.photo(client);
  const o = await prisma.order.findFirst({ where: { userId: BigInt(client.id) }, orderBy: { id: 'desc' } });
  if (!o) throw new Error('order not created');
  return o.id;
}

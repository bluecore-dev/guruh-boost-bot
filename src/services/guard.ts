import type { Group, Order } from '@prisma/client';
import { GrammyError, InlineKeyboard, type Api } from 'grammy';
import type { Message, User } from 'grammy/types';
import { escapeHtml } from '../lib/html';
import type { Logger } from '../logger';
import type { ActivityService } from './activity';
import type { AdminService } from './admins';
import type { CleanupService } from './cleanup';
import type { GroupService } from './groups';
import type { MembershipService } from './membership';
import type { Notifier } from './notifier';
import type { OrderService } from './orders';
import type { PromptTracker } from './prompts';
import type { SettingsService } from './settings';
import { fill } from './texts';

/** Anything a person writes. Service messages (joins, pins, title changes…) are never touched. */
const CONTENT_KEYS = [
  'text',
  'photo',
  'video',
  'animation',
  'audio',
  'voice',
  'video_note',
  'document',
  'sticker',
  'poll',
  'contact',
  'location',
  'venue',
  'dice',
  'game',
  'story',
  'paid_media',
  'checklist',
] as const;

/** Telegram's own account that forwards linked-channel posts into the discussion group. */
const TELEGRAM_SERVICE_ID = 777000;

/** Warnings per group: a burst of 6, then one per 5 s (Telegram allows ~20 messages a minute per group). */
const BUCKET_SIZE = 6;
const BUCKET_REFILL_MS = 5_000;

export type GuardResult = 'unknown' | 'skip' | 'ok' | 'deleted';

export function isContent(msg: Message): boolean {
  const m = msg as unknown as Record<string, unknown>;
  return CONTENT_KEYS.some((k) => m[k] !== undefined);
}

export interface GuardDeps {
  api: Api;
  logger: Logger;
  groups: GroupService;
  orders: OrderService;
  membership: MembershipService;
  prompts: PromptTracker;
  activity: ActivityService;
  settings: SettingsService;
  admins: AdminService;
  cleanup: CleanupService;
  notifier: Notifier;
}

/**
 * The mandatory subscription in the group: a member who is not subscribed to every connected channel
 * has the message deleted and gets a short warning with the channel buttons (it disappears by itself).
 */
export class GuardService {
  /** `${chat}:${user}` → when the warning for this person disappears (one warning at a time). */
  private warned = new Map<string, number>();
  private buckets = new Map<string, { tokens: number; at: number }>();
  private floodUntil = new Map<string, number>();

  constructor(private readonly d: GuardDeps) {}

  async handle(msg: Message): Promise<GuardResult> {
    const g = await this.d.groups.byChat(msg.chat.id);
    if (!g) return 'unknown';
    if (!isContent(msg)) return 'skip';
    const from = msg.from;
    if (from && !from.is_bot && !msg.sender_chat && from.id !== TELEGRAM_SERVICE_ID) this.d.activity.hit(g.id, from.id);
    if (!g.approved || g.leftAt) return 'skip';
    const placements = await this.d.orders.activeFor(g.id);
    if (!placements.length) return 'skip';
    if (msg.is_automatic_forward) return 'skip';
    if (msg.sender_chat) {
      if (msg.sender_chat.id === msg.chat.id) return 'skip'; // an anonymous group admin
      // Someone writes «as a channel» — their subscription cannot be checked.
      await this.deleteAndWarn(g, msg, null, placements, msg.sender_chat.title ?? 'Kanal');
      return 'deleted';
    }
    if (!from || from.is_bot || from.id === TELEGRAM_SERVICE_ID) return 'skip';
    if (await this.d.admins.roleOf(from.id)) return 'skip';
    if (await this.d.groups.isChatAdmin(msg.chat.id, from.id)) return 'skip';
    const missing = await this.missing(placements, from.id);
    if (!missing.length) return 'ok';
    for (const p of missing) this.d.prompts.track(p.id, from.id);
    await this.deleteAndWarn(g, msg, from, missing);
    return 'deleted';
  }

  /** Connected channels the user has not joined. Unverifiable channels let the user through. */
  async missing(placements: Order[], userId: number, fresh = false): Promise<Order[]> {
    const verdicts = await Promise.all(placements.map((p) => this.d.membership.check(p.channelId, userId, fresh)));
    const out: Order[] = [];
    placements.forEach((p, i) => {
      const v = verdicts[i];
      if (v.verdict === false) out.push(p);
      else if (v.verdict === null) void this.d.orders.reportUncheckable(p);
      else if (!v.cached) this.d.prompts.markSubscribed(p.id, userId);
    });
    return out;
  }

  private take(chatKey: string): boolean {
    const now = Date.now();
    if ((this.floodUntil.get(chatKey) ?? 0) > now) return false;
    const b = this.buckets.get(chatKey) ?? { tokens: BUCKET_SIZE, at: now };
    b.tokens = Math.min(BUCKET_SIZE, b.tokens + (now - b.at) / BUCKET_REFILL_MS);
    b.at = now;
    this.buckets.set(chatKey, b);
    if (b.tokens < 1) return false;
    b.tokens -= 1;
    return true;
  }

  private async deleteAndWarn(g: Group, msg: Message, from: User | null, missing: Order[], asChannel?: string): Promise<void> {
    const chatId = msg.chat.id;
    try {
      await this.d.api.deleteMessage(chatId, msg.message_id);
    } catch (err) {
      const desc = err instanceof GrammyError ? err.description : String(err);
      this.d.logger.warn({ err: desc, group: g.id }, 'cannot delete a message in the group');
      if (!/message to delete not found/i.test(desc)) {
        await this.d.notifier.owners(
          `⚠️ Bot «${escapeHtml(g.title)}» guruhida xabarlarni <b>o‘chira olmayapti</b> — majburiy obuna ishlamayapti.\n\n` +
            'Botni guruhda admin qiling va «Xabarlarni o‘chirish» huquqini yoqing.',
          { topic: `cannot-delete:${g.id}`, everyMs: 60 * 60_000 },
        );
        return; // without deleting, warnings would only add noise
      }
    }

    const key = `${chatId}:${from?.id ?? msg.sender_chat?.id}`;
    const now = Date.now();
    if ((this.warned.get(key) ?? 0) > now) return; // the previous warning is still on screen
    if (!this.take(String(chatId))) return;

    const ttl = await this.d.settings.warnTtl();
    let text: string;
    if (asChannel !== undefined) {
      text = `⚠️ «${escapeHtml(asChannel)}» — kanal nomidan yozib bo‘lmaydi. Shaxsiy profilingizdan yozing va avval quyidagi kanalga obuna bo‘ling 👇`;
    } else {
      const mention = `<a href="tg://user?id=${from!.id}">${escapeHtml(from!.first_name)}</a>`;
      text = fill(await this.d.settings.text('warn_text'), { name: mention });
    }
    const kb = new InlineKeyboard();
    const noLink: string[] = [];
    for (const p of missing) {
      if (p.channelLink) kb.url(`📢 ${p.channelTitle}`.slice(0, 60), p.channelLink).row();
      else noLink.push(escapeHtml(p.channelTitle));
    }
    if (noLink.length) text += `\n\n📢 ${noLink.join(', ')}`;
    if (from) kb.text('✅ Obuna bo‘ldim', `g:ok:${from.id}`);
    try {
      const m = await this.d.api.sendMessage(chatId, text, {
        parse_mode: 'HTML',
        link_preview_options: { is_disabled: true },
        reply_markup: kb,
        message_thread_id: msg.is_topic_message ? msg.message_thread_id : undefined,
      });
      this.warned.set(key, now + ttl * 1000);
      if (this.warned.size > 50_000) this.warned.clear();
      await this.d.cleanup.schedule(chatId, m.message_id, new Date(now + ttl * 1000));
    } catch (err) {
      if (err instanceof GrammyError && err.error_code === 429) {
        this.floodUntil.set(String(chatId), now + (err.parameters.retry_after ?? 30) * 1000);
      } else {
        this.d.logger.warn({ err: String(err), group: g.id }, 'warning not sent');
      }
    }
  }

  /** «✅ Obuna bo‘ldim» under a warning. */
  async recheck(chatId: number, userId: number): Promise<{ ok: true } | { ok: false; titles: string[] }> {
    const g = await this.d.groups.byChat(chatId);
    if (!g) return { ok: true };
    const placements = await this.d.orders.activeFor(g.id);
    const missing = await this.missing(placements, userId, true);
    if (missing.length) return { ok: false, titles: missing.map((p) => p.channelTitle) };
    this.warned.delete(`${chatId}:${userId}`);
    return { ok: true };
  }

  /** A user joined or left a connected channel (chat_member update in that channel). */
  async onChannelMember(channelId: number, userId: number, member: boolean): Promise<void> {
    this.d.membership.remember(channelId, userId, member);
    if (!member) return;
    for (const o of await this.d.orders.allActive()) {
      if (Number(o.channelId) === channelId) this.d.prompts.markSubscribed(o.id, userId);
    }
  }
}

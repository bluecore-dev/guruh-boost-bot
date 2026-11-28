import { GrammyError, type Api } from 'grammy';
import type { Message } from 'grammy/types';

/** A channel (or public group) a client wants to connect. */
export interface ChannelInfo {
  id: number;
  title: string;
  username: string | null;
  kind: 'channel' | 'group';
}

export type ResolveResult =
  | { ok: true; channel: ChannelInfo }
  | { ok: false; reason: 'not_found' | 'private_link' | 'not_channel' | 'unknown' };

export type BotRights = 'admin' | 'not_admin' | 'unreachable';

/** Request ids of the «pick a chat» reply buttons. */
export const REQUEST = { channel: 1, group: 2, user: 3, adminChannel: 4 } as const;

/** "@name", "t.me/name", "https://t.me/name/123" → "name"; private links → 'private'. */
export function parseChannelRef(text: string): string | 'private' | null {
  const t = text.trim();
  if (/(?:t\.me|telegram\.me)\/(?:\+|joinchat\/)/i.test(t)) return 'private';
  const link = /(?:https?:\/\/)?(?:t\.me|telegram\.me|telegram\.dog)\/([a-z][\w]{3,31})(?:[/?#].*)?$/i.exec(t);
  if (link) return link[1];
  const at = /^@([a-z][\w]{3,31})$/i.exec(t);
  if (at) return at[1];
  if (/^[a-z][\w]{3,31}$/i.test(t) && /_|\d|[a-z]{5,}/i.test(t)) return t; // a bare username
  return null;
}

/** Finding a client's channel and checking the bot is an admin there (needed to see subscribers). */
export class ChannelService {
  constructor(
    private readonly api: Api,
    private readonly botId: number,
  ) {}

  /** Channel from the «📢 Kanalni tanlash» button, a forwarded post, a link or @username. */
  async fromMessage(msg: Message, requestId: number): Promise<ResolveResult | null> {
    if (msg.chat_shared && msg.chat_shared.request_id === requestId) {
      return this.byId(msg.chat_shared.chat_id, msg.chat_shared.title, msg.chat_shared.username);
    }
    const origin = msg.forward_origin;
    if (origin?.type === 'channel') {
      return this.byId(origin.chat.id, origin.chat.title, origin.chat.username);
    }
    if (msg.text) {
      const ref = parseChannelRef(msg.text);
      if (ref === 'private') return { ok: false, reason: 'private_link' };
      if (ref) return this.byUsername(ref);
    }
    return null;
  }

  async byUsername(username: string): Promise<ResolveResult> {
    try {
      const chat = await this.api.getChat(`@${username}`);
      if (chat.type === 'private') return { ok: false, reason: 'not_channel' };
      if (chat.type !== 'channel' && chat.type !== 'supergroup') return { ok: false, reason: 'not_channel' };
      return {
        ok: true,
        channel: { id: chat.id, title: chat.title ?? username, username: chat.username ?? null, kind: chat.type === 'channel' ? 'channel' : 'group' },
      };
    } catch (err) {
      if (err instanceof GrammyError && err.error_code === 400) return { ok: false, reason: 'not_found' };
      return { ok: false, reason: 'unknown' };
    }
  }

  async byId(id: number, title?: string, username?: string): Promise<ResolveResult> {
    try {
      const chat = await this.api.getChat(id);
      if (chat.type !== 'channel' && chat.type !== 'supergroup') return { ok: false, reason: 'not_channel' };
      return {
        ok: true,
        channel: { id: chat.id, title: chat.title ?? title ?? 'Kanal', username: chat.username ?? null, kind: chat.type === 'channel' ? 'channel' : 'group' },
      };
    } catch {
      // The bot is not in a private channel yet — getChat fails, but the button/forward told us enough.
      return { ok: true, channel: { id, title: title ?? 'Kanal', username: username ?? null, kind: 'channel' } };
    }
  }

  /** Subscribers can only be checked where the bot is an administrator. */
  async botRights(chatId: number): Promise<BotRights> {
    try {
      const m = await this.api.getChatMember(chatId, this.botId);
      return m.status === 'administrator' ? 'admin' : 'not_admin';
    } catch (err) {
      if (err instanceof GrammyError && (err.error_code === 400 || err.error_code === 403)) return 'not_admin';
      return 'unreachable';
    }
  }

  /**
   * Link the group warning points to. Public → t.me/username. Private → an extra invite link made by the
   * bot (needs «Add subscribers» right), falling back to the chat's primary link (read, never replaced).
   */
  async linkFor(channel: { id: number; username: string | null }, orderId: number): Promise<string | null> {
    if (channel.username) return `https://t.me/${channel.username}`;
    try {
      // An extra link — never exportChatInviteLink, which would revoke the channel's own primary link.
      const link = await this.api.createChatInviteLink(channel.id, { name: `Guruh boost #${orderId}`.slice(0, 32) });
      return link.invite_link;
    } catch {
      /* no right to create links */
    }
    try {
      const chat = await this.api.getChat(channel.id);
      return chat.invite_link ?? null;
    } catch {
      return null;
    }
  }
}

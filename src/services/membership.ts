import { GrammyError, type Api } from 'grammy';
import type { Logger } from '../logger';

const MEMBER = new Set(['creator', 'administrator', 'member']);
/** A confirmed subscriber is not re-checked for this long (leaving is noticed via chat_member updates). */
const OK_TTL_MS = 10 * 60_000;
/** A non-subscriber writing again within a few seconds is not re-checked (flood protection). */
const NO_TTL_MS = 3_000;
const MAX_TRACKED = 300_000;

/** true = subscribed, false = not, null = cannot check (bot is not an admin there, channel deleted…). */
export type Verdict = boolean | null;

/** Is a user subscribed to a channel? getChatMember with a short cache. */
export class MembershipService {
  private ok = new Map<string, number>();
  private no = new Map<string, number>();

  constructor(
    private readonly api: Api,
    private readonly logger: Logger,
  ) {}

  private key(channelId: number | bigint, userId: number): string {
    return `${channelId}:${userId}`;
  }

  forget(channelId: number | bigint, userId: number): void {
    const k = this.key(channelId, userId);
    this.ok.delete(k);
    this.no.delete(k);
  }

  /** Remember a fresh answer we learned elsewhere (a chat_member update). */
  remember(channelId: number | bigint, userId: number, member: boolean): void {
    const k = this.key(channelId, userId);
    if (member) {
      if (this.ok.size >= MAX_TRACKED) this.ok.clear();
      this.ok.set(k, Date.now() + OK_TTL_MS);
      this.no.delete(k);
    } else {
      this.ok.delete(k);
    }
  }

  async check(channelId: number | bigint, userId: number, fresh = false): Promise<{ verdict: Verdict; cached: boolean }> {
    const k = this.key(channelId, userId);
    const now = Date.now();
    if (!fresh) {
      if ((this.ok.get(k) ?? 0) > now) return { verdict: true, cached: true };
      if ((this.no.get(k) ?? 0) > now) return { verdict: false, cached: true };
    }
    try {
      const m = await this.api.getChatMember(Number(channelId), userId);
      const member = MEMBER.has(m.status) || (m.status === 'restricted' && m.is_member);
      if (member) {
        this.remember(channelId, userId, true);
      } else {
        if (this.no.size >= MAX_TRACKED) this.no.clear();
        this.no.set(k, now + NO_TTL_MS);
        this.ok.delete(k);
      }
      return { verdict: member, cached: false };
    } catch (err) {
      const desc = err instanceof GrammyError ? err.description : String(err);
      this.logger.warn({ err: desc, channel: String(channelId) }, 'subscription check failed');
      return { verdict: null, cached: false };
    }
  }
}

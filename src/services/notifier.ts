import type { Api, InlineKeyboard } from 'grammy';
import type { Logger } from '../logger';
import type { AdminService } from './admins';

export interface NotifyOptions {
  /** Throttle key: the same topic is sent at most once per `everyMs`. */
  topic?: string;
  everyMs?: number;
  keyboard?: InlineKeyboard;
  /** No sound — for routine events (a connection started/ended). */
  silent?: boolean;
  /** 'all' (default) — owners and admins; 'owners' — only owners. */
  to?: 'all' | 'owners';
}

/** Messages to the bot's admins (warnings, routine events). Throttled per topic. */
export class Notifier {
  private last = new Map<string, number>();

  constructor(
    private readonly api: Api,
    private readonly admins: AdminService,
    private readonly logger: Logger,
  ) {}

  async admins_(text: string, o: NotifyOptions = {}): Promise<void> {
    if (o.topic && Date.now() - (this.last.get(o.topic) ?? 0) < (o.everyMs ?? 60 * 60_000)) return;
    const ids = await this.admins.ids(o.to === 'owners' ? 'OWNER' : undefined);
    let delivered = false;
    for (const id of ids) {
      try {
        await this.api.sendMessage(id, text, {
          parse_mode: 'HTML',
          link_preview_options: { is_disabled: true },
          reply_markup: o.keyboard,
          disable_notification: o.silent,
        });
        delivered = true;
      } catch (err) {
        this.logger.warn({ err: String(err), id }, 'could not notify admin');
      }
    }
    // Only throttle what actually reached someone (an admin who never pressed /start gets nothing).
    if (o.topic && delivered) this.last.set(o.topic, Date.now());
  }

  /** Owners only (bot rights problems, configuration warnings). */
  owners(text: string, o: Omit<NotifyOptions, 'to'> = {}): Promise<void> {
    return this.admins_(text, { ...o, to: 'owners' });
  }

  /** Every admin (orders, connections). */
  all(text: string, o: Omit<NotifyOptions, 'to'> = {}): Promise<void> {
    return this.admins_(text, { ...o, to: 'all' });
  }
}

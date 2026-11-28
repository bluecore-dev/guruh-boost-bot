import type { PrismaClient } from '@prisma/client';
import { dayKey } from '../lib/time';
import type { Logger } from '../logger';
import type { ActivityService } from './activity';
import type { CleanupService } from './cleanup';
import type { OrderService } from './orders';
import type { PromptTracker } from './prompts';
import { SETTING, type SettingsService } from './settings';

const SLOW_EVERY_MS = 30_000;

/**
 * The clock of the bot (every 5 s): ends connections on time, starts the queue, sends reminders,
 * removes old warnings; every 30 s writes counters; once a day tidies old rows.
 */
export class Scheduler {
  private timer: NodeJS.Timeout | null = null;
  private busy = false;
  private lastSlow = 0;

  constructor(
    private readonly d: {
      prisma: PrismaClient;
      orders: OrderService;
      cleanup: CleanupService;
      activity: ActivityService;
      prompts: PromptTracker;
      settings: SettingsService;
      logger: Logger;
    },
  ) {}

  start(tickMs = 5_000): void {
    this.timer = setInterval(() => void this.tick(), tickMs);
  }

  async stop(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    while (this.busy) await new Promise((r) => setTimeout(r, 100));
    await this.d.activity.flush();
    await this.d.prompts.flush();
  }

  private async step(name: string, fn: () => Promise<unknown>): Promise<void> {
    try {
      await fn();
    } catch (err) {
      this.d.logger.error({ err: err instanceof Error ? { message: err.message, stack: err.stack } : String(err), step: name }, 'scheduler step failed');
    }
  }

  async tick(now = new Date()): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      await this.step('expire', () => this.d.orders.expireDue(now));
      await this.step('queue', () => this.d.orders.fillQueues(now));
      await this.step('remind', () => this.d.orders.remindDue(now));
      await this.step('cleanup', () => this.d.cleanup.run(now));
      if (Date.now() - this.lastSlow >= SLOW_EVERY_MS) {
        this.lastSlow = Date.now();
        await this.step('activity', () => this.d.activity.flush());
        await this.step('prompts', () => this.d.prompts.flush());
        await this.step('daily', () => this.daily(now));
      }
    } finally {
      this.busy = false;
    }
  }

  private async daily(now: Date): Promise<void> {
    const today = dayKey(now);
    if ((await this.d.settings.get(SETTING.lastCleanupDay)) === today) return;
    await this.d.activity.purge(now);
    // Telegram lets bots delete messages for 48 h only — older tasks can never succeed.
    await this.d.prisma.cleanupTask.deleteMany({ where: { deleteAt: { lt: new Date(now.getTime() - 3 * 86_400_000) } } });
    await this.d.prisma.userState.deleteMany({ where: { updatedAt: { lt: new Date(now.getTime() - 14 * 86_400_000) } } });
    await this.d.settings.set(SETTING.lastCleanupDay, today);
  }
}

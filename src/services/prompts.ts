import type { PrismaClient } from '@prisma/client';
import type { Logger } from '../logger';
import type { PromptStats } from './order-text';

/**
 * Results for the client: which group members were asked to join the channel, and which of them did.
 * Writes are buffered in memory and flushed by the scheduler, so a busy group costs a few queries a minute.
 */
export class PromptTracker {
  /** orderId → users asked and not yet subscribed. */
  private waiting = new Map<number, Set<number>>();
  private newPrompts: { orderId: number; userId: bigint }[] = [];
  private newSubs: { orderId: number; userId: number; at: Date }[] = [];

  constructor(
    private readonly prisma: PrismaClient,
    private readonly logger: Logger,
  ) {}

  /** After a restart: who is still being waited for in the running connections. */
  async load(): Promise<void> {
    const rows = await this.prisma.orderPrompt.findMany({
      where: { subscribedAt: null, order: { status: 'ACTIVE' } },
      select: { orderId: true, userId: true },
    });
    this.waiting.clear();
    for (const r of rows) this.set(r.orderId).add(Number(r.userId));
  }

  private set(orderId: number): Set<number> {
    let s = this.waiting.get(orderId);
    if (!s) this.waiting.set(orderId, (s = new Set()));
    return s;
  }

  track(orderId: number, userId: number): void {
    const s = this.set(orderId);
    if (s.has(userId)) return;
    s.add(userId);
    this.newPrompts.push({ orderId, userId: BigInt(userId) });
  }

  /** A user who was asked has subscribed (seen via a check or a chat_member update). */
  markSubscribed(orderId: number, userId: number, at = new Date()): void {
    const s = this.waiting.get(orderId);
    if (!s?.delete(userId)) return;
    this.newSubs.push({ orderId, userId, at });
  }

  /** The connection is over — stop tracking it. */
  drop(orderId: number): void {
    this.waiting.delete(orderId);
  }

  async flush(): Promise<void> {
    const prompts = this.newPrompts.splice(0);
    const subs = this.newSubs.splice(0);
    try {
      if (prompts.length) await this.prisma.orderPrompt.createMany({ data: prompts, skipDuplicates: true });
      for (const s of subs) {
        await this.prisma.orderPrompt.updateMany({
          where: { orderId: s.orderId, userId: BigInt(s.userId), subscribedAt: null },
          data: { subscribedAt: s.at },
        });
      }
    } catch (err) {
      this.logger.warn({ err: String(err) }, 'prompt flush failed');
    }
  }

  async stats(orderId: number): Promise<PromptStats> {
    await this.flush();
    const [prompted, subscribed] = await Promise.all([
      this.prisma.orderPrompt.count({ where: { orderId } }),
      this.prisma.orderPrompt.count({ where: { orderId, subscribedAt: { not: null } } }),
    ]);
    return { prompted, subscribed };
  }
}

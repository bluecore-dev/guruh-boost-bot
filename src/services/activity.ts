import type { PrismaClient } from '@prisma/client';
import type { Logger } from '../logger';
import { dayDate, dayKey, startOfDay } from '../lib/time';

export interface ActivitySummary {
  today: { messages: number; users: number };
  /** Average over the last complete days (up to 7); null while there is no complete day yet. */
  average: { messages: number; users: number; days: number } | null;
}

/** Keep per-user rows this many days (enough for the 7-day average). */
const KEEP_DAYS = 9;

/**
 * Real activity of each group for the showcase: messages per day and distinct members who wrote.
 * Counted in memory, written to the database by the scheduler every ~30 s.
 */
export class ActivityService {
  private counts = new Map<string, number>(); // `${groupId}|${day}` → messages not yet flushed
  private seen = new Map<string, Set<number>>(); // `${groupId}|${day}` → users already recorded
  private newUsers: { groupId: number; day: string; userId: number }[] = [];

  constructor(
    private readonly prisma: PrismaClient,
    private readonly logger: Logger,
  ) {}

  hit(groupId: number, userId: number, now = new Date()): void {
    const day = dayKey(now);
    const k = `${groupId}|${day}`;
    this.counts.set(k, (this.counts.get(k) ?? 0) + 1);
    let s = this.seen.get(k);
    if (!s) {
      // A new day: forget yesterday's in-memory sets.
      for (const key of this.seen.keys()) if (!key.endsWith(`|${day}`)) this.seen.delete(key);
      this.seen.set(k, (s = new Set()));
    }
    if (!s.has(userId)) {
      s.add(userId);
      this.newUsers.push({ groupId, day, userId });
    }
  }

  async flush(): Promise<void> {
    const counts = [...this.counts.entries()];
    this.counts.clear();
    const users = this.newUsers.splice(0);
    try {
      for (const [k, n] of counts) {
        const [gid, day] = k.split('|');
        const d = new Date(`${day}T00:00:00Z`);
        await this.prisma.groupDailyStat.upsert({
          where: { groupId_day: { groupId: Number(gid), day: d } },
          create: { groupId: Number(gid), day: d, messages: n },
          update: { messages: { increment: n } },
        });
      }
      if (users.length) {
        await this.prisma.groupDailyUser.createMany({
          data: users.map((u) => ({ groupId: u.groupId, day: new Date(`${u.day}T00:00:00Z`), userId: BigInt(u.userId) })),
          skipDuplicates: true,
        });
      }
    } catch (err) {
      this.logger.warn({ err: String(err) }, 'activity flush failed');
    }
  }

  /**
   * `since` — when counting started (the group was connected). Its first day is partial, so the
   * average uses only complete days after it: up to the last 7, quiet days count as zero.
   */
  async summary(groupId: number, since: Date, now = new Date()): Promise<ActivitySummary> {
    await this.flush();
    const DAY = 86_400_000;
    const today = dayDate(now).getTime();
    const firstFull = dayDate(since).getTime() + DAY;
    const from = Math.max(firstFull, today - 7 * DAY);
    const [stats, users] = await Promise.all([
      this.prisma.groupDailyStat.findMany({ where: { groupId, day: { gte: new Date(Math.min(from, today)) } } }),
      this.prisma.groupDailyUser.groupBy({ by: ['day'], where: { groupId, day: { gte: new Date(Math.min(from, today)) } }, _count: { _all: true } }),
    ]);
    const usersByDay = new Map(users.map((u) => [u.day.getTime(), u._count._all]));
    const todayStat = stats.find((s) => s.day.getTime() === today);
    const days = Math.max(0, Math.round((today - from) / DAY));
    const past = stats.filter((s) => s.day.getTime() >= from && s.day.getTime() < today);
    const average = days
      ? {
          messages: Math.round(past.reduce((a, s) => a + s.messages, 0) / days),
          users: Math.round(past.reduce((a, s) => a + (usersByDay.get(s.day.getTime()) ?? 0), 0) / days),
          days,
        }
      : null;
    return { today: { messages: todayStat?.messages ?? 0, users: usersByDay.get(today) ?? 0 }, average };
  }

  /** Drops per-user rows older than a week or so (daily totals stay forever). */
  async purge(now = new Date()): Promise<void> {
    await this.prisma.groupDailyUser.deleteMany({ where: { day: { lt: dayDate(startOfDay(KEEP_DAYS, now)) } } });
  }
}

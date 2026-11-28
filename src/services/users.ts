import type { PrismaClient } from '@prisma/client';
import type { User as TgUser } from 'grammy/types';

/** Do not write the same user to the database more often than this. */
const TOUCH_EVERY_MS = 5 * 60_000;
const MAX_TRACKED = 200_000;

export class UserService {
  private touched = new Map<number, number>();

  constructor(private readonly prisma: PrismaClient) {}

  /**
   * Upserts the user and bumps last_seen_at. Throttled in memory so a busy user costs at most one
   * write per few minutes — this is what keeps the database calm with 100k+ users.
   */
  async touch(u: TgUser): Promise<void> {
    const now = Date.now();
    const last = this.touched.get(u.id);
    if (last && now - last < TOUCH_EVERY_MS) return;
    if (this.touched.size >= MAX_TRACKED) this.touched.clear();
    this.touched.set(u.id, now);
    const data = {
      firstName: u.first_name ?? '',
      lastName: u.last_name ?? null,
      username: u.username ?? null,
      languageCode: u.language_code ?? null,
    };
    await this.prisma.user.upsert({
      where: { id: BigInt(u.id) },
      create: { id: BigInt(u.id), ...data },
      update: { ...data, lastSeenAt: new Date(), blockedAt: null },
    });
  }

  /** Forget the throttle (e.g. after the user was marked blocked). */
  forget(id: number): void {
    this.touched.delete(id);
  }

  async markBlocked(id: number | bigint): Promise<void> {
    await this.prisma.user.updateMany({ where: { id: BigInt(id), blockedAt: null }, data: { blockedAt: new Date() } });
    this.forget(Number(id));
  }

  async find(id: number) {
    return this.prisma.user.findUnique({ where: { id: BigInt(id) } });
  }

  async countReachable(): Promise<number> {
    return this.prisma.user.count({ where: { blockedAt: null } });
  }
}

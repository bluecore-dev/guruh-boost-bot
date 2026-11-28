import type { Broadcast, PrismaClient } from '@prisma/client';
import { GrammyError, HttpError, InlineKeyboard, type Api } from 'grammy';
import type { Logger } from '../logger';
import { num, sleep } from '../lib/format';
import type { UserService } from './users';

export interface BroadcastOptions {
  /** Telegram allows ~30 messages/second per bot; stay below it so replies to users keep flowing. */
  perSecond: number;
  batchSize: number;
  tickMs: number;
  progressEveryMs: number;
}

const DEFAULTS: BroadcastOptions = { perSecond: 20, batchSize: 100, tickMs: 3000, progressEveryMs: 10_000 };

export function broadcastReport(b: Broadcast): string {
  const head =
    b.status === 'DONE'
      ? '✅ <b>Xabar yuborish tugadi</b>'
      : b.status === 'CANCELLED'
        ? '⏹ <b>Xabar yuborish to‘xtatildi</b>'
        : '📣 <b>Xabar yuborilmoqda…</b>';
  const done = b.sent + b.failed + b.blocked;
  return (
    `${head}\n\n` +
    `👥 Jami: ${num(b.total)}\n` +
    `📨 Yuborildi: ${num(b.sent)}\n` +
    `🚫 Botni bloklagan: ${num(b.blocked)}\n` +
    `⚠️ Xato: ${num(b.failed)}\n` +
    (b.status === 'RUNNING' || b.status === 'PENDING' ? `\n⏳ ${num(done)} / ${num(b.total)}` : '')
  );
}

/**
 * Sends one admin message (copyMessage — any type: text, photo, video, album caption…) to every user.
 * Runs in the background in small batches, keeps a cursor in the database and resumes after a restart.
 * A lease (locked_until) makes sure only one process works on a job.
 */
export class BroadcastService {
  private timer: NodeJS.Timeout | null = null;
  private busy = false;
  private stopped = false;
  private readonly opts: BroadcastOptions;

  constructor(
    private readonly prisma: PrismaClient,
    private readonly api: Api,
    private readonly users: UserService,
    private readonly logger: Logger,
    opts: Partial<BroadcastOptions> = {},
  ) {
    this.opts = { ...DEFAULTS, ...opts };
  }

  async create(input: { adminId: number; fromChatId: number; messageId: number }): Promise<Broadcast> {
    const total = await this.users.countReachable();
    return this.prisma.broadcast.create({
      data: { createdById: BigInt(input.adminId), fromChatId: BigInt(input.fromChatId), messageId: input.messageId, total },
    });
  }

  attachStatusMessage(id: number, chatId: number, messageId: number): Promise<Broadcast> {
    return this.prisma.broadcast.update({ where: { id }, data: { statusChatId: BigInt(chatId), statusMessageId: messageId } });
  }

  async cancel(id: number): Promise<Broadcast | null> {
    await this.prisma.broadcast.updateMany({
      where: { id, status: { in: ['PENDING', 'RUNNING'] } },
      data: { status: 'CANCELLED', finishedAt: new Date() },
    });
    return this.prisma.broadcast.findUnique({ where: { id } });
  }

  active(): Promise<Broadcast | null> {
    return this.prisma.broadcast.findFirst({ where: { status: { in: ['PENDING', 'RUNNING'] } }, orderBy: { id: 'asc' } });
  }

  start(): void {
    this.stopped = false;
    this.timer = setInterval(() => void this.tick(), this.opts.tickMs);
  }

  async stop(): Promise<void> {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    while (this.busy) await sleep(100);
  }

  /** Claims and runs the oldest unfinished job. Public for tests. */
  async tick(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      const job = await this.claim();
      if (job) await this.run(job);
    } catch (err) {
      this.logger.error({ err }, 'broadcast tick failed');
    } finally {
      this.busy = false;
    }
  }

  private async claim(): Promise<Broadcast | null> {
    const rows = await this.prisma.$queryRaw<{ id: number }[]>`
      UPDATE broadcasts
         SET status = 'RUNNING', locked_until = now() + interval '60 seconds', started_at = coalesce(started_at, now())
       WHERE id = (SELECT id FROM broadcasts
                    WHERE status IN ('PENDING', 'RUNNING') AND (locked_until IS NULL OR locked_until < now())
                    ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED)
       RETURNING id`;
    if (!rows.length) return null;
    return this.prisma.broadcast.findUnique({ where: { id: rows[0].id } });
  }

  private async run(job: Broadcast): Promise<void> {
    const gap = 1000 / this.opts.perSecond;
    let lastProgress = 0;
    let b = job;
    while (!this.stopped) {
      const status = await this.prisma.broadcast.findUnique({ where: { id: b.id }, select: { status: true } });
      if (status?.status !== 'RUNNING') {
        await this.report({ ...b, status: status?.status ?? 'CANCELLED' });
        return;
      }
      const batch = await this.prisma.user.findMany({
        where: { id: { gt: b.cursor }, blockedAt: null },
        orderBy: { id: 'asc' },
        take: this.opts.batchSize,
        select: { id: true },
      });
      if (!batch.length) {
        b = await this.prisma.broadcast.update({
          where: { id: b.id },
          data: { status: 'DONE', finishedAt: new Date(), lockedUntil: null },
        });
        await this.report(b);
        this.logger.info({ id: b.id, sent: b.sent, blocked: b.blocked, failed: b.failed }, 'broadcast finished');
        return;
      }
      let sent = 0;
      let failed = 0;
      let blocked = 0;
      for (const u of batch) {
        const t0 = Date.now();
        const r = await this.sendOne(Number(u.id), b);
        if (r === 'sent') sent++;
        else if (r === 'blocked') blocked++;
        else failed++;
        const wait = gap - (Date.now() - t0);
        if (wait > 0) await sleep(wait);
      }
      b = await this.prisma.broadcast.update({
        where: { id: b.id },
        data: {
          cursor: batch[batch.length - 1].id,
          sent: { increment: sent },
          failed: { increment: failed },
          blocked: { increment: blocked },
          lockedUntil: new Date(Date.now() + 60_000),
        },
      });
      if (Date.now() - lastProgress > this.opts.progressEveryMs) {
        lastProgress = Date.now();
        await this.report(b);
      }
    }
    // Process is shutting down: release the lease so the next start resumes immediately.
    await this.prisma.broadcast.update({ where: { id: b.id }, data: { lockedUntil: null } });
  }

  private async sendOne(chatId: number, b: Broadcast, retry = true): Promise<'sent' | 'blocked' | 'failed'> {
    try {
      await this.api.copyMessage(chatId, Number(b.fromChatId), b.messageId);
      return 'sent';
    } catch (err) {
      if (err instanceof GrammyError) {
        if (err.error_code === 403) {
          await this.users.markBlocked(chatId);
          return 'blocked';
        }
        if (err.error_code === 429 && retry) {
          await sleep(((err.parameters.retry_after ?? 5) + 1) * 1000);
          return this.sendOne(chatId, b, false);
        }
        return 'failed';
      }
      if (err instanceof HttpError && retry) {
        await sleep(3000);
        return this.sendOne(chatId, b, false);
      }
      return 'failed';
    }
  }

  private async report(b: Broadcast): Promise<void> {
    if (b.statusChatId == null || b.statusMessageId == null) return;
    const running = b.status === 'RUNNING' || b.status === 'PENDING';
    try {
      await this.api.editMessageText(Number(b.statusChatId), b.statusMessageId, broadcastReport(b), {
        parse_mode: 'HTML',
        reply_markup: running ? new InlineKeyboard().text('⏹ To‘xtatish', `a:bc:stop:${b.id}`) : undefined,
      });
    } catch {
      /* "message is not modified" or deleted by the admin — not important */
    }
  }
}

import type { PrismaClient } from '@prisma/client';
import type { Api } from 'grammy';

/** Messages the bot removes later (group warnings, announcements). Stored in the database — survives restarts. */
export class CleanupService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly api: Api,
  ) {}

  async schedule(chatId: number | bigint, messageId: number, at: Date): Promise<void> {
    await this.prisma.cleanupTask.create({ data: { chatId: BigInt(chatId), messageId, deleteAt: at } });
  }

  /** Deletes the message now and forgets any scheduled deletion of it. */
  async deleteNow(chatId: number | bigint, messageId: number): Promise<void> {
    await this.api.deleteMessage(Number(chatId), messageId).catch(() => undefined);
    await this.prisma.cleanupTask.deleteMany({ where: { chatId: BigInt(chatId), messageId } });
  }

  async run(now = new Date()): Promise<number> {
    const due = await this.prisma.cleanupTask.findMany({ where: { deleteAt: { lte: now } }, orderBy: { deleteAt: 'asc' }, take: 50 });
    for (const t of due) {
      // Already deleted by someone, or older than 48 h — nothing to do either way.
      await this.api.deleteMessage(Number(t.chatId), t.messageId).catch(() => undefined);
    }
    if (due.length) await this.prisma.cleanupTask.deleteMany({ where: { id: { in: due.map((t) => t.id) } } });
    return due.length;
  }
}

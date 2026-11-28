import type { Prisma, PrismaClient } from '@prisma/client';

export interface AdminStateRow<T = Record<string, unknown>> {
  step: string;
  data: T;
}

/** Wizard step of a user (client ordering a slot, admin editing something). */
export class StateService {
  constructor(private readonly prisma: PrismaClient) {}

  async get<T = Record<string, unknown>>(userId: number): Promise<AdminStateRow<T> | null> {
    const row = await this.prisma.userState.findUnique({ where: { userId: BigInt(userId) } });
    return row ? { step: row.step, data: row.data as T } : null;
  }

  async set(userId: number, step: string, data: object = {}): Promise<void> {
    const json = data as Prisma.InputJsonValue;
    await this.prisma.userState.upsert({
      where: { userId: BigInt(userId) },
      create: { userId: BigInt(userId), step, data: json },
      update: { step, data: json },
    });
  }

  async clear(userId: number): Promise<void> {
    await this.prisma.userState.deleteMany({ where: { userId: BigInt(userId) } });
  }
}

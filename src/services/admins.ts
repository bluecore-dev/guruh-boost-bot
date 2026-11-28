import type { Admin, AdminRole, PrismaClient } from '@prisma/client';

const TTL_MS = 30_000;

export class AdminError extends Error {}

/**
 * OWNER — everything, including adding/removing admins. ADMIN — movies, channels, texts, broadcast, stats.
 * OWNER_IDS from .env only seed the very first owner(s); afterwards the bot is the source of truth,
 * so a client can take full control (and remove the developer) without touching the server.
 */
export class AdminService {
  private cache: Map<number, AdminRole> | null = null;
  private loadedAt = 0;

  constructor(private readonly prisma: PrismaClient) {}

  private async map(): Promise<Map<number, AdminRole>> {
    if (this.cache && Date.now() - this.loadedAt < TTL_MS) return this.cache;
    const rows = await this.prisma.admin.findMany();
    this.cache = new Map(rows.map((r) => [Number(r.userId), r.role]));
    this.loadedAt = Date.now();
    return this.cache;
  }

  private invalidate(): void {
    this.cache = null;
  }

  async bootstrap(ownerIds: number[]): Promise<number> {
    if (!ownerIds.length) return 0;
    const owners = await this.prisma.admin.count({ where: { role: 'OWNER' } });
    if (owners > 0) return 0;
    for (const id of ownerIds) {
      await this.prisma.admin.upsert({
        where: { userId: BigInt(id) },
        create: { userId: BigInt(id), role: 'OWNER', name: 'Bosh admin' },
        update: { role: 'OWNER' },
      });
    }
    this.invalidate();
    return ownerIds.length;
  }

  async roleOf(userId: number): Promise<AdminRole | null> {
    return (await this.map()).get(userId) ?? null;
  }

  async ids(role?: AdminRole): Promise<number[]> {
    const m = await this.map();
    return [...m.entries()].filter(([, r]) => !role || r === role).map(([id]) => id);
  }

  list(): Promise<Admin[]> {
    return this.prisma.admin.findMany({ orderBy: [{ role: 'asc' }, { createdAt: 'asc' }] });
  }

  get(userId: number): Promise<Admin | null> {
    return this.prisma.admin.findUnique({ where: { userId: BigInt(userId) } });
  }

  async add(userId: number, role: AdminRole, name: string, addedById: number): Promise<Admin> {
    const row = await this.prisma.admin.upsert({
      where: { userId: BigInt(userId) },
      create: { userId: BigInt(userId), role, name: name.slice(0, 64), addedById: BigInt(addedById) },
      update: { role, name: name.slice(0, 64) },
    });
    this.invalidate();
    return row;
  }

  async setRole(userId: number, role: AdminRole): Promise<void> {
    if (role === 'ADMIN') await this.ensureAnotherOwner(userId);
    await this.prisma.admin.update({ where: { userId: BigInt(userId) }, data: { role } });
    this.invalidate();
  }

  async remove(userId: number): Promise<void> {
    await this.ensureAnotherOwner(userId);
    await this.prisma.admin.deleteMany({ where: { userId: BigInt(userId) } });
    this.invalidate();
  }

  /** The bot must never end up without an owner. */
  private async ensureAnotherOwner(userId: number): Promise<void> {
    const row = await this.get(userId);
    if (row?.role !== 'OWNER') return;
    const owners = await this.prisma.admin.count({ where: { role: 'OWNER' } });
    if (owners <= 1) throw new AdminError('Bu yagona bosh admin — avval boshqa bosh admin tayinlang.');
  }
}

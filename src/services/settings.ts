import type { PrismaClient } from '@prisma/client';
import { TEXTS, type TextKey } from './texts';

/** Non-text settings keys. */
export const SETTING = {
  /** JSON: Card[] — where clients pay. */
  cards: 'cards',
  /** Seconds before a group warning disappears. */
  warnTtl: 'warn_ttl',
  lastCleanupDay: 'last_cleanup_day',
} as const;

export interface Card {
  number: string;
  holder: string;
}

export const WARN_TTL_DEFAULT = 60;
export const WARN_TTL_CHOICES = [30, 60, 120, 300];

const TTL_MS = 30_000;

/**
 * Key/value settings with a short in-memory cache: the whole (small) table is loaded at once instead
 * of one query per key.
 */
export class SettingsService {
  private cache: Map<string, string> | null = null;
  private loadedAt = 0;

  constructor(private readonly prisma: PrismaClient) {}

  private async all(): Promise<Map<string, string>> {
    if (this.cache && Date.now() - this.loadedAt < TTL_MS) return this.cache;
    const rows = await this.prisma.setting.findMany();
    this.cache = new Map(rows.map((r) => [r.key, r.value]));
    this.loadedAt = Date.now();
    return this.cache;
  }

  invalidate(): void {
    this.cache = null;
  }

  async get(key: string): Promise<string | null> {
    return (await this.all()).get(key) ?? null;
  }

  async text(key: TextKey): Promise<string> {
    return (await this.get(key)) ?? TEXTS[key].value;
  }

  async isCustom(key: string): Promise<boolean> {
    return (await this.all()).has(key);
  }

  async set(key: string, value: string): Promise<void> {
    await this.prisma.setting.upsert({ where: { key }, create: { key, value }, update: { value } });
    this.invalidate();
  }

  async remove(key: string): Promise<void> {
    await this.prisma.setting.deleteMany({ where: { key } });
    this.invalidate();
  }

  async cards(): Promise<Card[]> {
    const raw = await this.get(SETTING.cards);
    if (!raw) return [];
    try {
      const list = JSON.parse(raw) as Card[];
      return Array.isArray(list) ? list.filter((c) => c && typeof c.number === 'string') : [];
    } catch {
      return [];
    }
  }

  async setCards(cards: Card[]): Promise<void> {
    await this.set(SETTING.cards, JSON.stringify(cards));
  }

  async warnTtl(): Promise<number> {
    const n = Number(await this.get(SETTING.warnTtl));
    return Number.isFinite(n) && n >= 10 ? n : WARN_TTL_DEFAULT;
  }
}

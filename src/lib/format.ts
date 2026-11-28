/** 12345 → "12 345" */
export function num(n: number | bigint): string {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

/** 25000 → "25 000 so‘m" */
export function money(n: number): string {
  return `${num(n)} so‘m`;
}

/** 6 → "6 soat", 24 → "24 soat", 48 → "2 kun", 0 → "muddatsiz". */
export function fmtHours(h: number): string {
  if (h <= 0) return 'muddatsiz';
  if (h > 24 && h % 24 === 0) return `${h / 24} kun`;
  return `${h} soat`;
}

/** "8600123412345678" → "8600 1234 1234 5678" */
export function fmtCard(n: string): string {
  return n.replace(/\D/g, '').replace(/(\d{4})(?=\d)/g, '$1 ');
}

export function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** Full name of a Telegram user/row. */
export function fullName(u: { first_name?: string; last_name?: string; firstName?: string; lastName?: string | null }): string {
  return [u.first_name ?? u.firstName, u.last_name ?? u.lastName].filter(Boolean).join(' ').trim() || 'Foydalanuvchi';
}

/** Parses "25000", "25 000", "25.000", "25k" → 25000. */
export function parseAmount(s: string): number | null {
  const t = s.trim().toLowerCase().replace(/so['‘’`]?m/g, '').trim();
  const k = /^(\d+(?:[.,]\d+)?)\s*(k|ming)$/.exec(t);
  if (k) return Math.round(Number(k[1].replace(',', '.')) * 1000);
  const digits = t.replace(/[\s.,]/g, '');
  if (!/^\d{1,9}$/.test(digits)) return null;
  return Number(digits);
}

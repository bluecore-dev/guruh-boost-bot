/** The server sits in Europe, the business is in Tashkent: every date a person sees is Tashkent time. */
export const TIME_ZONE = 'Asia/Tashkent';
/** Tashkent has no daylight saving time. */
const OFFSET = '+05:00';

export const HOUR = 3_600_000;
export const MINUTE = 60_000;

const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });

/** "2026-11-27" — the calendar day in Tashkent. */
export function dayKey(d: Date = new Date()): string {
  return dayFmt.format(d);
}

/** Value for a Postgres DATE column holding the Tashkent day. */
export function dayDate(d: Date = new Date()): Date {
  return new Date(`${dayKey(d)}T00:00:00Z`);
}

/** Tashkent midnight `daysAgo` days back, as an instant. */
export function startOfDay(daysAgo = 0, now: Date = new Date()): Date {
  const start = new Date(`${dayKey(now)}T00:00:00${OFFSET}`);
  return new Date(start.getTime() - daysAgo * 86_400_000);
}

function parts(d: Date) {
  const p = new Intl.DateTimeFormat('ru-RU', {
    timeZone: TIME_ZONE,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(d);
  const get = (t: string) => p.find((x) => x.type === t)?.value ?? '';
  return { day: get('day'), month: get('month'), year: get('year'), hour: get('hour'), minute: get('minute') };
}

/** "27.11.2026 18:40" in Tashkent time. */
export function formatDateTime(d: Date): string {
  const p = parts(d);
  return `${p.day}.${p.month}.${p.year} ${p.hour}:${p.minute}`;
}

/** "18:40" today, "ertaga 09:15", otherwise "29.11 18:40" — how a client reads a nearby moment. */
export function formatMoment(d: Date, now: Date = new Date()): string {
  const p = parts(d);
  const hm = `${p.hour}:${p.minute}`;
  const k = dayKey(d);
  if (k === dayKey(now)) return `bugun ${hm}`;
  if (k === dayKey(new Date(now.getTime() + 86_400_000))) return `ertaga ${hm}`;
  return `${p.day}.${p.month} ${hm}`;
}

/** 3h 20m → "3 soat 20 daqiqa", 50 s → "1 daqiqa". */
export function formatLeft(ms: number): string {
  const totalMin = Math.max(1, Math.ceil(ms / MINUTE));
  const days = Math.floor(totalMin / 1440);
  const hours = Math.floor((totalMin % 1440) / 60);
  const minutes = totalMin % 60;
  const out: string[] = [];
  if (days) out.push(`${days} kun`);
  if (hours) out.push(`${hours} soat`);
  if (minutes && !days) out.push(`${minutes} daqiqa`);
  return out.join(' ') || '1 daqiqa';
}

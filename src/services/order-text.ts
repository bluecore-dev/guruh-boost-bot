import type { Group, Order, OrderStatus, User } from '@prisma/client';
import { fmtHours, fullName, money, num } from '../lib/format';
import { escapeHtml } from '../lib/html';
import { formatDateTime, formatLeft, formatMoment } from '../lib/time';

export const STATUS_LABEL: Record<OrderStatus, string> = {
  PENDING: '🕓 Tekshiruvda',
  QUEUED: '⏳ Navbatda',
  ACTIVE: '🟢 Ulangan',
  MERGED: '🔁 Uzaytirishga qo‘shilgan',
  DONE: '🏁 Yakunlangan',
  STOPPED: '⏹ To‘xtatilgan',
  REJECTED: '❌ Rad etilgan',
  CANCELLED: '🚫 Bekor qilingan',
};

export const STATUS_ICON: Record<OrderStatus, string> = {
  PENDING: '🕓',
  QUEUED: '⏳',
  ACTIVE: '🟢',
  MERGED: '🔁',
  DONE: '🏁',
  STOPPED: '⏹',
  REJECTED: '❌',
  CANCELLED: '🚫',
};

export interface PromptStats {
  prompted: number;
  subscribed: number;
}

/** Channel as a link (falls back to plain title). */
export function channelHtml(o: Pick<Order, 'channelTitle' | 'channelUsername' | 'channelLink'>): string {
  const title = escapeHtml(o.channelTitle);
  const link = o.channelLink ?? (o.channelUsername ? `https://t.me/${o.channelUsername}` : null);
  return link ? `<a href="${escapeHtml(link)}">${title}</a>` : `<b>${title}</b>`;
}

/** Short channel name for buttons and lists. */
export function channelShort(o: Pick<Order, 'channelTitle' | 'channelUsername'>, max = 28): string {
  const s = o.channelUsername ? `@${o.channelUsername}` : o.channelTitle;
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

export function totalHours(o: Pick<Order, 'hours' | 'extraHours'>): number {
  return o.hours === 0 ? 0 : o.hours + o.extraHours;
}

export function durationText(o: Pick<Order, 'hours' | 'extraHours'>): string {
  if (o.hours === 0) return '♾ muddatsiz';
  return o.extraHours ? `${fmtHours(o.hours)} (+${fmtHours(o.extraHours)})` : fmtHours(o.hours);
}

export function clientHtml(u: Pick<User, 'id' | 'firstName' | 'lastName' | 'username'> | null, id: bigint): string {
  const name = u ? escapeHtml(fullName(u)) : 'Mijoz';
  return `<a href="tg://user?id=${id}">${name}</a>${u?.username ? ` (@${escapeHtml(u.username)})` : ''} · <code>${id}</code>`;
}

/** The order as admins see it (panel card and the notification caption). */
export function adminOrderText(o: Order, group: Pick<Group, 'title'> | null, client: User | null, now: Date, stats?: PromptStats): string {
  const lines = [
    `🧾 <b>Buyurtma #${o.id}</b> — ${STATUS_LABEL[o.status]}${o.manual ? ' · 🎁 qo‘lda' : ''}`,
    '',
    `👤 Mijoz: ${clientHtml(client, o.userId)}`,
    `👥 Guruh: <b>${escapeHtml(group?.title ?? '—')}</b>`,
    `📣 Kanal: ${channelHtml(o)}${o.channelUsername ? ` (@${escapeHtml(o.channelUsername)})` : ''}`,
    `⏱ Muddat: <b>${durationText(o)}</b>${o.manual ? '' : ` · 💰 <b>${money(o.price)}</b>`}`,
    `🕒 Berilgan: ${formatDateTime(o.createdAt)}`,
  ];
  if (o.status === 'ACTIVE' && o.startsAt) {
    lines.push(`▶️ Ulangan: ${formatDateTime(o.startsAt)}`);
    lines.push(o.endsAt ? `⏹ Uziladi: ${formatMoment(o.endsAt, now)} (${formatLeft(o.endsAt.getTime() - now.getTime())} qoldi)` : '⏹ Uzilmaydi (muddatsiz)');
  } else if (o.startsAt) {
    lines.push(`▶️ ${formatDateTime(o.startsAt)} → ${o.finishedAt ? formatDateTime(o.finishedAt) : o.endsAt ? formatDateTime(o.endsAt) : '…'}`);
  }
  if (o.status === 'REJECTED' && o.rejectReason) lines.push(`📝 Sabab: ${escapeHtml(o.rejectReason)}`);
  if (o.status === 'MERGED' && o.mergedIntoId) lines.push(`🔁 #${o.mergedIntoId} ulanishiga qo‘shildi`);
  if (stats && (o.startsAt || stats.prompted)) {
    lines.push(`📈 Natija: ${num(stats.prompted)} kishiga obuna so‘raldi · ${num(stats.subscribed)} kishi obuna bo‘ldi`);
  }
  return lines.join('\n');
}

/** The order as the client sees it. */
export function clientOrderText(o: Order, group: Pick<Group, 'title'> | null, now: Date, stats?: PromptStats, queueAt?: Date | null): string {
  const lines = [
    `🧾 <b>Buyurtma #${o.id}</b> — ${STATUS_LABEL[o.status]}`,
    '',
    `👥 Guruh: <b>${escapeHtml(group?.title ?? '—')}</b>`,
    `📣 Kanal: ${channelHtml(o)}`,
    `⏱ Muddat: <b>${durationText(o)}</b>${o.manual ? '' : ` · 💰 ${money(o.price)}`}`,
  ];
  if (o.status === 'ACTIVE') {
    if (o.startsAt) lines.push(`▶️ Ulangan: ${formatMoment(o.startsAt, now)}`);
    lines.push(o.endsAt ? `⏹ Uziladi: <b>${formatMoment(o.endsAt, now)}</b> (${formatLeft(o.endsAt.getTime() - now.getTime())} qoldi)` : '⏹ Muddatsiz');
  }
  if (o.status === 'QUEUED') lines.push(queueAt ? `🕒 Taxminiy boshlanish: <b>${formatMoment(queueAt, now)}</b>` : '🕒 Joy bo‘shashi bilan avtomatik ulanadi');
  if (o.status === 'PENDING') lines.push('🕓 To‘lov admin tomonidan tekshirilmoqda');
  if ((o.status === 'DONE' || o.status === 'STOPPED') && o.startsAt) {
    lines.push(`🗓 ${formatDateTime(o.startsAt)} → ${o.finishedAt ? formatDateTime(o.finishedAt) : '—'}`);
  }
  if (o.status === 'REJECTED' && o.rejectReason) lines.push(`📝 Sabab: ${escapeHtml(o.rejectReason)}`);
  if (o.status === 'MERGED' && o.mergedIntoId) lines.push(`🔁 #${o.mergedIntoId} ulanishi shu muddatga uzaytirildi`);
  if (stats && o.startsAt) {
    lines.push('', `📈 <b>Natija</b>`, `👀 Obuna so‘ralgan a’zolar: <b>${num(stats.prompted)}</b>`, `✅ Obuna bo‘lganlar: <b>${num(stats.subscribed)}</b>`);
  }
  return lines.join('\n');
}

import { InlineKeyboard } from 'grammy';
import { money, num } from '../../lib/format';
import { escapeHtml } from '../../lib/html';
import { startOfDay } from '../../lib/time';
import type { BotContext } from '../context';
import { alert, show } from '../ui';

export { alert, say, show, type Steps } from '../ui';

export function isOwner(ctx: BotContext): boolean {
  return ctx.role === 'OWNER';
}

/** Payment cards, admins and prices are for owners only. */
export async function ownersOnly(ctx: BotContext): Promise<boolean> {
  if (isOwner(ctx)) return true;
  await alert(ctx, '🔒 Bu bo‘lim faqat bosh admin uchun');
  return false;
}

export const backHome = (kb = new InlineKeyboard()) => kb.text('🏠 Panel', 'a:home');

export function homeKeyboard(pending: number): InlineKeyboard {
  return new InlineKeyboard()
    .text(`📥 Yangi buyurtmalar${pending ? ` (${pending})` : ''}`, 'a:p')
    .row()
    .text('🟢 Ulanganlar', 'a:act')
    .text('⏳ Navbat', 'a:q')
    .row()
    .text('📜 Tarix', 'a:h:0')
    .text('🎁 Qo‘lda ulash', 'a:m')
    .row()
    .text('👥 Guruhlar', 'a:g')
    .text('💳 Kartalar', 'a:c')
    .row()
    .text('📊 Statistika', 'a:st')
    .text('📣 Xabar yuborish', 'a:bc')
    .row()
    .text('✏️ Matnlar', 'a:tx')
    .text('⚙️ Sozlamalar', 'a:set')
    .row()
    .text('👮 Adminlar', 'a:ad');
}

export async function showHome(ctx: BotContext, fresh = false): Promise<void> {
  const s = ctx.svc;
  const now = new Date();
  const [pending, active, queued, today, month, users, groups, cards] = await Promise.all([
    s.orders.count({ status: 'PENDING' }),
    s.orders.count({ status: 'ACTIVE' }),
    s.orders.count({ status: 'QUEUED' }),
    s.orders.revenue(startOfDay(0, now)),
    s.orders.revenue(startOfDay(29, now)),
    s.prisma.user.count(),
    s.groups.all(),
    s.settings.cards(),
  ]);
  const warnings: string[] = [];
  const working = groups.filter((g) => g.approved && !g.leftAt);
  if (!working.length) warnings.push('⚠️ Guruh ulanmagan — 👥 Guruhlar → ➕ Guruh qo‘shish.');
  for (const g of working) {
    if (!g.botIsAdmin) warnings.push(`⚠️ «${escapeHtml(g.title)}»: bot admin emas — obuna ishlamaydi.`);
    else if (!g.botCanDelete) warnings.push(`⚠️ «${escapeHtml(g.title)}»: «Xabarlarni o‘chirish» huquqi yo‘q.`);
  }
  for (const g of groups.filter((x) => !x.approved && !x.leftAt)) warnings.push(`👥 «${escapeHtml(g.title)}» tasdiq kutmoqda (👥 Guruhlar).`);
  if (!cards.length) warnings.push('⚠️ To‘lov kartasi kiritilmagan — 💳 Kartalar.');
  const text =
    '🛠 <b>Guruh boost — admin panel</b>\n\n' +
    `📥 Tekshiruvda: <b>${num(pending)}</b> ta buyurtma\n` +
    `🟢 Ulangan: <b>${num(active)}</b> · ⏳ Navbatda: <b>${num(queued)}</b>\n` +
    `💰 Bugun: <b>${money(today.sum)}</b> · 30 kun: <b>${money(month.sum)}</b>\n` +
    `👥 Guruhlar: ${num(working.length)} · 🤖 Bot foydalanuvchilari: ${num(users)}` +
    (warnings.length ? `\n\n${warnings.join('\n')}` : '');
  await show(ctx, text, homeKeyboard(pending), { fresh });
}

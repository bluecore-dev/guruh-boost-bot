import { InlineKeyboard, type Composer } from 'grammy';
import { money, num } from '../../lib/format';
import { escapeHtml } from '../../lib/html';
import { formatDateTime, startOfDay } from '../../lib/time';
import type { BotContext } from '../context';
import { backHome, show } from './ui';

export function registerStats(c: Composer<BotContext>): void {
  c.callbackQuery('a:st', async (ctx) => {
    const s = ctx.svc;
    const now = new Date();
    const [today, d7, d30, all, rejected30, usersTotal, usersToday, groups] = await Promise.all([
      s.orders.revenue(startOfDay(0, now)),
      s.orders.revenue(startOfDay(6, now)),
      s.orders.revenue(startOfDay(29, now)),
      s.orders.revenue(),
      s.orders.count({ status: 'REJECTED', decidedAt: { gte: startOfDay(29, now) } }),
      s.prisma.user.count(),
      s.prisma.user.count({ where: { createdAt: { gte: startOfDay(0, now) } } }),
      s.groups.working(),
    ]);
    const groupLines: string[] = [];
    for (const g of groups) {
      const a = await s.activity.summary(g.id, g.createdAt, now);
      groupLines.push(
        `👥 <b>${escapeHtml(g.title)}</b> — ${num(g.memberCount)} a’zo\n` +
          `   💬 bugun ${num(a.today.messages)} xabar · ${num(a.today.users)} a’zo` +
          (a.average ? `\n   📊 o‘rtacha ${num(a.average.messages)} xabar · ${num(a.average.users)} a’zo (${a.average.days} kun)` : ''),
      );
    }
    const text =
      `📊 <b>Statistika</b> — ${formatDateTime(now)}\n\n` +
      '💰 <b>Tushum</b> (tasdiqlangan buyurtmalar)\n' +
      `   bugun: <b>${money(today.sum)}</b> (${today.count} ta)\n` +
      `   7 kun: <b>${money(d7.sum)}</b> (${d7.count} ta)\n` +
      `   30 kun: <b>${money(d30.sum)}</b> (${d30.count} ta)\n` +
      `   jami: <b>${money(all.sum)}</b> (${all.count} ta)\n` +
      `   ❌ rad etilgan (30 kun): ${rejected30}\n\n` +
      `🤖 Bot foydalanuvchilari: <b>${num(usersTotal)}</b> (bugun +${num(usersToday)})\n\n` +
      (groupLines.length ? groupLines.join('\n\n') : 'Guruh ulanmagan.');
    await show(ctx, text, backHome(new InlineKeyboard().text('🔄 Yangilash', 'a:st').row()));
  });
}

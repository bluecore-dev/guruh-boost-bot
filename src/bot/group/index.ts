import { Composer } from 'grammy';
import type { BotContext } from '../context';

/** Everything that happens inside the guarded groups. */
export function groupComposer(): Composer<BotContext> {
  const c = new Composer<BotContext>();
  const g = c.chatType(['group', 'supergroup']);

  g.on('message', async (ctx) => {
    const msg = ctx.message;
    if (msg.migrate_to_chat_id) {
      await ctx.svc.groups.migrate(msg.chat.id, msg.migrate_to_chat_id);
      return;
    }
    await ctx.svc.guard.handle(msg);
  });

  // «✅ Obuna bo‘ldim» under a warning.
  g.callbackQuery(/^g:ok:(\d+)$/, async (ctx) => {
    const target = Number(ctx.match[1]);
    if (ctx.from.id !== target) {
      await ctx.answerCallbackQuery({ text: 'Bu tugma siz uchun emas 🙂', show_alert: true });
      return;
    }
    const r = await ctx.svc.guard.recheck(ctx.chat.id, ctx.from.id);
    if (!r.ok) {
      await ctx.answerCallbackQuery({ text: `❗ Hali obuna bo‘lmagansiz: ${r.titles.join(', ')}`.slice(0, 190), show_alert: true });
      return;
    }
    await ctx.answerCallbackQuery({ text: '✅ Rahmat! Endi guruhda yozishingiz mumkin.', show_alert: true });
    const m = ctx.callbackQuery.message;
    if (m) await ctx.svc.cleanup.deleteNow(ctx.chat.id, m.message_id);
  });

  g.on('callback_query', (ctx) => ctx.answerCallbackQuery().catch(() => undefined));
  return c;
}

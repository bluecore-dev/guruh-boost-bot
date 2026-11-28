import { InlineKeyboard, type Composer } from 'grammy';
import { num } from '../../lib/format';
import { broadcastReport } from '../../services/broadcast';
import type { BotContext } from '../context';
import { cancelInline } from '../keyboards';
import { alert, say, show, type Steps } from './ui';

export function registerBroadcast(c: Composer<BotContext>): void {
  c.callbackQuery('a:bc', async (ctx) => {
    const active = await ctx.svc.broadcast.active();
    if (active) {
      await show(ctx, broadcastReport(active), new InlineKeyboard().text('⏹ To‘xtatish', `a:bc:stop:${active.id}`).row().text('🏠 Panel', 'a:home'));
      return;
    }
    await ctx.svc.state.set(ctx.from.id, 'a.bc.compose');
    await say(
      ctx,
      '📣 <b>Xabar yuborish</b>\n\nBotning barcha foydalanuvchilariga (reklama beruvchilarga) yuboriladigan xabarni shu yerga yuboring: ' +
        'matn, rasm, video, tugmali post — istalgan turdagi bitta xabar.\n\n<i>Masalan: «Bugun 6 soatlik tarif 20 000 so‘m!»</i>',
      cancelInline(),
    );
  });

  c.callbackQuery('a:bc:go', async (ctx) => {
    const s = ctx.svc;
    const st = await s.state.get<{ fromChatId: number; messageId: number }>(ctx.from.id);
    if (st?.step !== 'a.bc.confirm') return void alert(ctx, 'Bu so‘rov eskirgan.');
    if (await s.broadcast.active()) return void alert(ctx, 'Boshqa xabar yuborilmoqda — tugashini kuting.');
    await s.state.clear(ctx.from.id);
    const job = await s.broadcast.create({ adminId: ctx.from.id, fromChatId: st.data.fromChatId, messageId: st.data.messageId });
    await ctx.editMessageReplyMarkup({ reply_markup: undefined }).catch(() => undefined);
    const status = await ctx.reply(broadcastReport(job), {
      parse_mode: 'HTML',
      reply_markup: new InlineKeyboard().text('⏹ To‘xtatish', `a:bc:stop:${job.id}`),
    });
    await s.broadcast.attachStatusMessage(job.id, status.chat.id, status.message_id);
  });

  c.callbackQuery(/^a:bc:stop:(\d+)$/, async (ctx) => {
    const b = await ctx.svc.broadcast.cancel(Number(ctx.match[1]));
    await ctx.answerCallbackQuery({ text: '⏹ To‘xtatildi' });
    if (b) await show(ctx, broadcastReport(b));
  });
}

export const broadcastSteps: Steps = {
  'a.bc.compose': async (ctx) => {
    const msg = ctx.message!;
    if (msg.media_group_id) {
      return say(ctx, '❗ Albom emas, bitta xabar yuboring. Bir nechta rasm kerak bo‘lsa — bittasini izoh bilan yuboring.', cancelInline());
    }
    const total = await ctx.svc.users.countReachable();
    await ctx.svc.state.set(ctx.from!.id, 'a.bc.confirm', { fromChatId: msg.chat.id, messageId: msg.message_id });
    await ctx.reply(`👆 Shu xabar <b>${num(total)}</b> ta foydalanuvchiga yuboriladi. Tasdiqlaysizmi?`, {
      parse_mode: 'HTML',
      reply_parameters: { message_id: msg.message_id },
      reply_markup: new InlineKeyboard().text('✅ Yuborish', 'a:bc:go').text('❌ Bekor qilish', 'x:cancel'),
    });
  },

  // Another message instead of pressing the button — use it as the new broadcast.
  'a.bc.confirm': (ctx, data) => broadcastSteps['a.bc.compose'](ctx, data),
};

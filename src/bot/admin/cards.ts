import { InlineKeyboard, type Composer } from 'grammy';
import { fmtCard } from '../../lib/format';
import { escapeHtml } from '../../lib/html';
import { WARN_TTL_CHOICES } from '../../services/settings';
import type { BotContext } from '../context';
import { cancelInline } from '../keyboards';
import { alert, backHome, ownersOnly, say, show, type Steps } from './ui';

const MAX_CARDS = 3;

async function showCards(ctx: BotContext): Promise<void> {
  const cards = await ctx.svc.settings.cards();
  const kb = new InlineKeyboard();
  cards.forEach((c, i) => kb.text(`🗑 ${fmtCard(c.number)}`, `a:c:${i}:d`).row());
  if (cards.length < MAX_CARDS) kb.text('➕ Karta qo‘shish', 'a:c:add').row();
  backHome(kb);
  await show(
    ctx,
    '💳 <b>To‘lov kartalari</b>\n\nMijoz buyurtma berganda shu karta(lar)ni ko‘radi va to‘lov chekini yuboradi.\n\n' +
      (cards.length
        ? cards.map((c) => `💳 <code>${fmtCard(c.number)}</code>${c.holder ? `\n👤 ${escapeHtml(c.holder)}` : ''}`).join('\n\n')
        : '⚠️ Karta kiritilmagan — mijozlar buyurtma bera olmaydi.') +
      (cards.length ? '\n\nO‘chirish uchun kartani bosing.' : ''),
    kb,
  );
}

async function showSettings(ctx: BotContext): Promise<void> {
  const ttl = await ctx.svc.settings.warnTtl();
  const kb = new InlineKeyboard();
  for (const s of WARN_TTL_CHOICES) kb.text(`${s === ttl ? '✅ ' : ''}${s < 60 ? `${s} s` : `${s / 60} daq`}`, `a:set:w:${s}`);
  kb.row();
  backHome(kb);
  await show(
    ctx,
    '⚙️ <b>Sozlamalar</b>\n\n' +
      `⏱ Guruhdagi «obuna bo‘ling» ogohlantirishi <b>${ttl < 60 ? `${ttl} soniyadan` : `${ttl / 60} daqiqadan`}</b> keyin o‘chadi.\n\n` +
      'Guruhga oid sozlamalar (joylar soni, tariflar, vitrina, e’lon) — 👥 Guruhlar bo‘limida.',
    kb,
  );
}

export function registerCards(c: Composer<BotContext>): void {
  c.callbackQuery('a:c', async (ctx) => {
    if (!(await ownersOnly(ctx))) return;
    await showCards(ctx);
  });

  c.callbackQuery('a:c:add', async (ctx) => {
    if (!(await ownersOnly(ctx))) return;
    await ctx.svc.state.set(ctx.from.id, 'a.card.num');
    await say(ctx, '💳 Karta raqamini yuboring (16 xonali, masalan <code>8600 1234 5678 9012</code>):', cancelInline());
  });

  c.callbackQuery(/^a:c:(\d+):d$/, async (ctx) => {
    if (!(await ownersOnly(ctx))) return;
    const cards = await ctx.svc.settings.cards();
    const i = Number(ctx.match[1]);
    if (!cards[i]) return void alert(ctx, 'Karta topilmadi.');
    await show(
      ctx,
      `🗑 <code>${fmtCard(cards[i].number)}</code> o‘chirilsinmi?`,
      new InlineKeyboard().text('✅ Ha', `a:c:${i}:d!`).text('⬅️ Yo‘q', 'a:c'),
    );
  });

  c.callbackQuery(/^a:c:(\d+):d!$/, async (ctx) => {
    if (!(await ownersOnly(ctx))) return;
    const cards = await ctx.svc.settings.cards();
    cards.splice(Number(ctx.match[1]), 1);
    await ctx.svc.settings.setCards(cards);
    await ctx.answerCallbackQuery({ text: '🗑 O‘chirildi' });
    await showCards(ctx);
  });

  c.callbackQuery('a:set', (ctx) => showSettings(ctx));
  c.callbackQuery(/^a:set:w:(\d+)$/, async (ctx) => {
    const v = Number(ctx.match[1]);
    if (!WARN_TTL_CHOICES.includes(v)) return;
    await ctx.svc.settings.set('warn_ttl', String(v));
    await showSettings(ctx);
  });
}

export const cardSteps: Steps = {
  'a.card.num': async (ctx) => {
    const digits = (ctx.message?.text ?? '').replace(/\D/g, '');
    if (digits.length < 16 || digits.length > 19) return say(ctx, '❗ Karta raqami 16 xonali bo‘lishi kerak. Qayta yuboring.', cancelInline());
    await ctx.svc.state.set(ctx.from!.id, 'a.card.holder', { number: digits });
    await say(ctx, '👤 Karta egasining ism-familiyasini yuboring (mijoz to‘lovda shu ismni ko‘radi):', cancelInline());
  },

  'a.card.holder': async (ctx, data) => {
    const holder = (ctx.message?.text ?? '').trim();
    if (!holder || holder.length > 64) return say(ctx, '❗ Ism-familiyani yuboring (64 belgigacha).', cancelInline());
    const cards = await ctx.svc.settings.cards();
    if (cards.length >= MAX_CARDS) cards.shift();
    cards.push({ number: String(data.number), holder });
    await ctx.svc.settings.setCards(cards);
    await ctx.svc.state.clear(ctx.from!.id);
    await say(ctx, '✅ Karta saqlandi.');
    await showCards(ctx);
  },
};

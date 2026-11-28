import { InlineKeyboard, type Composer } from 'grammy';
import { entitiesToHtml, escapeHtml, MESSAGE_LIMIT, plainLength } from '../../lib/html';
import { isTextKey, TEXT_KEYS, TEXTS, type TextKey } from '../../services/texts';
import type { BotContext } from '../context';
import { cancelInline } from '../keyboards';
import { backHome, say, show, type Steps } from './ui';

/** Group warnings and announcements must stay short. */
const LIMITS: Partial<Record<TextKey, number>> = { warn_text: 300, announce_text: 600, rules_text: 600 };

async function showList(ctx: BotContext): Promise<void> {
  const kb = new InlineKeyboard();
  for (const key of TEXT_KEYS) {
    const custom = await ctx.svc.settings.isCustom(key);
    kb.text(`${TEXTS[key].label}${custom ? ' ✏️' : ''}`, `a:tx:${key}`).row();
  }
  backHome(kb);
  await show(ctx, '✏️ <b>Matnlar</b>\n\nBotdagi matnlarni shu yerdan o‘zgartirasiz. ✏️ — o‘zgartirilgan matn.', kb);
}

async function showText(ctx: BotContext, key: TextKey): Promise<void> {
  const t = TEXTS[key];
  const custom = await ctx.svc.settings.isCustom(key);
  const kb = new InlineKeyboard().text('✏️ O‘zgartirish', `a:tx:${key}:e`).row();
  if (custom) kb.text('♻️ Asl holiga qaytarish', `a:tx:${key}:r`).row();
  kb.text('⬅️ Matnlar', 'a:tx');
  backHome(kb);
  await show(ctx, `<b>${t.label}</b>\nO‘zgaruvchilar: <code>${t.placeholders}</code>\n\n— — — hozirgi matn — — —\n\n${await ctx.svc.settings.text(key)}`, kb);
}

export function registerTexts(c: Composer<BotContext>): void {
  c.callbackQuery('a:tx', (ctx) => showList(ctx));

  c.callbackQuery(/^a:tx:(\w+)$/, async (ctx) => {
    if (isTextKey(ctx.match[1])) await showText(ctx, ctx.match[1]);
  });

  c.callbackQuery(/^a:tx:(\w+):e$/, async (ctx) => {
    const key = ctx.match[1];
    if (!isTextKey(key)) return;
    await ctx.svc.state.set(ctx.from.id, 'a.tx', { key });
    await say(
      ctx,
      `✏️ <b>${TEXTS[key].label}</b> uchun yangi matnni yuboring.\n\n` +
        `O‘zgaruvchilar: <code>${TEXTS[key].placeholders}</code> — matnga shunday yozsangiz, bot o‘rniga qiymat qo‘yadi.\n` +
        '<i>Qalin, kursiv, havola formatlari saqlanadi.</i>',
      cancelInline(),
    );
  });

  c.callbackQuery(/^a:tx:(\w+):r$/, async (ctx) => {
    const key = ctx.match[1];
    if (!isTextKey(key)) return;
    await ctx.svc.settings.remove(key);
    await ctx.answerCallbackQuery({ text: '♻️ Asl matn qaytarildi' });
    await showText(ctx, key);
  });
}

export const textSteps: Steps = {
  'a.tx': async (ctx, data) => {
    const key = String(data.key);
    if (!isTextKey(key)) return ctx.svc.state.clear(ctx.from!.id);
    const msg = ctx.message!;
    if (!msg.text) return say(ctx, '📝 Matnni oddiy xabar qilib yuboring.', cancelInline());
    const html = entitiesToHtml(msg.text, msg.entities).trim();
    const limit = LIMITS[key] ?? MESSAGE_LIMIT - 1000;
    if (plainLength(html) > limit) return say(ctx, `❗ Matn juda uzun (${plainLength(html)} belgi). Ko‘pi bilan ${limit} belgi.`, cancelInline());
    await ctx.svc.settings.set(key, html);
    await ctx.svc.state.clear(ctx.from!.id);
    await say(ctx, `✅ «${escapeHtml(TEXTS[key].label)}» yangilandi.`);
    await showText(ctx, key);
  },
};

import type { Group, Tariff } from '@prisma/client';
import { GrammyError, InlineKeyboard, InputFile } from 'grammy';
import { fmtHours, money, num } from '../../lib/format';
import { CAPTION_LIMIT, escapeHtml, plainLength } from '../../lib/html';
import { formatMoment } from '../../lib/time';
import type { Services } from '../../services';
import type { BotContext } from '../context';
import { HTML } from '../ui';

/** "✅ hozir bo‘sh" / "⏳ band — keyingi bo‘sh vaqt: bugun 18:30" / "⛔ hozircha joy yo‘q". */
export function slotLine(at: Date | null, now: Date): string {
  if (!at) return '⛔ Hozircha bo‘sh joy yo‘q';
  if (at.getTime() <= now.getTime()) return '✅ Joy bo‘sh — to‘lov tasdiqlanishi bilan darhol ulanadi';
  return `⏳ Joylar band — keyingi bo‘sh vaqt: <b>${formatMoment(at, now)}</b> (navbat bilan)`;
}

export function tariffLabel(t: Pick<Tariff, 'hours' | 'price'>): string {
  return `⏱ ${fmtHours(t.hours)} — ${money(t.price)}`;
}

/** Everything an advertiser wants to know about the group, in one caption. */
export async function showcaseText(svc: Services, g: Group, now = new Date()): Promise<string> {
  const [act, tariffs, at] = await Promise.all([svc.activity.summary(g.id, g.createdAt, now), svc.groups.tariffs(g.id), svc.orders.estimate(g, now)]);
  const lines = [`👥 <b>${escapeHtml(g.title)}</b>`];
  lines.push(g.username ? `🔗 @${escapeHtml(g.username)}` : '🔒 Yopiq guruh');
  lines.push('');
  if (g.memberCount) lines.push(`👤 A’zolar: <b>${num(g.memberCount)}</b>`);
  if (act.average) {
    lines.push(`💬 Kunlik faollik: ~<b>${num(act.average.messages)}</b> xabar · <b>${num(act.average.users)}</b> faol a’zo`);
    lines.push(`<i>   (oxirgi ${act.average.days} kunlik o‘rtacha)</i>`);
    lines.push(`📈 Bugun: ${num(act.today.messages)} xabar · ${num(act.today.users)} a’zo yozdi`);
  } else {
    lines.push(`💬 Bugungi faollik: <b>${num(act.today.messages)}</b> xabar · <b>${num(act.today.users)}</b> faol a’zo`);
  }
  if (g.about.trim()) lines.push('', g.about.trim());
  lines.push('', '💰 <b>Narxlar</b>');
  if (tariffs.length) for (const t of tariffs) lines.push(tariffLabel(t));
  else lines.push('— hali kiritilmagan');
  lines.push('', `🪑 ${slotLine(at, now)}`);
  return lines.join('\n');
}

export function showcaseKeyboard(svc: Services, g: Group, many: boolean): InlineKeyboard {
  const kb = new InlineKeyboard().text('➕ Guruhga kanal ulash', `u:buy:${g.id}`).row();
  const link = svc.groups.link(g);
  if (link) kb.url('👀 Guruhni ko‘rish', link).row();
  if (many) kb.text('⬅️ Guruhlar', 'u:gl');
  return kb;
}

/** Sends the showcase as a photo (banner / group photo) with the caption; text-only if there is no picture. */
export async function sendShowcase(ctx: BotContext, group: Group, many: boolean): Promise<void> {
  const svc = ctx.svc;
  const g = await svc.groups.refresh(group);
  const text = await showcaseText(svc, g);
  const kb = showcaseKeyboard(svc, g, many);
  const pic = plainLength(text) <= CAPTION_LIMIT ? await svc.groups.picture(g) : null;
  if (pic) {
    try {
      const m = await ctx.replyWithPhoto(pic, { caption: text, parse_mode: 'HTML', reply_markup: kb });
      if (pic instanceof InputFile && m.photo?.length) await svc.groups.savePhotoCopy(g.id, m.photo[m.photo.length - 1].file_id);
      return;
    } catch (err) {
      svc.logger.warn({ err: err instanceof GrammyError ? err.description : String(err), group: g.id }, 'showcase photo failed');
    }
  }
  await ctx.reply(text, { ...HTML, reply_markup: kb });
}

/** Several groups: a short list to choose from. */
export async function sendGroupList(ctx: BotContext, groups: Group[], edit = false): Promise<void> {
  const kb = new InlineKeyboard();
  const lines = ['👥 <b>Guruhlarimiz</b>', '', 'Kanalingizni qaysi guruhga ulaymiz? Guruhni tanlang — a’zolar, faollik va narxlarni ko‘rasiz.', ''];
  groups.forEach((g, i) => {
    lines.push(`${i + 1}. <b>${escapeHtml(g.title)}</b>${g.memberCount ? ` — ${num(g.memberCount)} a’zo` : ''}`);
    kb.text(`${i + 1}. ${g.title}`.slice(0, 60), `u:g:${g.id}`).row();
  });
  const text = lines.join('\n');
  if (edit && ctx.callbackQuery?.message && 'text' in ctx.callbackQuery.message) {
    await ctx.editMessageText(text, { ...HTML, reply_markup: kb }).catch(() => undefined);
    return;
  }
  await ctx.reply(text, { ...HTML, reply_markup: kb });
}

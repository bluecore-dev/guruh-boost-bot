import { GrammyError, type InlineKeyboard, type Keyboard } from 'grammy';
import { CAPTION_LIMIT, plainLength } from '../lib/html';
import type { Services } from '../services';
import type { BotContext } from './context';
import { mainKeyboard } from './keyboards';

export const HTML = { parse_mode: 'HTML' as const, link_preview_options: { is_disabled: true } };

export type StepHandler = (ctx: BotContext, data: Record<string, unknown>) => Promise<unknown>;
export type Steps = Record<string, StepHandler>;

/**
 * Shows a screen: edits the pressed message in place when possible, otherwise sends a new one.
 * `caption` — a photo message (the showcase) may have its caption replaced.
 */
export async function show(ctx: BotContext, text: string, kb?: InlineKeyboard, o: { fresh?: boolean; caption?: boolean } = {}): Promise<void> {
  const msg = ctx.callbackQuery?.message;
  if (!o.fresh && msg) {
    try {
      if ('text' in msg && msg.text !== undefined) {
        await ctx.editMessageText(text, { ...HTML, reply_markup: kb });
        return;
      }
      if (o.caption && 'photo' in msg && msg.photo && plainLength(text) <= CAPTION_LIMIT) {
        await ctx.editMessageCaption({ caption: text, parse_mode: 'HTML', reply_markup: kb });
        return;
      }
    } catch (err) {
      if (err instanceof GrammyError && /not modified/.test(err.description)) return;
    }
  }
  await ctx.reply(text, { ...HTML, reply_markup: kb });
}

export function say(ctx: BotContext, text: string, kb?: InlineKeyboard | Keyboard) {
  return ctx.reply(text, { ...HTML, reply_markup: kb });
}

/** The persistent bottom menu for this person. */
export async function menuFor(svc: Services, userId: number): Promise<Keyboard> {
  const [role, listed] = await Promise.all([svc.admins.roleOf(userId), svc.groups.listed()]);
  return mainKeyboard(role != null, listed.length > 1);
}

/** Sends a message that also brings back the bottom menu (after a one-time «pick a chat» keyboard). */
export async function withMenu(ctx: BotContext, text: string): Promise<void> {
  await ctx.reply(text, { ...HTML, reply_markup: await menuFor(ctx.svc, ctx.from!.id) });
}

/** Answers a button with a short alert. */
export function alert(ctx: BotContext, text: string) {
  return ctx.answerCallbackQuery({ text: text.slice(0, 190), show_alert: true }).catch(() => undefined);
}

import { sequentialize } from '@grammyjs/runner';
import { GrammyError, InlineKeyboard, type Bot, type BotError, type NextFunction } from 'grammy';
import type { ChatMember } from 'grammy/types';
import { fullName } from '../lib/format';
import { escapeHtml } from '../lib/html';
import type { Services } from '../services';
import { channelHtml } from '../services/order-text';
import { adminComposer, adminSteps } from './admin';
import { showHome } from './admin/ui';
import type { BotContext } from './context';
import { groupComposer } from './group';
import { BTN, MENU_LABELS } from './keyboards';
import { withMenu } from './ui';
import { onChannelPromoted, userComposer, userSteps } from './user';

export const ALLOWED_UPDATES = ['message', 'callback_query', 'my_chat_member', 'chat_member'] as const;

const RATE_WINDOW_MS = 10_000;
const RATE_MAX = 20;

/** Per-user flood guard in private chat: more than 20 updates in 10 s are dropped (admins are exempt). */
function rateLimiter() {
  const hits = new Map<number, { start: number; n: number }>();
  let lastSweep = Date.now();
  return async (ctx: BotContext, next: NextFunction) => {
    const id = ctx.from?.id;
    if (!id || ctx.role) return next();
    const now = Date.now();
    if (now - lastSweep > 60_000) {
      for (const [k, v] of hits) if (now - v.start > RATE_WINDOW_MS) hits.delete(k);
      lastSweep = now;
    }
    const h = hits.get(id);
    if (!h || now - h.start > RATE_WINDOW_MS) {
      hits.set(id, { start: now, n: 1 });
      return next();
    }
    if (++h.n > RATE_MAX) return;
    return next();
  };
}

function isMember(m: ChatMember): boolean {
  if (m.status === 'creator' || m.status === 'administrator' || m.status === 'member') return true;
  return m.status === 'restricted' && m.is_member;
}

/** The bot was added to / removed from a group or a channel, or a user blocked it. */
async function onMyChatMember(ctx: BotContext): Promise<void> {
  const s = ctx.svc;
  const upd = ctx.myChatMember!;
  const chat = upd.chat;
  const member = upd.new_chat_member;
  const status = member.status;
  const by = upd.from;

  if (chat.type === 'private') {
    if (status === 'kicked') await s.users.markBlocked(chat.id);
    return;
  }

  if (chat.type === 'channel') {
    if (status === 'administrator') {
      // A client made the bot an admin of his channel while ordering → continue right away.
      await onChannelPromoted(s, by.id, { id: chat.id, title: chat.title, username: chat.username });
      return;
    }
    const affected = (await s.orders.allActive()).filter((o) => Number(o.channelId) === chat.id);
    for (const o of affected) await s.orders.reportUncheckable(o, true);
    return;
  }

  // A group or a supergroup.
  const byAdmin = (await s.admins.roleOf(by.id)) != null;
  const { group, created } = await s.groups.onBotMember(chat, member, byAdmin, by.id);
  const title = escapeHtml(group.title);
  if (status === 'left' || status === 'kicked') {
    if (!group.approved) return;
    const active = await s.orders.activeFor(group.id);
    await s.notifier.owners(
      `⚠️ Bot «<b>${title}</b>» guruhidan chiqarildi — majburiy obuna u yerda ishlamaydi.` +
        (active.length ? `\n\n🟢 Ulangan kanallar: ${active.map((o) => channelHtml(o)).join(', ')}` : '') +
        '\n\nBotni qayta qo‘shing va admin qiling.',
    );
    return;
  }
  if (!group.approved) {
    await s.notifier.owners(
      `👥 Bot «<b>${title}</b>» guruhiga qo‘shildi.\nQo‘shgan: ${escapeHtml(fullName(by))}${by.username ? ` (@${escapeHtml(by.username)})` : ''}\n\n` +
        'Bu guruhda majburiy obuna sotamizmi?',
      {
        topic: `group-added:${group.id}`,
        everyMs: 10 * 60_000,
        keyboard: new InlineKeyboard().text('✅ Ha, ulash', `a:g:${group.id}:ok`).text('🚪 Chiqib ketish', `a:g:${group.id}:leave!`),
      },
    );
    return;
  }
  const fresh = await s.groups.refresh(group, true);
  const kb = new InlineKeyboard().text('⚙️ Guruh sozlamalari', `a:g:${group.id}`);
  const text =
    fresh.botIsAdmin && fresh.botCanDelete
      ? `✅ Bot «<b>${title}</b>» guruhida admin — majburiy obuna ishlashga tayyor.${created ? '\n\nGuruh vitrinaga qo‘shildi. Tariflar: 6/12/24 soat (o‘zgartirish mumkin).' : ''}`
      : fresh.botIsAdmin
        ? `⚠️ Bot «<b>${title}</b>» guruhida admin, lekin <b>«Xabarlarni o‘chirish»</b> huquqi yo‘q — majburiy obuna ishlamaydi. Huquqni yoqing.`
        : `⚠️ Bot «<b>${title}</b>» guruhiga qo‘shildi, lekin admin emas. Botni <b>admin</b> qiling va «Xabarlarni o‘chirish» huquqini bering.`;
  if (byAdmin) await s.api.sendMessage(by.id, text, { parse_mode: 'HTML', reply_markup: kb }).catch(() => undefined);
  else await s.notifier.owners(text, { keyboard: kb });
}

/** Someone joined/left a chat where the bot is an admin: a connected channel, or a guarded group. */
async function onChatMember(ctx: BotContext): Promise<void> {
  const u = ctx.chatMember!;
  const was = isMember(u.old_chat_member);
  const now = isMember(u.new_chat_member);
  const userId = u.new_chat_member.user.id;
  if (was !== now && u.chat.type !== 'private') await ctx.svc.guard.onChannelMember(u.chat.id, userId, now);
  const adminChange = ['creator', 'administrator'].includes(u.old_chat_member.status) || ['creator', 'administrator'].includes(u.new_chat_member.status);
  if (adminChange) ctx.svc.groups.forgetChatAdmins(u.chat.id);
}

async function cancel(ctx: BotContext): Promise<void> {
  const st = await ctx.svc.state.get(ctx.from!.id);
  await ctx.svc.state.clear(ctx.from!.id);
  if (ctx.callbackQuery) {
    await ctx.answerCallbackQuery({ text: 'Bekor qilindi' }).catch(() => undefined);
    await ctx.editMessageReplyMarkup({ reply_markup: undefined }).catch(() => undefined);
  }
  await withMenu(ctx, '❌ Bekor qilindi.');
  if (ctx.role && st?.step.startsWith('a.')) await showHome(ctx, true);
}

export function setupBot(bot: Bot<BotContext>, svc: Services): void {
  const onError = async (err: BotError<BotContext>) => {
    const e = err.error;
    const from = err.ctx.from?.id;
    if (e instanceof GrammyError && e.error_code === 403 && from && err.ctx.chat?.type === 'private') {
      await svc.users.markBlocked(from).catch(() => undefined);
      return;
    }
    if (e instanceof GrammyError && /query is too old|message is not modified|query ID is invalid/.test(e.description)) return;
    svc.logger.error({ err: e instanceof Error ? { message: e.message, stack: e.stack } : String(e), update: err.ctx.update.update_id }, 'update failed');
    if (err.ctx.role && err.ctx.chat?.type === 'private') {
      await err.ctx.reply('⚠️ Xatolik yuz berdi. Qayta urinib ko‘ring yoki /admin ni bosing.').catch(() => undefined);
    }
  };
  bot.catch(onError);

  // Private chats: one update at a time per person. Groups: per member, so one slow check never holds the group.
  bot.use(
    sequentialize((ctx: BotContext) => {
      const chat = ctx.chat;
      if (!chat) return ctx.from?.id.toString();
      // «📢 Kanalni tanlash» yields two updates (bot promoted in the channel + chat_shared in private):
      // handle both in the client's queue so the order continues exactly once.
      if (chat.type === 'channel' && ctx.myChatMember) return ctx.myChatMember.from.id.toString();
      if (chat.type === 'private' || !ctx.from) return chat.id.toString();
      return `${chat.id}:${ctx.from.id}`;
    }),
  );
  // Catches errors in polling and in tests alike (bot.catch alone covers only polling).
  const b = bot.errorBoundary(onError);
  b.use(async (ctx, next) => {
    ctx.svc = svc;
    ctx.role = null;
    await next();
  });

  b.on('my_chat_member', onMyChatMember);
  b.on('chat_member', onChatMember);
  b.use(groupComposer());

  const pm = b.chatType('private');
  pm.use(async (ctx, next) => {
    ctx.role = await svc.admins.roleOf(ctx.from.id);
    await svc.users.touch(ctx.from).catch((err) => svc.logger.warn({ err: String(err) }, 'user touch failed'));
    await next();
  });
  pm.use(rateLimiter());

  // Every button press is answered once (removes the spinner) — after its handler ran, unless it answered itself.
  pm.on('callback_query:data', async (ctx, next) => {
    let answered = false;
    ctx.api.config.use((prev, method, payload, signal) => {
      if (method === 'answerCallbackQuery') answered = true;
      return prev(method, payload, signal);
    });
    await next();
    if (!answered) await ctx.answerCallbackQuery().catch(() => undefined);
  });

  // Commands and menu buttons always leave a wizard and work as usual.
  pm.on('message:text', async (ctx, next) => {
    const t = ctx.message.text;
    if (t !== BTN.cancel && (t.startsWith('/') || MENU_LABELS.has(t))) await svc.state.clear(ctx.from.id);
    await next();
  });
  pm.command('cancel', cancel);
  pm.hears(BTN.cancel, cancel);
  pm.callbackQuery('x:cancel', cancel);

  pm.use(adminComposer());
  pm.use(userComposer());

  // Wizard input: the step decides who handles the message.
  pm.on('message', async (ctx, next) => {
    const st = await svc.state.get(ctx.from.id);
    if (!st) return next();
    const handler = st.step.startsWith('a.') ? (ctx.role ? adminSteps[st.step] : undefined) : userSteps[st.step];
    if (handler) return void (await handler(ctx, st.data));
    await svc.state.clear(ctx.from.id);
    return next();
  });

  pm.on('message', async (ctx) => {
    const m = ctx.message;
    if (m.photo || m.document) {
      await withMenu(
        ctx,
        '🧾 Chek buyurtma jarayonida yuboriladi: «➕ Kanal ulash» → muddat → kanal → to‘lov → chek.\n\n' +
          'To‘lov qilib bo‘lgan bo‘lsangiz va muammo chiqsa — «📞 Bog‘lanish» orqali yozing.',
      );
      return;
    }
    await withMenu(ctx, '👇 Kerakli bo‘limni tanlang.');
  });

  // Old buttons nobody handles any more — just stop the spinner.
  b.on('callback_query', (ctx) => ctx.answerCallbackQuery().catch(() => undefined));
}

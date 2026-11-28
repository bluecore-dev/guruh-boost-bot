import type { Admin, AdminRole } from '@prisma/client';
import { InlineKeyboard, type Composer } from 'grammy';
import { escapeHtml } from '../../lib/html';
import { AdminError } from '../../services/admins';
import { setAdminCommands } from '../commands';
import type { BotContext } from '../context';
import { REQUEST, cancelInline, mainKeyboard, pickUserKeyboard } from '../keyboards';
import { withMenu } from '../ui';
import { alert, backHome, isOwner, ownersOnly, say, show, type Steps } from './ui';

const ROLE: Record<AdminRole, string> = { OWNER: '👑 bosh admin', ADMIN: '👤 admin' };

function line(a: Admin): string {
  return `${a.role === 'OWNER' ? '👑' : '👤'} ${escapeHtml(a.name || 'Admin')} — <code>${a.userId}</code>`;
}

async function showList(ctx: BotContext): Promise<void> {
  const list = await ctx.svc.admins.list();
  const owner = isOwner(ctx);
  const kb = new InlineKeyboard();
  if (owner) {
    for (const a of list) kb.text(`${a.role === 'OWNER' ? '👑' : '👤'} ${a.name || a.userId}`.slice(0, 60), `a:ad:${a.userId}`).row();
    kb.text('➕ Admin qo‘shish', 'a:ad:add').row();
  }
  backHome(kb);
  await show(
    ctx,
    '👮 <b>Adminlar</b>\n\n' +
      list.map(line).join('\n') +
      '\n\n👑 <b>Bosh admin</b> — hamma narsa: kartalar, narxlar, guruhlar, adminlar.\n' +
      '👤 <b>Admin</b> — buyurtmalarni tasdiqlash/rad etish, ulanishlar, qo‘lda ulash, xabar yuborish, statistika.\n\n' +
      'Yangi buyurtmalar hamma adminlarga keladi.' +
      (owner ? '' : '\n\n<i>Adminlarni faqat bosh admin boshqaradi.</i>'),
    kb,
  );
}

async function showCard(ctx: BotContext, a: Admin): Promise<void> {
  const kb = new InlineKeyboard()
    .text(a.role === 'OWNER' ? '👤 Oddiy admin qilish' : '👑 Bosh admin qilish', `a:ad:${a.userId}:r`)
    .row()
    .text('🗑 Adminlikdan olish', `a:ad:${a.userId}:d`)
    .row()
    .text('⬅️ Adminlar', 'a:ad');
  await show(ctx, `${line(a)}\n\nRoli: ${ROLE[a.role]}${Number(a.userId) === ctx.from!.id ? '\n\n<i>Bu — siz.</i>' : ''}`, kb);
}

interface PickedUser {
  userId: number;
  name: string;
}

/** A user picked with the request_users button, a forwarded message, or a numeric id. 'hidden' = forward privacy. */
async function userFromMessage(ctx: BotContext): Promise<PickedUser | 'hidden' | null> {
  const msg = ctx.message!;
  const shared = msg.users_shared?.request_id === REQUEST.user ? msg.users_shared.users[0] : undefined;
  if (shared) {
    return { userId: shared.user_id, name: [shared.first_name, shared.last_name].filter(Boolean).join(' ') || shared.username || 'Foydalanuvchi' };
  }
  if (msg.forward_origin?.type === 'user') {
    const u = msg.forward_origin.sender_user;
    return { userId: u.id, name: [u.first_name, u.last_name].filter(Boolean).join(' ') };
  }
  if (msg.forward_origin?.type === 'hidden_user') return 'hidden';
  if (msg.text && /^\d{5,15}$/.test(msg.text.trim())) {
    const id = Number(msg.text.trim());
    const known = await ctx.svc.users.find(id);
    return { userId: id, name: known ? [known.firstName, known.lastName].filter(Boolean).join(' ') : 'Foydalanuvchi' };
  }
  return null;
}

export function registerAdmins(c: Composer<BotContext>): void {
  c.callbackQuery('a:ad', (ctx) => showList(ctx));

  c.callbackQuery('a:ad:add', async (ctx) => {
    if (!(await ownersOnly(ctx))) return;
    await ctx.svc.state.set(ctx.from.id, 'a.ad.add');
    await say(
      ctx,
      '➕ <b>Admin qo‘shish</b>\n\n👇 «👤 Foydalanuvchini tanlash» tugmasi bilan kontaktlardan tanlang.\n\n' +
        'Yoki uning Telegram ID raqamini yuboring, yoki undan kelgan xabarni forward qiling.',
      pickUserKeyboard(),
    );
  });

  c.callbackQuery(/^a:ad:new:(\d+):([AO])$/, async (ctx) => {
    if (!(await ownersOnly(ctx))) return;
    const s = ctx.svc;
    const st = await s.state.get<PickedUser>(ctx.from.id);
    const userId = Number(ctx.match[1]);
    if (st?.step !== 'a.ad.role' || st.data.userId !== userId) return void alert(ctx, 'Bu so‘rov eskirgan — qaytadan qo‘shing.');
    const role: AdminRole = ctx.match[2] === 'O' ? 'OWNER' : 'ADMIN';
    await s.admins.add(userId, role, st.data.name, ctx.from.id);
    await s.state.clear(ctx.from.id);
    await setAdminCommands(s.api, userId);
    let notified = true;
    try {
      await s.api.sendMessage(userId, `🎉 Siz <b>Guruh boost</b> botida ${ROLE[role]} etib tayinlandingiz.\n\nPanelni ochish: /admin`, {
        parse_mode: 'HTML',
        reply_markup: mainKeyboard(true),
      });
    } catch {
      notified = false;
    }
    await show(
      ctx,
      `✅ <b>${escapeHtml(st.data.name)}</b> — ${ROLE[role]}.` + (notified ? '' : '\n\n⚠️ U hali botga /start bosmagan — bosgach, /admin orqali panelni ochadi.'),
      new InlineKeyboard().text('⬅️ Adminlar', 'a:ad'),
    );
  });

  c.callbackQuery(/^a:ad:(\d+)$/, async (ctx) => {
    if (!(await ownersOnly(ctx))) return;
    const a = await ctx.svc.admins.get(Number(ctx.match[1]));
    if (a) await showCard(ctx, a);
    else await showList(ctx);
  });

  c.callbackQuery(/^a:ad:(\d+):r$/, async (ctx) => {
    if (!(await ownersOnly(ctx))) return;
    const a = await ctx.svc.admins.get(Number(ctx.match[1]));
    if (!a) return;
    try {
      await ctx.svc.admins.setRole(Number(a.userId), a.role === 'OWNER' ? 'ADMIN' : 'OWNER');
    } catch (err) {
      if (err instanceof AdminError) return void alert(ctx, err.message);
      throw err;
    }
    const fresh = await ctx.svc.admins.get(Number(a.userId));
    if (fresh) await showCard(ctx, fresh);
  });

  c.callbackQuery(/^a:ad:(\d+):d$/, async (ctx) => {
    if (!(await ownersOnly(ctx))) return;
    const a = await ctx.svc.admins.get(Number(ctx.match[1]));
    if (!a) return;
    await show(ctx, `🗑 ${line(a)}\nadminlikdan olinsinmi?`, new InlineKeyboard().text('✅ Ha', `a:ad:${a.userId}:dok`).text('⬅️ Yo‘q', `a:ad:${a.userId}`));
  });

  c.callbackQuery(/^a:ad:(\d+):dok$/, async (ctx) => {
    if (!(await ownersOnly(ctx))) return;
    const id = Number(ctx.match[1]);
    try {
      await ctx.svc.admins.remove(id);
    } catch (err) {
      if (err instanceof AdminError) return void alert(ctx, err.message);
      throw err;
    }
    await ctx.api.deleteMyCommands({ scope: { type: 'chat', chat_id: id } }).catch(() => undefined);
    if (id === ctx.from.id) return void (await show(ctx, '✅ Siz adminlikdan chiqdingiz.'));
    await showList(ctx);
  });
}

export const adminSteps_: Steps = {
  'a.ad.add': async (ctx) => {
    const p = await userFromMessage(ctx);
    if (p === 'hidden') {
      return say(ctx, '❗ Bu foydalanuvchi forward’da profilini yashirgan. «👤 Foydalanuvchini tanlash» tugmasidan foydalaning yoki ID yuboring.', pickUserKeyboard());
    }
    if (!p) return say(ctx, '❗ Tushunmadim. Tugma orqali tanlang yoki Telegram ID raqamini yuboring.', pickUserKeyboard());
    if (p.userId === ctx.svc.me.id) return say(ctx, '❗ Botning o‘zini admin qilib bo‘lmaydi.', cancelInline());
    await ctx.svc.state.set(ctx.from!.id, 'a.ad.role', p);
    await withMenu(ctx, `👤 Tanlandi: <b>${escapeHtml(p.name)}</b> (<code>${p.userId}</code>)`);
    await say(
      ctx,
      'Qaysi rol berilsin?',
      new InlineKeyboard().text('👤 Admin', `a:ad:new:${p.userId}:A`).text('👑 Bosh admin', `a:ad:new:${p.userId}:O`).row().text('❌ Bekor qilish', 'x:cancel'),
    );
  },

  'a.ad.role': async (ctx) => {
    await say(ctx, '👆 Rolni tugmalardan tanlang.');
  },
};

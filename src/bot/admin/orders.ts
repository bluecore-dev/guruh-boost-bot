import type { Order, OrderStatus } from '@prisma/client';
import { InlineKeyboard, type Composer } from 'grammy';
import { fmtHours, num } from '../../lib/format';
import { entitiesToHtml, escapeHtml } from '../../lib/html';
import { formatLeft, formatMoment } from '../../lib/time';
import { STATUS_ICON, STATUS_LABEL, adminOrderText, channelShort } from '../../services/order-text';
import { REJECT_REASONS, orderLine } from '../../services/orders';
import type { BotContext } from '../context';
import { cancelInline } from '../keyboards';
import { HTML } from '../ui';
import { alert, backHome, say, show, type Steps } from './ui';

const HISTORY: OrderStatus[] = ['DONE', 'STOPPED', 'REJECTED', 'CANCELLED', 'MERGED'];
const PAGE = 10;

function backTo(o: Order): [string, string] {
  if (o.status === 'PENDING') return ['⬅️ Yangi buyurtmalar', 'a:p'];
  if (o.status === 'QUEUED') return ['⬅️ Navbat', 'a:q'];
  if (o.status === 'ACTIVE') return ['⬅️ Ulanganlar', 'a:act'];
  return ['⬅️ Tarix', 'a:h:0'];
}

/** Was the button pressed under an order notification (receipt photo) rather than in the panel? */
function onNotice(ctx: BotContext): boolean {
  const m = ctx.callbackQuery?.message;
  return !!m && (('photo' in m && !!m.photo) || ('document' in m && !!m.document));
}

export async function showOrder(ctx: BotContext, id: number, fresh = false): Promise<void> {
  const s = ctx.svc;
  const o = await s.orders.find(id);
  if (!o) return void alert(ctx, 'Buyurtma topilmadi.');
  const now = new Date();
  const [group, client, stats] = await Promise.all([
    s.groups.get(o.groupId),
    s.users.find(Number(o.userId)),
    o.startsAt ? s.prompts.stats(o.id) : Promise.resolve(undefined),
  ]);
  let text = adminOrderText(o, group ?? null, client, now, stats);
  if (o.status === 'QUEUED') {
    const at = await s.orders.queuePosition(o, now);
    text += `\n🕒 Taxminiy ulanish: ${at ? formatMoment(at, now) : 'joy bo‘shaganda'}`;
  }
  const kb = new InlineKeyboard();
  if (o.status === 'PENDING') kb.text('✅ Tasdiqlash', `a:o:${o.id}:ok`).text('❌ Rad etish', `a:o:${o.id}:no`).row();
  if (o.status === 'QUEUED') kb.text('▶️ Hozir ulash', `a:o:${o.id}:start`).text('🗑 Navbatdan olish', `a:o:${o.id}:cq`).row();
  if (o.status === 'ACTIVE') {
    if (o.endsAt) kb.text('➕ Vaqt qo‘shish', `a:o:${o.id}:add`);
    kb.text('⏹ Uzish', `a:o:${o.id}:stop`).row();
  }
  if (o.receiptFileId) kb.text('🧾 Chek', `a:o:${o.id}:r`);
  if (!o.manual) kb.text('↩️ Mijozga yozish', `a:rp:${o.userId}`);
  kb.row().text('🔄', `a:o:${o.id}`).text(...backTo(o));
  backHome(kb);
  await show(ctx, text, kb, { fresh: fresh || onNotice(ctx) });
}

async function listScreen(ctx: BotContext, title: string, orders: Order[], line: (o: Order) => string, empty: string, refresh: string): Promise<void> {
  const kb = new InlineKeyboard();
  for (const o of orders) kb.text(line(o).slice(0, 64), `a:o:${o.id}`).row();
  kb.text('🔄 Yangilash', refresh);
  backHome(kb);
  await show(ctx, orders.length ? `${title}\n\nBatafsil ko‘rish uchun tanlang 👇` : `${title}\n\n${empty}`, kb);
}

export function registerOrders(c: Composer<BotContext>): void {
  c.callbackQuery('a:p', async (ctx) => {
    const list = await ctx.svc.orders.list({ status: 'PENDING' }, 30);
    list.reverse(); // oldest first — the one waiting longest on top
    await listScreen(ctx, `📥 <b>Yangi buyurtmalar</b> (${list.length})`, list, (o) => `🕓 ${orderLine(o)}`, 'Hozircha tekshirilmagan buyurtma yo‘q. ✅', 'a:p');
  });

  c.callbackQuery('a:act', async (ctx) => {
    const now = Date.now();
    const list = await ctx.svc.orders.list({ status: 'ACTIVE' }, 50);
    await listScreen(
      ctx,
      `🟢 <b>Ulangan kanallar</b> (${list.length})`,
      list,
      (o) => `🟢 #${o.id} ${channelShort(o, 22)} · ${o.endsAt ? `⏹ ${formatLeft(o.endsAt.getTime() - now)}` : '♾'}`,
      'Hozir hech qaysi kanal ulanmagan.',
      'a:act',
    );
  });

  c.callbackQuery('a:q', async (ctx) => {
    const list = await ctx.svc.orders.queue();
    const now = new Date();
    const at = new Map<number, string>();
    for (const o of list.slice(0, 30)) {
      const t = await ctx.svc.orders.queuePosition(o, now);
      at.set(o.id, t ? formatMoment(t, now) : '—');
    }
    await listScreen(
      ctx,
      `⏳ <b>Navbat</b> (${list.length})\n\nJoy bo‘shashi bilan navbatdagilar avtomatik ulanadi.`,
      list.slice(0, 30),
      (o) => `⏳ #${o.id} ${channelShort(o, 20)} · ${fmtHours(o.hours)} · ~${at.get(o.id)}`,
      'Navbat bo‘sh.',
      'a:q',
    );
  });

  c.callbackQuery(/^a:h:(\d+)$/, async (ctx) => {
    const page = Number(ctx.match[1]);
    const where = { status: { in: HISTORY } };
    const [total, list] = await Promise.all([ctx.svc.orders.count(where), ctx.svc.orders.list(where, PAGE, page * PAGE)]);
    const kb = new InlineKeyboard();
    for (const o of list) kb.text(`${STATUS_ICON[o.status]} ${orderLine(o)}`.slice(0, 64), `a:o:${o.id}`).row();
    if (page > 0) kb.text('◀️', `a:h:${page - 1}`);
    if ((page + 1) * PAGE < total) kb.text('▶️', `a:h:${page + 1}`);
    kb.row();
    backHome(kb);
    const pages = Math.max(1, Math.ceil(total / PAGE));
    await show(
      ctx,
      `📜 <b>Tarix</b> — ${num(total)} ta (${page + 1}/${pages})\n\n🏁 yakunlangan · ⏹ to‘xtatilgan · ❌ rad etilgan · 🚫 bekor · 🔁 uzaytirish`,
      kb,
    );
  });

  c.callbackQuery(/^a:o:(\d+)$/, (ctx) => showOrder(ctx, Number(ctx.match[1])));

  c.callbackQuery(/^a:o:(\d+):r$/, async (ctx) => {
    const o = await ctx.svc.orders.find(Number(ctx.match[1]));
    if (!o?.receiptFileId) return void alert(ctx, 'Chek yo‘q.');
    const opts = { caption: `🧾 #${o.id} cheki`, reply_markup: new InlineKeyboard().text('📋 Buyurtma', `a:o:${o.id}`) };
    if (o.receiptKind === 'document') await ctx.replyWithDocument(o.receiptFileId, opts);
    else await ctx.replyWithPhoto(o.receiptFileId, opts);
  });

  // ✅ Approve.
  c.callbackQuery(/^a:o:(\d+):ok$/, async (ctx) => {
    const id = Number(ctx.match[1]);
    const r = await ctx.svc.orders.approve(id, ctx.from.id);
    if (!r.ok) {
      const st = r.order ? STATUS_LABEL[r.order.status] : '';
      return void alert(ctx, r.order ? `Bu buyurtma allaqachon ko‘rib chiqilgan: ${st}` : 'Buyurtma topilmadi.');
    }
    const p = r.placed;
    const msg =
      p.outcome === 'active' ? '✅ Tasdiqlandi — kanal guruhga ulandi' : p.outcome === 'merged' ? `✅ Tasdiqlandi — #${p.target?.id} uzaytirildi` : '✅ Tasdiqlandi — navbatga qo‘yildi';
    await ctx.answerCallbackQuery({ text: msg });
    if (!onNotice(ctx)) await showOrder(ctx, id);
  });

  // ❌ Reject: reasons first.
  c.callbackQuery(/^a:o:(\d+):no$/, async (ctx) => {
    const id = Number(ctx.match[1]);
    const o = await ctx.svc.orders.find(id);
    if (o?.status !== 'PENDING') return void alert(ctx, 'Bu buyurtma allaqachon ko‘rib chiqilgan.');
    const kb = new InlineKeyboard();
    for (const [k, label] of Object.entries(REJECT_REASONS)) kb.text(`❌ ${label}`, `a:o:${id}:no:${k}`).row();
    kb.text('✍️ Boshqa sabab', `a:o:${id}:no:x`).row().text('⬅️ Orqaga', `a:o:${id}:kb`);
    await ctx.editMessageReplyMarkup({ reply_markup: kb }).catch(() => undefined);
  });

  c.callbackQuery(/^a:o:(\d+):kb$/, async (ctx) => {
    const id = Number(ctx.match[1]);
    const kb = new InlineKeyboard().text('✅ Tasdiqlash', `a:o:${id}:ok`).text('❌ Rad etish', `a:o:${id}:no`);
    if (onNotice(ctx)) await ctx.editMessageReplyMarkup({ reply_markup: kb }).catch(() => undefined);
    else await showOrder(ctx, id);
  });

  c.callbackQuery(/^a:o:(\d+):no:(\w+)$/, async (ctx) => {
    const id = Number(ctx.match[1]);
    const key = ctx.match[2];
    if (key === 'x') {
      await ctx.svc.state.set(ctx.from.id, 'a.reject', { orderId: id });
      await say(ctx, `✍️ #${id} — rad etish sababini yozing (mijozga yuboriladi):`, cancelInline());
      return;
    }
    const reason = REJECT_REASONS[key];
    if (!reason) return;
    const o = await ctx.svc.orders.reject(id, ctx.from.id, reason);
    if (!o) return void alert(ctx, 'Bu buyurtma allaqachon ko‘rib chiqilgan.');
    await ctx.answerCallbackQuery({ text: `❌ #${id} rad etildi` });
    if (!onNotice(ctx)) await showOrder(ctx, id);
  });

  // ⏹ Disconnect early.
  c.callbackQuery(/^a:o:(\d+):stop$/, async (ctx) => {
    const id = Number(ctx.match[1]);
    await show(
      ctx,
      `⏹ #${id} — kanal guruhdan hozir uzilsinmi?\n\nMijozga xabar boradi. Pul qaytarish bo‘lsa, buni o‘zingiz hal qilasiz.`,
      new InlineKeyboard().text('✅ Ha, uzish', `a:o:${id}:stop!`).text('⬅️ Yo‘q', `a:o:${id}`),
    );
  });
  c.callbackQuery(/^a:o:(\d+):stop!$/, async (ctx) => {
    const id = Number(ctx.match[1]);
    const o = await ctx.svc.orders.stop(id);
    await ctx.answerCallbackQuery({ text: o ? '⏹ Uzildi' : 'Bu ulanish allaqachon tugagan' });
    await showOrder(ctx, id);
  });

  // ➕ Extra time.
  c.callbackQuery(/^a:o:(\d+):add$/, async (ctx) => {
    const id = Number(ctx.match[1]);
    const kb = new InlineKeyboard();
    for (const h of [1, 3, 6, 12, 24]) kb.text(`+${fmtHours(h)}`, `a:o:${id}:add:${h}`);
    kb.row().text('⬅️ Orqaga', `a:o:${id}`);
    await show(ctx, `➕ #${id} — qancha vaqt qo‘shamiz? (bepul; mijozga xabar boradi)`, kb);
  });
  c.callbackQuery(/^a:o:(\d+):add:(\d+)$/, async (ctx) => {
    const id = Number(ctx.match[1]);
    const h = Number(ctx.match[2]);
    const o = await ctx.svc.orders.addHours(id, h);
    await ctx.answerCallbackQuery({ text: o ? `➕ ${fmtHours(h)} qo‘shildi` : 'Bu ulanish faol emas' });
    await showOrder(ctx, id);
  });

  // ▶️ Start a queued order now.
  c.callbackQuery(/^a:o:(\d+):start$/, async (ctx) => {
    const id = Number(ctx.match[1]);
    await show(
      ctx,
      `▶️ #${id} hozir ulansinmi?\n\nJoylar band bo‘lsa ham ulanadi — guruhda vaqtincha bitta kanal ko‘proq bo‘ladi.`,
      new InlineKeyboard().text('✅ Ha, ulash', `a:o:${id}:start!`).text('⬅️ Yo‘q', `a:o:${id}`),
    );
  });
  c.callbackQuery(/^a:o:(\d+):start!$/, async (ctx) => {
    const id = Number(ctx.match[1]);
    const p = await ctx.svc.orders.startNow(id);
    await ctx.answerCallbackQuery({ text: p ? (p.outcome === 'merged' ? '🔁 Ulangan kanalga qo‘shildi' : '▶️ Ulandi') : 'Bu buyurtma navbatda emas' });
    await showOrder(ctx, id);
  });

  // 🗑 Remove from the queue.
  c.callbackQuery(/^a:o:(\d+):cq$/, async (ctx) => {
    const id = Number(ctx.match[1]);
    await show(
      ctx,
      `🗑 #${id} navbatdan olinsinmi?\n\nBuyurtma bekor qilinadi, mijozga xabar boradi. To‘lovni qaytarishni o‘zingiz hal qilasiz.`,
      new InlineKeyboard().text('✅ Ha', `a:o:${id}:cq!`).text('⬅️ Yo‘q', `a:o:${id}`),
    );
  });
  c.callbackQuery(/^a:o:(\d+):cq!$/, async (ctx) => {
    const id = Number(ctx.match[1]);
    const o = await ctx.svc.orders.cancelQueued(id);
    await ctx.answerCallbackQuery({ text: o ? '🗑 Bekor qilindi' : 'Bu buyurtma navbatda emas' });
    await showOrder(ctx, id);
  });

  // ↩️ Write to a client.
  c.callbackQuery(/^a:rp:(\d+)$/, async (ctx) => {
    const userId = Number(ctx.match[1]);
    const u = await ctx.svc.users.find(userId);
    await ctx.svc.state.set(ctx.from.id, 'a.reply', { userId });
    await say(
      ctx,
      `↩️ <b>${escapeHtml(u ? [u.firstName, u.lastName].filter(Boolean).join(' ') : String(userId))}</b> ga javobingizni yozing (matn, rasm, fayl):`,
      cancelInline(),
    );
  });
}

export const orderSteps: Steps = {
  'a.reject': async (ctx, data) => {
    const text = ctx.message?.text?.trim();
    if (!text) return say(ctx, '✍️ Sababni matn bilan yozing.', cancelInline());
    const id = Number(data.orderId);
    await ctx.svc.state.clear(ctx.from!.id);
    const o = await ctx.svc.orders.reject(id, ctx.from!.id, text.slice(0, 500));
    if (!o) return say(ctx, 'Bu buyurtma allaqachon ko‘rib chiqilgan.');
    await say(ctx, `❌ #${id} rad etildi, mijozga sabab yuborildi.`);
    await showOrder(ctx, id, true);
  },

  'a.reply': async (ctx, data) => {
    const s = ctx.svc;
    const userId = Number(data.userId);
    const msg = ctx.message!;
    await s.state.clear(ctx.from!.id);
    try {
      await s.api.sendMessage(userId, '📩 <b>Admin javobi:</b>', HTML);
      if (msg.text) await s.api.sendMessage(userId, entitiesToHtml(msg.text, msg.entities), HTML);
      else await s.api.copyMessage(userId, msg.chat.id, msg.message_id);
      await say(ctx, '✅ Javob yuborildi.');
    } catch {
      await say(ctx, '⚠️ Yetkazib bo‘lmadi — mijoz botni bloklagan bo‘lishi mumkin.');
    }
  },
};

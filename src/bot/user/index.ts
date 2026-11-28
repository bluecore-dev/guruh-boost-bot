import type { Group, Order } from '@prisma/client';
import { Composer, InlineKeyboard } from 'grammy';
import { fmtCard, fmtHours, money } from '../../lib/format';
import { escapeHtml } from '../../lib/html';
import { formatMoment } from '../../lib/time';
import type { Services } from '../../services';
import type { ChannelInfo, ResolveResult } from '../../services/channels';
import { STATUS_ICON, channelShort, clientHtml, clientOrderText } from '../../services/order-text';
import type { Receipt } from '../../services/orders';
import { fill } from '../../services/texts';
import type { BotContext } from '../context';
import { BTN, REQUEST, cancelInline, pickChannelKeyboard } from '../keyboards';
import { HTML, alert, menuFor, say, show, withMenu, type Steps } from '../ui';
import { sendGroupList, sendShowcase, showcaseKeyboard, showcaseText, slotLine, tariffLabel } from './showcase';

export interface Draft {
  groupId: number;
  tariffId?: number;
  hours?: number;
  price?: number;
  channel?: ChannelInfo;
  /** «🔁 Uzaytirish / Yana ulash» of this order — the channel is already known. */
  extendOf?: number;
}

/** Handled centrally (bot/index.ts): clears the wizard and brings the menu back. */
const U_CANCEL = 'x:cancel';

// ───────────────────────── showcase ─────────────────────────

async function openShowcase(ctx: BotContext, groupId?: number): Promise<void> {
  const svc = ctx.svc;
  const groups = await svc.groups.listed();
  if (!groups.length) {
    const hint = ctx.role ? '\n\n🛠 Botni guruhingizga admin qiling va /admin → 👥 Guruhlar bo‘limida tekshiring.' : '';
    await say(ctx, `⏳ Hozircha reklama uchun guruh ulanmagan. Birozdan so‘ng qayta urinib ko‘ring.${hint}`);
    return;
  }
  const g = groupId ? groups.find((x) => x.id === groupId) : groups.length === 1 ? groups[0] : undefined;
  if (!g) return sendGroupList(ctx, groups);
  await sendShowcase(ctx, g, groups.length > 1);
}

async function start(ctx: BotContext): Promise<void> {
  const svc = ctx.svc;
  await svc.state.clear(ctx.from!.id);
  const payload = typeof ctx.match === 'string' ? ctx.match.trim() : '';
  const welcome = fill(await svc.settings.text('welcome_text'), { name: escapeHtml(ctx.from!.first_name) });
  await withMenu(ctx, welcome);
  const m = /^g(\d+)$/.exec(payload);
  if (payload === 'buy') return startOrder(ctx);
  await openShowcase(ctx, m ? Number(m[1]) : undefined);
}

// ───────────────────────── ordering ─────────────────────────

/** «➕ Kanal ulash»: pick the group (if several), then the tariff. */
async function startOrder(ctx: BotContext, groupId?: number, draft?: Draft): Promise<void> {
  const svc = ctx.svc;
  const groups = await svc.groups.listed();
  if (!groups.length) return openShowcase(ctx);
  const g = groupId ? groups.find((x) => x.id === groupId) : groups.length === 1 ? groups[0] : undefined;
  if (!g) {
    if (groupId) return void alert(ctx, 'Bu guruh hozir buyurtma qabul qilmayapti.');
    const kb = new InlineKeyboard();
    for (const x of groups) kb.text(x.title.slice(0, 60), `u:buy:${x.id}`).row();
    return void (await show(ctx, '➕ <b>Kanalingizni qaysi guruhga ulaymiz?</b>', kb, { caption: true }));
  }
  if (!(await svc.settings.cards()).length) {
    await svc.notifier.owners('⚠️ Mijoz buyurtma bermoqchi, lekin <b>to‘lov kartasi kiritilmagan</b>.\n\n/admin → 💳 Kartalar', {
      topic: 'no-cards',
      everyMs: 30 * 60_000,
    });
    return void (await say(ctx, '⚠️ Hozircha to‘lov qabul qilinmayapti. Iltimos, birozdan so‘ng urinib ko‘ring yoki «📞 Bog‘lanish» orqali adminga yozing.'));
  }
  await svc.state.set(ctx.from!.id, 'o.tariff', { groupId: g.id, channel: draft?.channel, extendOf: draft?.extendOf } satisfies Draft);
  await showTariffs(ctx, g, draft);
}

async function showTariffs(ctx: BotContext, g: Group, draft?: Draft): Promise<void> {
  const svc = ctx.svc;
  const now = new Date();
  const [tariffs, at, rules] = await Promise.all([svc.groups.tariffs(g.id), svc.orders.estimate(g, now), svc.settings.text('rules_text')]);
  const head = draft?.channel
    ? `🔁 <b>${escapeHtml(draft.channel.title)}</b> — «${escapeHtml(g.title)}» guruhiga qayta ulash`
    : `➕ <b>«${escapeHtml(g.title)}» guruhiga kanal ulash</b>`;
  const kb = new InlineKeyboard();
  if (at) for (const t of tariffs) kb.text(tariffLabel(t), `u:t:${t.id}`).row();
  kb.text('⬅️ Orqaga', `u:back:${g.id}`);
  const text =
    `${head}\n\n` +
    (tariffs.length ? (at ? '⏱ Muddatni tanlang:' : '') : '⚠️ Narxlar hali kiritilmagan.') +
    `\n\n🪑 ${slotLine(at, now)}\n\n${rules}`;
  await show(ctx, text, kb, { caption: true });
}

async function chooseTariff(ctx: BotContext, tariffId: number): Promise<void> {
  const svc = ctx.svc;
  const t = await svc.groups.tariff(tariffId);
  const g = t ? (await svc.groups.listed()).find((x) => x.id === t.groupId) : undefined;
  if (!t || !g) return void alert(ctx, 'Bu tarif endi mavjud emas — qaytadan tanlang.');
  const st = await svc.state.get<Draft>(ctx.from!.id);
  const prev = st?.step.startsWith('o.') && st.data.groupId === g.id ? st.data : undefined;
  const draft: Draft = { groupId: g.id, tariffId: t.id, hours: t.hours, price: t.price, channel: prev?.channel, extendOf: prev?.extendOf };
  if (draft.channel) return checkChannel(ctx.svc, ctx.from!.id, draft);
  await svc.state.set(ctx.from!.id, 'o.channel', draft);
  await say(
    ctx,
    `✅ Tanlandi: <b>${fmtHours(t.hours)} — ${money(t.price)}</b>\n\n` +
      '📣 <b>Endi kanalingizni ulang</b>\n\n' +
      '👇 <b>«📢 Kanalni tanlash»</b> tugmasini bosing va kanalingizni tanlang — Telegram botni kanalga admin qilib qo‘shadi.\n\n' +
      `Yoki botni (@${svc.me.username}) kanalingizga o‘zingiz admin qiling va kanal havolasini (@username yoki t.me/…) yuboring, ` +
      'yoki kanaldan bitta postni shu yerga forward qiling.\n\n' +
      'ℹ️ Bot faqat obunachilarni tekshirish uchun admin bo‘ladi — kanalingizga hech narsa yozmaydi.',
    pickChannelKeyboard(),
  );
}

/** The channel is known: is the bot an admin there? Then the payment details. Works outside a chat update too. */
export async function checkChannel(svc: Services, userId: number, draft: Draft): Promise<void> {
  const ch = draft.channel!;
  const rights = await svc.channels.botRights(ch.id);
  if (rights === 'admin') return sendPayment(svc, userId, draft);
  await svc.state.set(userId, 'o.verify', draft);
  const text =
    rights === 'unreachable'
      ? '⚠️ Telegram hozir javob bermadi. Birozdan so‘ng «🔄 Tekshirish» tugmasini bosing.'
      : `🤖 Bot <b>${escapeHtml(ch.title)}</b> kanalida hali admin emas.\n\n` +
        `Kanal → Sozlamalar → Administratorlar → «Admin qo‘shish» → <b>@${svc.me.username}</b> ni tanlang va saqlang.\n` +
        'Keyin «🔄 Tekshirish» tugmasini bosing (yoki pastdagi «📢 Kanalni tanlash» tugmasidan foydalaning — u botni o‘zi qo‘shadi).';
  await svc.api.sendMessage(userId, text, {
    ...HTML,
    reply_markup: new InlineKeyboard().text('🔄 Tekshirish', 'u:vchk').row().text(BTN.cancel, U_CANCEL),
  });
}

/** Order summary, the card(s) and «send the receipt». */
export async function sendPayment(svc: Services, userId: number, draft: Draft): Promise<void> {
  const g = await svc.groups.get(draft.groupId);
  const cards = await svc.settings.cards();
  if (!g || !cards.length || draft.price == null || draft.hours == null) {
    await svc.state.clear(userId);
    await svc.api.sendMessage(userId, '⚠️ Buyurtmani davom ettirib bo‘lmadi. «➕ Kanal ulash» tugmasini qaytadan bosing.', {
      reply_markup: await menuFor(svc, userId),
    });
    return;
  }
  await svc.state.set(userId, 'o.receipt', draft);
  const now = new Date();
  const ch = draft.channel!;
  const active = (await svc.orders.activeFor(g.id)).find((o) => Number(o.channelId) === ch.id);
  const at = active ? null : await svc.orders.estimate(g, now);
  const when = active
    ? `🔁 Kanal hozir ulangan — to‘lov tasdiqlansa ulanish <b>${fmtHours(draft.hours)}</b> ga uzayadi.`
    : at && at.getTime() <= now.getTime()
      ? '▶️ To‘lov tasdiqlanishi bilan kanal darhol ulanadi.'
      : `⏳ Hozir joylar band — navbat bilan${at ? ` taxminan <b>${formatMoment(at, now)}</b> da` : ''} ulanadi.`;
  const amount = money(draft.price);
  const cardLines = cards.map((c) => `💳 <code>${fmtCard(c.number)}</code>${c.holder ? `\n👤 ${escapeHtml(c.holder)}` : ''}`).join('\n\n');
  await svc.api.sendMessage(userId, `✅ Kanal tasdiqlandi: <b>${escapeHtml(ch.title)}</b>`, { ...HTML, reply_markup: await menuFor(svc, userId) });
  await svc.api.sendMessage(
    userId,
    '🧾 <b>Buyurtma</b>\n\n' +
      `👥 Guruh: <b>${escapeHtml(g.title)}</b>\n` +
      `📣 Kanal: <b>${escapeHtml(ch.title)}</b>${ch.username ? ` (@${escapeHtml(ch.username)})` : ''}\n` +
      `⏱ Muddat: <b>${fmtHours(draft.hours)}</b>\n` +
      `💰 To‘lov: <b>${amount}</b>\n${when}\n\n` +
      `<b>To‘lov uchun karta${cards.length > 1 ? 'lar' : ''}:</b>\n${cardLines}\n\n` +
      fill(await svc.settings.text('payment_text'), { amount }),
    { ...HTML, reply_markup: cancelInline(U_CANCEL) },
  );
}

/** The client's answer while we wait for the channel. */
async function onChannelInput(ctx: BotContext, data: Record<string, unknown>): Promise<void> {
  const svc = ctx.svc;
  const draft = data as unknown as Draft;
  const r: ResolveResult | null = await svc.channels.fromMessage(ctx.message!, REQUEST.channel);
  if (!r) {
    await say(ctx, '❗ Tushunmadim. Pastdagi «📢 Kanalni tanlash» tugmasini bosing yoki kanal havolasini (@username) yuboring.', pickChannelKeyboard());
    return;
  }
  if (!r.ok) {
    const why: Record<typeof r.reason, string> = {
      not_found: '❗ Bunday kanal topilmadi. Havolani tekshirib qayta yuboring.',
      private_link: '🔒 Yopiq kanal havolasini bot ocha olmaydi. «📢 Kanalni tanlash» tugmasidan foydalaning yoki kanaldan bitta postni forward qiling.',
      not_channel: '❗ Bu kanal emas. Kanalingiz havolasini yuboring.',
      unknown: '⚠️ Telegram hozir javob bermadi — birozdan so‘ng qayta yuboring.',
    };
    await say(ctx, why[r.reason], pickChannelKeyboard());
    return;
  }
  const g = await svc.groups.get(draft.groupId);
  if (g && Number(g.chatId) === r.channel.id) {
    await say(ctx, '❗ Guruhning o‘zini ulab bo‘lmaydi — o‘z kanalingizni tanlang.', pickChannelKeyboard());
    return;
  }
  await checkChannel(svc, ctx.from!.id, { ...draft, channel: r.channel });
}

/** The receipt (photo or a file). */
async function onReceipt(ctx: BotContext, data: Record<string, unknown>): Promise<void> {
  const svc = ctx.svc;
  const draft = data as unknown as Draft;
  const msg = ctx.message!;
  // The channel button's second update (the channel was already taken from the «bot promoted» one).
  if (msg.chat_shared) return;
  let receipt: Receipt | null = null;
  if (msg.photo?.length) receipt = { fileId: msg.photo[msg.photo.length - 1].file_id, kind: 'photo' };
  else if (msg.document && /^(image\/|application\/pdf)/.test(msg.document.mime_type ?? '')) receipt = { fileId: msg.document.file_id, kind: 'document' };
  if (!receipt) {
    await say(ctx, '🧾 To‘lov chekining <b>rasmini</b> (skrinshot) yoki PDF faylini yuboring.', cancelInline(U_CANCEL));
    return;
  }
  if (!draft.channel || draft.hours == null || draft.price == null) {
    await svc.state.clear(ctx.from!.id);
    return withMenu(ctx, '⚠️ Buyurtma ma’lumotlari topilmadi. «➕ Kanal ulash» tugmasini qaytadan bosing.');
  }
  await svc.state.clear(ctx.from!.id);
  const order = await svc.orders.createPaid(ctx.from!.id, { groupId: draft.groupId, hours: draft.hours, price: draft.price, channel: draft.channel }, receipt);
  await withMenu(ctx, fill(await svc.settings.text('receipt_ok_text'), { order: order.id }));
}

// ───────────────────────── my orders ─────────────────────────

function orderRow(o: Order): string {
  return `${STATUS_ICON[o.status]} #${o.id} · ${channelShort(o, 24)} · ${fmtHours(o.hours)}`;
}

async function myOrders(ctx: BotContext): Promise<void> {
  const list = await ctx.svc.orders.list({ userId: BigInt(ctx.from!.id) }, 10);
  if (!list.length) {
    return show(ctx, '📦 Sizda hali buyurtma yo‘q.\n\n«➕ Kanal ulash» tugmasini bosing — kanalingiz guruhga majburiy obuna qilib ulanadi.');
  }
  const kb = new InlineKeyboard();
  for (const o of list) kb.text(orderRow(o).slice(0, 60), `u:o:${o.id}`).row();
  await show(
    ctx,
    '📦 <b>Buyurtmalaringiz</b> (oxirgi 10 ta)\n\n🕓 tekshiruvda · ⏳ navbatda · 🟢 ulangan · 🏁 yakunlangan · ❌ rad etilgan\n\nBatafsil ko‘rish uchun bosing 👇',
    kb,
  );
}

async function orderCard(ctx: BotContext, id: number): Promise<void> {
  const svc = ctx.svc;
  const o = await svc.orders.find(id);
  if (!o || Number(o.userId) !== ctx.from!.id) return void alert(ctx, 'Buyurtma topilmadi.');
  const now = new Date();
  const [group, stats, at] = await Promise.all([
    svc.groups.get(o.groupId),
    o.startsAt ? svc.prompts.stats(o.id) : Promise.resolve(undefined),
    o.status === 'QUEUED' ? svc.orders.queuePosition(o, now) : Promise.resolve(null),
  ]);
  const kb = new InlineKeyboard();
  if (o.status === 'ACTIVE') kb.text('🔁 Uzaytirish', `u:ext:${o.id}`).row();
  if (o.status === 'DONE' || o.status === 'STOPPED') kb.text('🔁 Yana ulash', `u:ext:${o.id}`).row();
  kb.text('🔄 Yangilash', `u:o:${o.id}`).text('⬅️ Buyurtmalarim', 'u:my');
  await show(ctx, clientOrderText(o, group ?? null, now, stats, at), kb);
}

/** «🔁 Uzaytirish / Yana ulash»: same channel, same group — only the tariff and the payment. */
async function extend(ctx: BotContext, id: number): Promise<void> {
  const o = await ctx.svc.orders.find(id);
  if (!o || (Number(o.userId) !== ctx.from!.id && !ctx.role)) return void alert(ctx, 'Buyurtma topilmadi.');
  const channel: ChannelInfo = { id: Number(o.channelId), title: o.channelTitle, username: o.channelUsername, kind: 'channel' };
  await startOrder(ctx, o.groupId, { groupId: o.groupId, channel, extendOf: o.id });
}

// ───────────────────────── support ─────────────────────────

async function contact(ctx: BotContext): Promise<void> {
  await ctx.svc.state.set(ctx.from!.id, 'support');
  await say(ctx, await ctx.svc.settings.text('contact_text'), cancelInline(U_CANCEL));
}

async function onSupportMessage(ctx: BotContext): Promise<void> {
  const svc = ctx.svc;
  const msg = ctx.message!;
  await svc.state.clear(ctx.from!.id);
  const u = await svc.users.find(ctx.from!.id);
  const head = `💬 <b>Murojaat</b> — ${clientHtml(u, BigInt(ctx.from!.id))}`;
  const kb = new InlineKeyboard().text('↩️ Javob berish', `a:rp:${ctx.from!.id}`);
  let delivered = 0;
  for (const id of await svc.admins.ids()) {
    try {
      await svc.api.sendMessage(id, head, HTML);
      await svc.api.copyMessage(id, msg.chat.id, msg.message_id, { reply_markup: kb });
      delivered++;
    } catch {
      /* this admin never started the bot */
    }
  }
  await withMenu(ctx, delivered ? '✅ Xabaringiz adminga yuborildi. Javob shu yerga keladi.' : '⚠️ Xabarni yetkazib bo‘lmadi — birozdan so‘ng qayta urinib ko‘ring.');
}

// ───────────────────────── wiring ─────────────────────────

export function userComposer(): Composer<BotContext> {
  const c = new Composer<BotContext>();

  c.command('start', start);
  c.command('orders', myOrders);
  c.hears([BTN.about, BTN.groups], (ctx) => openShowcase(ctx));
  c.hears(BTN.order, (ctx) => startOrder(ctx));
  c.hears(BTN.myOrders, myOrders);
  c.hears(BTN.contact, contact);

  c.callbackQuery('u:gl', async (ctx) => {
    await ctx.answerCallbackQuery();
    await sendGroupList(ctx, await ctx.svc.groups.listed());
  });
  c.callbackQuery(/^u:g:(\d+)$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    await openShowcase(ctx, Number(ctx.match[1]));
  });
  c.callbackQuery(/^u:buy(?::(\d+))?$/, async (ctx) => {
    await startOrder(ctx, ctx.match[1] ? Number(ctx.match[1]) : undefined);
  });
  c.callbackQuery(/^u:t:(\d+)$/, async (ctx) => {
    await chooseTariff(ctx, Number(ctx.match[1]));
  });
  c.callbackQuery('u:vchk', async (ctx) => {
    const st = await ctx.svc.state.get<Draft>(ctx.from.id);
    if (st?.step !== 'o.verify' || !st.data.channel) return void alert(ctx, 'Bu so‘rov eskirgan — «➕ Kanal ulash» ni qaytadan bosing.');
    const rights = await ctx.svc.channels.botRights(st.data.channel.id);
    if (rights !== 'admin') return void alert(ctx, '❗ Bot hali kanalda admin emas. Admin qilib, qayta tekshiring.');
    await ctx.answerCallbackQuery({ text: '✅ Bot admin' });
    await ctx.editMessageReplyMarkup({ reply_markup: undefined }).catch(() => undefined);
    await sendPayment(ctx.svc, ctx.from.id, st.data);
  });
  // «⬅️ Orqaga» from the tariffs: the showcase photo gets its caption back.
  c.callbackQuery(/^u:back:(\d+)$/, async (ctx) => {
    await ctx.svc.state.clear(ctx.from.id);
    await ctx.answerCallbackQuery();
    const groups = await ctx.svc.groups.listed();
    const g = groups.find((x) => x.id === Number(ctx.match[1]));
    const msg = ctx.callbackQuery.message;
    if (g && msg && 'photo' in msg && msg.photo) {
      const text = await showcaseText(ctx.svc, g);
      await show(ctx, text, showcaseKeyboard(ctx.svc, g, groups.length > 1), { caption: true });
      return;
    }
    await openShowcase(ctx, g?.id);
  });
  c.callbackQuery('u:my', async (ctx) => {
    await ctx.answerCallbackQuery();
    await myOrders(ctx);
  });
  c.callbackQuery(/^u:o:(\d+)$/, async (ctx) => {
    await orderCard(ctx, Number(ctx.match[1]));
  });
  c.callbackQuery(/^u:ext:(\d+)$/, async (ctx) => {
    await extend(ctx, Number(ctx.match[1]));
  });

  return c;
}

/** Wizard steps of clients (any person, admins too). */
export const userSteps: Steps = {
  'o.tariff': async (ctx) => {
    await say(ctx, '👆 Yuqoridagi tugmalardan muddatni tanlang.');
  },
  'o.channel': onChannelInput,
  'o.verify': onChannelInput,
  'o.receipt': onReceipt,
  support: onSupportMessage,
};

/** The bot was made an admin of a channel by someone who is waiting for exactly that → carry on. */
export async function onChannelPromoted(svc: Services, userId: number, chat: { id: number; title?: string; username?: string }): Promise<boolean> {
  const st = await svc.state.get<Draft>(userId);
  if (!st || (st.step !== 'o.channel' && st.step !== 'o.verify')) return false;
  if (st.step === 'o.verify' && st.data.channel && st.data.channel.id !== chat.id) return false;
  const channel: ChannelInfo = st.data.channel ?? { id: chat.id, title: chat.title ?? 'Kanal', username: chat.username ?? null, kind: 'channel' };
  await sendPayment(svc, userId, { ...st.data, channel });
  return true;
}


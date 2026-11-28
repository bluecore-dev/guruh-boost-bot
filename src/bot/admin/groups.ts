import type { Group } from '@prisma/client';
import { InlineKeyboard, type Composer } from 'grammy';
import { fmtHours, money, num, parseAmount } from '../../lib/format';
import { entitiesToHtml, escapeHtml, plainLength } from '../../lib/html';
import type { BotContext } from '../context';
import { REQUEST, cancelInline, pickGroupKeyboard } from '../keyboards';
import { sendShowcase } from '../user/showcase';
import { withMenu } from '../ui';
import { alert, backHome, ownersOnly, say, show, type Steps } from './ui';

const ABOUT_LIMIT = 400;
const MAX_SLOTS = 10;

function status(g: Group): string {
  if (g.leftAt) return '🚪 bot chiqarilgan';
  if (!g.approved) return '⏸ tasdiq kutmoqda';
  if (!g.botIsAdmin) return '⚠️ bot admin emas';
  if (!g.botCanDelete) return '⚠️ o‘chirish huquqi yo‘q';
  return '✅ ishlayapti';
}

async function showList(ctx: BotContext): Promise<void> {
  const groups = await ctx.svc.groups.all();
  const kb = new InlineKeyboard();
  for (const g of groups) kb.text(`${g.leftAt ? '🚪' : g.approved ? '👥' : '⏸'} ${g.title}`.slice(0, 60), `a:g:${g.id}`).row();
  kb.text('➕ Guruh qo‘shish', 'a:g:add').row();
  backHome(kb);
  const lines = groups.map((g) => `• <b>${escapeHtml(g.title)}</b> — ${status(g)}`);
  await show(
    ctx,
    '👥 <b>Guruhlar</b>\n\n' +
      (lines.length ? lines.join('\n') : 'Hali guruh yo‘q.') +
      '\n\nBot guruhda <b>admin</b> bo‘lishi va <b>«Xabarlarni o‘chirish»</b> huquqiga ega bo‘lishi shart.',
    kb,
  );
}

export async function showGroup(ctx: BotContext, id: number, fresh = false): Promise<void> {
  const s = ctx.svc;
  const g0 = await s.groups.get(id);
  if (!g0) return showList(ctx);
  const g = await s.groups.refresh(g0);
  const [tariffs, active, queued, act] = await Promise.all([
    s.groups.tariffs(g.id),
    s.orders.count({ groupId: g.id, status: 'ACTIVE' }),
    s.orders.count({ groupId: g.id, status: 'QUEUED' }),
    s.activity.summary(g.id, g.createdAt),
  ]);
  const text =
    `👥 <b>${escapeHtml(g.title)}</b>${g.username ? ` (@${escapeHtml(g.username)})` : ''}\n` +
    `Holat: ${status(g)}\n\n` +
    `👤 A’zolar: <b>${num(g.memberCount)}</b>\n` +
    `💬 Bugun: ${num(act.today.messages)} xabar · ${num(act.today.users)} a’zo` +
    (act.average ? `\n📊 O‘rtacha (${act.average.days} kun): ${num(act.average.messages)} xabar · ${num(act.average.users)} a’zo` : '') +
    `\n\n🪑 Bir vaqtda ulanadigan kanallar: <b>${g.slots}</b> (hozir ${active} ulangan, ${queued} navbatda)\n` +
    `💰 Tariflar: ${tariffs.length ? tariffs.map((t) => `${fmtHours(t.hours)} — ${money(t.price)}`).join(' · ') : '—'}\n` +
    `🏪 Vitrinada: ${g.listed ? '✅ ko‘rinadi' : '❌ yashirin (yangi buyurtma olinmaydi)'}\n` +
    `📢 Ulanganda guruhga e’lon: ${g.announce ? '✅' : '❌'}\n` +
    `🖼 Vitrina rasmi: ${g.bannerFileId ? 'o‘zingiz yuklagan' : 'guruh rasmi'}\n` +
    `📝 Tavsif: ${g.about ? escapeHtml(g.about.replace(/<[^>]+>/g, '').slice(0, 60)) + (g.about.length > 60 ? '…' : '') : '—'}`;
  const kb = new InlineKeyboard();
  if (!g.approved && !g.leftAt) kb.text('✅ Ulash (tasdiqlash)', `a:g:${g.id}:ok`).row();
  kb.text('💰 Tariflar', `a:g:${g.id}:t`).text('👀 Vitrina', `a:g:${g.id}:pv`).row();
  kb.text('➖', `a:g:${g.id}:s-`).text(`🪑 Joylar: ${g.slots}`, 'a:noop').text('➕', `a:g:${g.id}:s+`).row();
  kb.text(`🏪 Vitrina ${g.listed ? '✅' : '❌'}`, `a:g:${g.id}:l`).text(`📢 E’lon ${g.announce ? '✅' : '❌'}`, `a:g:${g.id}:an`).row();
  kb.text('📝 Tavsif', `a:g:${g.id}:about`).text('🖼 Rasm', `a:g:${g.id}:pic`).row();
  kb.text('🔄 Yangilash', `a:g:${g.id}:ref`).text('🗑 O‘chirish', `a:g:${g.id}:del`).row();
  kb.text('⬅️ Guruhlar', 'a:g');
  backHome(kb);
  await show(ctx, text, kb, { fresh });
}

async function showTariffs(ctx: BotContext, groupId: number): Promise<void> {
  const g = await ctx.svc.groups.get(groupId);
  if (!g) return showList(ctx);
  const tariffs = await ctx.svc.groups.tariffs(groupId);
  const kb = new InlineKeyboard();
  for (const t of tariffs) kb.text(`⏱ ${fmtHours(t.hours)} — ${money(t.price)}`, `a:tf:${t.id}`).row();
  kb.text('➕ Tarif qo‘shish', `a:g:${groupId}:t:add`).row().text('⬅️ Guruh', `a:g:${groupId}`);
  await show(ctx, `💰 <b>Tariflar</b> — ${escapeHtml(g.title)}\n\nTarifni o‘zgartirish yoki o‘chirish uchun bosing.`, kb);
}

export function registerGroups(c: Composer<BotContext>): void {
  c.callbackQuery('a:g', (ctx) => showList(ctx));

  c.callbackQuery('a:g:add', async (ctx) => {
    await ctx.svc.state.set(ctx.from.id, 'a.gadd');
    await say(
      ctx,
      '➕ <b>Guruh qo‘shish</b>\n\n👇 «👥 Guruhni tanlash» tugmasini bosing va guruhingizni tanlang — Telegram botni u yerga ' +
        '«Xabarlarni o‘chirish» huquqi bilan admin qilib qo‘shadi.\n\n' +
        `Yoki botni (@${ctx.svc.me.username}) guruhga o‘zingiz qo‘shib, admin qiling — guruh shu yerda avtomatik paydo bo‘ladi.`,
      pickGroupKeyboard(),
    );
  });

  c.callbackQuery(/^a:g:(\d+)$/, (ctx) => showGroup(ctx, Number(ctx.match[1])));

  c.callbackQuery(/^a:g:(\d+):ok$/, async (ctx) => {
    if (!(await ownersOnly(ctx))) return;
    const g = await ctx.svc.groups.get(Number(ctx.match[1]));
    if (!g) return;
    await ctx.svc.groups.update(g.id, { approved: true });
    await ctx.answerCallbackQuery({ text: '✅ Guruh ulandi' });
    await showGroup(ctx, g.id, !ctx.callbackQuery.message || !('text' in ctx.callbackQuery.message));
  });

  c.callbackQuery(/^a:g:(\d+):leave!$/, async (ctx) => {
    if (!(await ownersOnly(ctx))) return;
    const g = await ctx.svc.groups.get(Number(ctx.match[1]));
    if (!g) return;
    await ctx.api.leaveChat(Number(g.chatId)).catch(() => undefined);
    await ctx.answerCallbackQuery({ text: '🚪 Bot guruhdan chiqdi' });
    await ctx.editMessageReplyMarkup({ reply_markup: undefined }).catch(() => undefined);
  });

  c.callbackQuery(/^a:g:(\d+):s([+-])$/, async (ctx) => {
    if (!(await ownersOnly(ctx))) return;
    const g = await ctx.svc.groups.get(Number(ctx.match[1]));
    if (!g) return;
    const slots = Math.min(MAX_SLOTS, Math.max(1, g.slots + (ctx.match[2] === '+' ? 1 : -1)));
    if (slots !== g.slots) {
      await ctx.svc.groups.update(g.id, { slots });
      if (slots > g.slots) await ctx.svc.orders.fillGroup(g.id); // a new slot → the queue moves at once
    }
    await showGroup(ctx, g.id);
  });

  c.callbackQuery(/^a:g:(\d+):(l|an)$/, async (ctx) => {
    if (!(await ownersOnly(ctx))) return;
    const g = await ctx.svc.groups.get(Number(ctx.match[1]));
    if (!g) return;
    await ctx.svc.groups.update(g.id, ctx.match[2] === 'l' ? { listed: !g.listed } : { announce: !g.announce });
    await showGroup(ctx, g.id);
  });

  c.callbackQuery(/^a:g:(\d+):ref$/, async (ctx) => {
    const g = await ctx.svc.groups.get(Number(ctx.match[1]));
    if (!g) return;
    await ctx.svc.groups.refresh(g, true);
    await ctx.answerCallbackQuery({ text: '🔄 Yangilandi' });
    await showGroup(ctx, g.id);
  });

  c.callbackQuery(/^a:g:(\d+):pv$/, async (ctx) => {
    const g = await ctx.svc.groups.get(Number(ctx.match[1]));
    if (!g) return;
    await ctx.answerCallbackQuery({ text: 'Mijozlar shunday ko‘radi 👇' });
    await sendShowcase(ctx, g, (await ctx.svc.groups.listed()).length > 1);
  });

  c.callbackQuery(/^a:g:(\d+):about$/, async (ctx) => {
    if (!(await ownersOnly(ctx))) return;
    const id = Number(ctx.match[1]);
    const g = await ctx.svc.groups.get(id);
    await ctx.svc.state.set(ctx.from.id, 'a.about', { groupId: id });
    const kb = new InlineKeyboard();
    if (g?.about) kb.text('🗑 Tavsifni olib tashlash', `a:g:${id}:about:del`).row();
    kb.text('❌ Bekor qilish', 'x:cancel');
    await say(
      ctx,
      `📝 Vitrinada guruh haqida qisqa tavsif yuboring (${ABOUT_LIMIT} belgigacha).\n\nMasalan: <i>«Toshkentdagi eng faol savdo guruhi. Asosan 18–35 yoshli xaridorlar.»</i>`,
      kb,
    );
  });
  c.callbackQuery(/^a:g:(\d+):about:del$/, async (ctx) => {
    if (!(await ownersOnly(ctx))) return;
    const id = Number(ctx.match[1]);
    await ctx.svc.state.clear(ctx.from.id);
    await ctx.svc.groups.update(id, { about: '' });
    await ctx.answerCallbackQuery({ text: '🗑 Olib tashlandi' });
    await showGroup(ctx, id, true);
  });

  c.callbackQuery(/^a:g:(\d+):pic$/, async (ctx) => {
    if (!(await ownersOnly(ctx))) return;
    const id = Number(ctx.match[1]);
    const g = await ctx.svc.groups.get(id);
    await ctx.svc.state.set(ctx.from.id, 'a.banner', { groupId: id });
    const kb = new InlineKeyboard();
    if (g?.bannerFileId) kb.text('♻️ Guruh rasmiga qaytarish', `a:g:${id}:pic:del`).row();
    kb.text('❌ Bekor qilish', 'x:cancel');
    await say(ctx, '🖼 Vitrina uchun rasm (banner) yuboring. Yuklamasangiz — guruhning o‘z rasmi ko‘rsatiladi.', kb);
  });
  c.callbackQuery(/^a:g:(\d+):pic:del$/, async (ctx) => {
    if (!(await ownersOnly(ctx))) return;
    const id = Number(ctx.match[1]);
    await ctx.svc.state.clear(ctx.from.id);
    await ctx.svc.groups.update(id, { bannerFileId: null });
    await ctx.answerCallbackQuery({ text: '♻️ Guruh rasmi qaytarildi' });
    await showGroup(ctx, id, true);
  });

  c.callbackQuery(/^a:g:(\d+):del$/, async (ctx) => {
    if (!(await ownersOnly(ctx))) return;
    const id = Number(ctx.match[1]);
    const busy = await ctx.svc.orders.count({ groupId: id, status: { in: ['ACTIVE', 'QUEUED', 'PENDING'] } });
    if (busy) return void alert(ctx, `❗ Bu guruhda ${busy} ta faol/navbatdagi/tekshiruvdagi buyurtma bor. Avval ularni yakunlang.`);
    await show(
      ctx,
      '🗑 Guruh o‘chirilsinmi?\n\nBot guruhdan chiqadi, tariflar va tarix o‘chadi.',
      new InlineKeyboard().text('✅ Ha, o‘chirish', `a:g:${id}:del!`).text('⬅️ Yo‘q', `a:g:${id}`),
    );
  });
  c.callbackQuery(/^a:g:(\d+):del!$/, async (ctx) => {
    if (!(await ownersOnly(ctx))) return;
    const g = await ctx.svc.groups.get(Number(ctx.match[1]));
    if (!g) return showList(ctx);
    await ctx.api.leaveChat(Number(g.chatId)).catch(() => undefined);
    await ctx.svc.groups.remove(g.id);
    await ctx.answerCallbackQuery({ text: '🗑 O‘chirildi' });
    await showList(ctx);
  });

  // ── tariffs
  c.callbackQuery(/^a:g:(\d+):t$/, (ctx) => showTariffs(ctx, Number(ctx.match[1])));

  c.callbackQuery(/^a:g:(\d+):t:add$/, async (ctx) => {
    if (!(await ownersOnly(ctx))) return;
    await ctx.svc.state.set(ctx.from.id, 'a.tf.hours', { groupId: Number(ctx.match[1]) });
    await say(ctx, '⏱ Necha soatlik tarif? Raqam yuboring (masalan: <code>6</code>, <code>48</code> — 2 kun).', cancelInline());
  });

  c.callbackQuery(/^a:tf:(\d+)$/, async (ctx) => {
    const t = await ctx.svc.groups.tariff(Number(ctx.match[1]));
    if (!t) return void alert(ctx, 'Tarif topilmadi.');
    await show(
      ctx,
      `⏱ <b>${fmtHours(t.hours)} — ${money(t.price)}</b>`,
      new InlineKeyboard()
        .text('✏️ Narxni o‘zgartirish', `a:tf:${t.id}:p`)
        .row()
        .text('🗑 O‘chirish', `a:tf:${t.id}:d`)
        .row()
        .text('⬅️ Tariflar', `a:g:${t.groupId}:t`),
    );
  });

  c.callbackQuery(/^a:tf:(\d+):p$/, async (ctx) => {
    if (!(await ownersOnly(ctx))) return;
    const t = await ctx.svc.groups.tariff(Number(ctx.match[1]));
    if (!t) return;
    await ctx.svc.state.set(ctx.from.id, 'a.tf.price', { groupId: t.groupId, hours: t.hours });
    await say(ctx, `💰 ${fmtHours(t.hours)} uchun yangi narxni yuboring (so‘mda, masalan <code>30000</code>):`, cancelInline());
  });

  c.callbackQuery(/^a:tf:(\d+):d$/, async (ctx) => {
    if (!(await ownersOnly(ctx))) return;
    const t = await ctx.svc.groups.tariff(Number(ctx.match[1]));
    if (!t) return;
    await ctx.svc.groups.removeTariff(t.id);
    await ctx.answerCallbackQuery({ text: '🗑 Tarif o‘chirildi' });
    await showTariffs(ctx, t.groupId);
  });
}

export const groupSteps: Steps = {
  'a.gadd': async (ctx) => {
    const shared = ctx.message?.chat_shared;
    if (!shared || shared.request_id !== REQUEST.group) {
      return say(ctx, '👇 «👥 Guruhni tanlash» tugmasidan foydalaning.', pickGroupKeyboard());
    }
    await ctx.svc.state.clear(ctx.from!.id);
    // Telegram has already added the bot; my_chat_member registered the group (or will in a moment).
    let g = await ctx.svc.groups.byChat(shared.chat_id);
    if (!g) {
      ctx.svc.groups.invalidate();
      g = await ctx.svc.groups.byChat(shared.chat_id);
    }
    if (!g) {
      return withMenu(ctx, '⏳ Guruh hali ko‘rinmadi. Bot guruhga admin qilib qo‘shilganini tekshiring — so‘ng 👥 Guruhlar bo‘limini oching.');
    }
    if (!g.approved) await ctx.svc.groups.update(g.id, { approved: true });
    await withMenu(ctx, `✅ «${escapeHtml(g.title)}» ulandi.`);
    await showGroup(ctx, g.id, true);
  },

  'a.about': async (ctx, data) => {
    const msg = ctx.message!;
    if (!msg.text) return say(ctx, '📝 Tavsifni matn ko‘rinishida yuboring.', cancelInline());
    const html = entitiesToHtml(msg.text, msg.entities).trim();
    if (plainLength(html) > ABOUT_LIMIT) return say(ctx, `❗ Juda uzun (${plainLength(html)} belgi). Ko‘pi bilan ${ABOUT_LIMIT} belgi.`, cancelInline());
    await ctx.svc.state.clear(ctx.from!.id);
    await ctx.svc.groups.update(Number(data.groupId), { about: html });
    await say(ctx, '✅ Tavsif saqlandi.');
    await showGroup(ctx, Number(data.groupId), true);
  },

  'a.banner': async (ctx, data) => {
    const photo = ctx.message?.photo?.at(-1);
    if (!photo) return say(ctx, '🖼 Rasm yuboring (fayl emas, oddiy rasm).', cancelInline());
    await ctx.svc.state.clear(ctx.from!.id);
    await ctx.svc.groups.update(Number(data.groupId), { bannerFileId: photo.file_id });
    await say(ctx, '✅ Vitrina rasmi saqlandi.');
    await showGroup(ctx, Number(data.groupId), true);
  },

  'a.tf.hours': async (ctx, data) => {
    const h = Number(ctx.message?.text?.trim());
    if (!Number.isInteger(h) || h < 1 || h > 720) return say(ctx, '❗ 1 dan 720 gacha butun son yuboring (soat).', cancelInline());
    await ctx.svc.state.set(ctx.from!.id, 'a.tf.price', { groupId: data.groupId, hours: h });
    await say(ctx, `💰 ${fmtHours(h)} narxi qancha? (so‘mda, masalan <code>25000</code>)`, cancelInline());
  },

  'a.tf.price': async (ctx, data) => {
    const price = parseAmount(ctx.message?.text ?? '');
    if (price == null || price < 1000 || price > 100_000_000) return say(ctx, '❗ Narxni so‘mda yuboring (masalan: 25000).', cancelInline());
    await ctx.svc.state.clear(ctx.from!.id);
    const groupId = Number(data.groupId);
    const t = await ctx.svc.groups.upsertTariff(groupId, Number(data.hours), price);
    await say(ctx, `✅ Saqlandi: ${fmtHours(t.hours)} — ${money(t.price)}`);
    await showTariffs(ctx, groupId);
  },
};

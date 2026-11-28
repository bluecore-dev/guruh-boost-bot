import { InlineKeyboard, type Composer } from 'grammy';
import { fmtHours } from '../../lib/format';
import { escapeHtml } from '../../lib/html';
import type { ChannelInfo } from '../../services/channels';
import type { BotContext } from '../context';
import { REQUEST, cancelInline, pickChannelKeyboard } from '../keyboards';
import { withMenu } from '../ui';
import { showOrder } from './orders';
import { alert, backHome, say, show, type Steps } from './ui';

interface ManualDraft {
  groupId: number;
  channel?: ChannelInfo;
  hours?: number;
}

async function askChannel(ctx: BotContext, groupId: number): Promise<void> {
  const g = await ctx.svc.groups.get(groupId);
  if (!g) return;
  await ctx.svc.state.set(ctx.from!.id, 'a.man', { groupId } satisfies ManualDraft);
  await say(
    ctx,
    `🎁 <b>Qo‘lda ulash</b> — «${escapeHtml(g.title)}»\n\n` +
      'To‘lovsiz ulanadi: o‘z kanalingiz, bonus yoki naqd to‘lagan mijoz uchun.\n\n' +
      '👇 «📢 Kanalni tanlash» tugmasi bilan kanalni tanlang, yoki havolasini (@username) yuboring, yoki kanaldan post forward qiling.',
    pickChannelKeyboard(REQUEST.adminChannel),
  );
}

async function askHours(ctx: BotContext, d: ManualDraft): Promise<void> {
  const tariffs = await ctx.svc.groups.tariffs(d.groupId);
  const hours = [...new Set([...tariffs.map((t) => t.hours), 1, 3, 6, 12, 24])].sort((a, b) => a - b).slice(0, 8);
  const kb = new InlineKeyboard();
  hours.forEach((h, i) => {
    kb.text(fmtHours(h), `a:m:h:${h}`);
    if (i % 4 === 3) kb.row();
  });
  kb.row().text('♾ Muddatsiz', 'a:m:h:0').text('✍️ Boshqa', 'a:m:hx').row().text('❌ Bekor qilish', 'x:cancel');
  await say(ctx, `📣 <b>${escapeHtml(d.channel!.title)}</b>\n\n⏱ Qancha vaqtga ulaymiz?`, kb);
}

async function go(ctx: BotContext, hours: number, force?: boolean): Promise<void> {
  const s = ctx.svc;
  const st = await s.state.get<ManualDraft>(ctx.from!.id);
  if (!st || st.step !== 'a.man.h' || !st.data.channel) return void alert(ctx, 'Bu so‘rov eskirgan — qaytadan boshlang.');
  const g = await s.groups.get(st.data.groupId);
  if (!g) return;
  const sameActive = (await s.orders.activeFor(g.id)).some((o) => Number(o.channelId) === st.data.channel!.id);
  if (force === undefined && !sameActive) {
    const active = await s.orders.count({ groupId: g.id, status: 'ACTIVE' });
    if (active >= g.slots) {
      await show(
        ctx,
        `🪑 «${escapeHtml(g.title)}» da barcha joylar band (${active}/${g.slots}).\n\nNima qilamiz?`,
        new InlineKeyboard()
          .text('⚡ Baribir darhol ulash', `a:m:go:${hours}:1`)
          .row()
          .text('⏳ Navbatga qo‘yish', `a:m:go:${hours}:0`)
          .row()
          .text('❌ Bekor qilish', 'x:cancel'),
      );
      return;
    }
  }
  await s.state.clear(ctx.from!.id);
  const p = await s.orders.createManual(ctx.from!.id, g.id, st.data.channel, hours, !!force);
  const what =
    p.outcome === 'active'
      ? `✅ Ulandi${hours ? ` — ${fmtHours(hours)}` : ' — muddatsiz'}.`
      : p.outcome === 'merged'
        ? `🔁 Bu kanal allaqachon ulangan — #${p.target?.id} ulanishiga ${hours ? fmtHours(hours) : 'muddatsizlik'} qo‘shildi.`
        : '⏳ Navbatga qo‘yildi — joy bo‘shashi bilan ulanadi.';
  await ctx.editMessageReplyMarkup({ reply_markup: undefined }).catch(() => undefined);
  await withMenu(ctx, what);
  await showOrder(ctx, p.target?.id ?? p.order.id, true);
}

export function registerManual(c: Composer<BotContext>): void {
  c.callbackQuery('a:m', async (ctx) => {
    const groups = await ctx.svc.groups.working();
    if (!groups.length) return void alert(ctx, 'Avval guruh qo‘shing (👥 Guruhlar).');
    if (groups.length === 1) return askChannel(ctx, groups[0].id);
    const kb = new InlineKeyboard();
    for (const g of groups) kb.text(g.title.slice(0, 60), `a:m:g:${g.id}`).row();
    backHome(kb);
    await show(ctx, '🎁 <b>Qo‘lda ulash</b>\n\nQaysi guruhga?', kb);
  });
  c.callbackQuery(/^a:m:g:(\d+)$/, (ctx) => askChannel(ctx, Number(ctx.match[1])));
  c.callbackQuery(/^a:m:h:(\d+)$/, (ctx) => go(ctx, Number(ctx.match[1])));
  c.callbackQuery(/^a:m:go:(\d+):([01])$/, (ctx) => go(ctx, Number(ctx.match[1]), ctx.match[2] === '1'));
  c.callbackQuery('a:m:hx', async (ctx) => {
    const st = await ctx.svc.state.get<ManualDraft>(ctx.from.id);
    if (!st?.data.channel) return void alert(ctx, 'Bu so‘rov eskirgan — qaytadan boshlang.');
    await ctx.svc.state.set(ctx.from.id, 'a.man.hx', st.data);
    await say(ctx, '⏱ Necha soat? Raqam yuboring (1–720):', cancelInline());
  });
}

export const manualSteps: Steps = {
  'a.man': async (ctx, data) => {
    const s = ctx.svc;
    const d = data as unknown as ManualDraft;
    const r = await s.channels.fromMessage(ctx.message!, REQUEST.adminChannel);
    if (!r) return say(ctx, '❗ Kanalni tugma bilan tanlang, havolasini yuboring yoki post forward qiling.', pickChannelKeyboard(REQUEST.adminChannel));
    if (!r.ok) {
      const why = r.reason === 'private_link' ? '🔒 Yopiq havolani bot ocha olmaydi — tugmadan foydalaning yoki post forward qiling.' : '❗ Kanal topilmadi.';
      return say(ctx, why, pickChannelKeyboard(REQUEST.adminChannel));
    }
    const g = await s.groups.get(d.groupId);
    if (g && Number(g.chatId) === r.channel.id) return say(ctx, '❗ Guruhning o‘zini ulab bo‘lmaydi.', pickChannelKeyboard(REQUEST.adminChannel));
    if ((await s.channels.botRights(r.channel.id)) !== 'admin') {
      return say(
        ctx,
        `🤖 Bot <b>${escapeHtml(r.channel.title)}</b> kanalida admin emas — obunani tekshira olmaydi.\n\nBotni (@${s.me.username}) kanalga admin qiling va kanalni qayta yuboring.`,
        pickChannelKeyboard(REQUEST.adminChannel),
      );
    }
    const next: ManualDraft = { groupId: d.groupId, channel: r.channel };
    await s.state.set(ctx.from!.id, 'a.man.h', next);
    await withMenu(ctx, `✅ Kanal: <b>${escapeHtml(r.channel.title)}</b>`);
    await askHours(ctx, next);
  },

  'a.man.h': async (ctx) => {
    await say(ctx, '👆 Muddatni tugmalardan tanlang.');
  },

  'a.man.hx': async (ctx, data) => {
    const h = Number(ctx.message?.text?.trim());
    if (!Number.isInteger(h) || h < 1 || h > 720) return say(ctx, '❗ 1 dan 720 gacha butun son yuboring.', cancelInline());
    await ctx.svc.state.set(ctx.from!.id, 'a.man.h', data);
    await go(ctx, h);
  },
};

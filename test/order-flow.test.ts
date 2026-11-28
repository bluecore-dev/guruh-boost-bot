import { beforeEach, describe, expect, it } from 'vitest';
import { HOUR } from '../src/lib/time';
import { ADMIN2, CHANNEL, CHANNEL2, CLIENT, CLIENT2, GROUP, Harness, ME, MEMBER, OWNER, orderAs, prisma, resetDb, setup } from './harness';

let h: Harness;
let groupId: number;

/** The showcase sent to a chat: a photo caption or (no picture) a text message. */
function showcaseOf(chatId: number): string {
  return [...h.textsTo(chatId)].reverse().find((t) => t.includes('💰 <b>Narxlar</b>')) ?? '';
}

beforeEach(async () => {
  await resetDb();
  h = new Harness();
  groupId = await setup(h);
  h.reset();
});

describe('showcase', () => {
  it('/start shows welcome + the group with members, prices and a free slot', async () => {
    await h.text(CLIENT, '/start');
    const card = showcaseOf(CLIENT.id);
    expect(card).toContain('Savdo guruhi');
    expect(card).toContain('1 234'); // members
    expect(card).toContain('6 soat — 25 000 so‘m');
    expect(card).toContain('12 soat — 45 000 so‘m');
    expect(card).toContain('24 soat — 80 000 so‘m');
    expect(card).toContain('Joy bo‘sh');
    expect(h.buttonsTo(CLIENT.id)).toContain('https://t.me/savdo_guruhi');
    expect(h.buttonsTo(CLIENT.id)).toContain(`u:buy:${groupId}`);
    expect(h.textsTo(CLIENT.id)[0]).toContain('Assalomu alaykum');
  });

  it('the group photo is uploaded once, then re-used by file_id', async () => {
    h.chats.set(String(GROUP.id), { ...GROUP, photo: { small_file_id: 's', small_file_unique_id: 'su', big_file_id: 'BIG', big_file_unique_id: 'BIGU' } });
    await h.svc.groups.refresh((await h.svc.groups.get(groupId))!, true);
    await h.text(CLIENT, '/start');
    expect(typeof h.last('sendPhoto').photo).not.toBe('string'); // uploaded (InputFile)
    expect((await h.svc.groups.get(groupId))!.photoFileId).toBe('UPLOADED-PHOTO');
    await h.text(CLIENT2, '/start');
    expect(h.last('sendPhoto').photo).toBe('UPLOADED-PHOTO');
  });

  it('activity counts real group messages', async () => {
    await h.group(MEMBER, 'salom');
    await h.group(MEMBER, 'qalesiz');
    await h.group(CLIENT2, 'yaxshi');
    const a = await h.svc.activity.summary(groupId, new Date(0));
    expect(a.today).toEqual({ messages: 3, users: 2 });
  });
});

describe('ordering', () => {
  it('tariff → channel button → card → receipt → admins get ✅/❌', async () => {
    await h.text(CLIENT, '/start');
    await h.press(CLIENT, `u:buy:${groupId}`, { photo: [{ file_id: 'x', file_unique_id: 'y', width: 1, height: 1 }], caption: 'vitrina' });
    expect(h.last('editMessageCaption').caption).toContain('Muddatni tanlang');
    const t6 = (await h.svc.groups.tariffs(groupId)).find((t) => t.hours === 6)!;
    await h.press(CLIENT, `u:t:${t6.id}`);
    expect(h.lastTextTo(CLIENT.id)).toContain('Endi kanalingizni ulang');
    const kb = h.last('sendMessage').reply_markup.keyboard;
    expect(kb[0][0].request_chat.chat_is_channel).toBe(true);
    expect(kb[0][0].request_chat.bot_administrator_rights.can_invite_users).toBe(true);

    await h.chatShared(CLIENT, 1, { id: CHANNEL.id, title: CHANNEL.title, username: CHANNEL.username });
    const pay = h.lastTextTo(CLIENT.id);
    expect(pay).toContain('8600 1234 1234 5678');
    expect(pay).toContain('OMONJON A.');
    expect(pay).toContain('25 000 so‘m');
    expect(pay).toContain('darhol ulanadi');

    await h.photo(CLIENT, 'CHEK1');
    const o = (await prisma.order.findFirst())!;
    expect(o.status).toBe('PENDING');
    expect(o.receiptFileId).toBe('CHEK1');
    expect(o.price).toBe(25000);
    expect(h.lastTextTo(CLIENT.id)).toContain(`#${o.id}`);
    const notice = h.of('sendPhoto').find((p) => p.chat_id === OWNER.id)!;
    expect(notice.photo).toBe('CHEK1');
    expect(notice.caption).toContain('Yangi buyurtma');
    expect(notice.caption).toContain('Ali kanali');
    expect(notice.reply_markup.inline_keyboard[0].map((b: { callback_data: string }) => b.callback_data)).toEqual([`a:o:${o.id}:ok`, `a:o:${o.id}:no`]);
  });

  it('a channel where the bot is not an admin waits for «🔄 Tekshirish»', async () => {
    h.botNotAdmin.add(CHANNEL.id);
    const t6 = (await h.svc.groups.tariffs(groupId))[0];
    await h.press(CLIENT, `u:t:${t6.id}`);
    await h.text(CLIENT, '@ali_channel');
    expect(h.lastTextTo(CLIENT.id)).toContain('hali admin emas');
    expect((await h.svc.state.get(CLIENT.id))!.step).toBe('o.verify');
    await h.press(CLIENT, 'u:vchk');
    expect(h.last('answerCallbackQuery').text).toContain('hali kanalda admin emas');
    h.botNotAdmin.delete(CHANNEL.id);
    await h.press(CLIENT, 'u:vchk');
    expect(h.lastTextTo(CLIENT.id)).toContain('8600 1234 1234 5678');
    expect((await h.svc.state.get(CLIENT.id))!.step).toBe('o.receipt');
  });

  it('making the bot an admin in the channel continues the order by itself', async () => {
    h.botNotAdmin.add(CHANNEL.id);
    const t6 = (await h.svc.groups.tariffs(groupId))[0];
    await h.press(CLIENT, `u:t:${t6.id}`);
    await h.text(CLIENT, 'https://t.me/ali_channel');
    h.botNotAdmin.delete(CHANNEL.id);
    await h.botStatus(CHANNEL, CLIENT, 'administrator');
    expect(h.lastTextTo(CLIENT.id)).toContain('To‘lov uchun karta');
  });

  it('the channel button: «bot promoted» + chat_shared continue the order exactly once', async () => {
    const t6 = (await h.svc.groups.tariffs(groupId))[0];
    await h.press(CLIENT, `u:t:${t6.id}`);
    h.reset();
    await Promise.all([h.botStatus(CHANNEL, CLIENT, 'administrator'), h.chatShared(CLIENT, 1, CHANNEL)]);
    const payments = h.textsTo(CLIENT.id).filter((t) => t.includes('To‘lov uchun karta'));
    expect(payments).toHaveLength(1);
    expect(h.textsTo(CLIENT.id).some((t) => t.includes('PDF faylini'))).toBe(false);
    expect((await h.svc.state.get(CLIENT.id))!.step).toBe('o.receipt');
  });

  it('private links are explained, the group itself is refused', async () => {
    const t6 = (await h.svc.groups.tariffs(groupId))[0];
    await h.press(CLIENT, `u:t:${t6.id}`);
    await h.text(CLIENT, 'https://t.me/+AbCdEf123');
    expect(h.lastTextTo(CLIENT.id)).toContain('Yopiq kanal havolasini');
    await h.text(CLIENT, '@savdo_guruhi');
    expect(h.lastTextTo(CLIENT.id)).toContain('Guruhning o‘zini');
  });

  it('no payment card → no orders, owner warned', async () => {
    await h.svc.settings.setCards([]);
    await h.text(CLIENT, '➕ Kanal ulash');
    expect(h.lastTextTo(CLIENT.id)).toContain('to‘lov qabul qilinmayapti');
    expect(h.lastTextTo(OWNER.id)).toContain('to‘lov kartasi kiritilmagan');
  });

  it('a text instead of the receipt is not accepted', async () => {
    const t6 = (await h.svc.groups.tariffs(groupId))[0];
    await h.press(CLIENT, `u:t:${t6.id}`);
    await h.chatShared(CLIENT, 1, CHANNEL);
    await h.text(CLIENT, 'tolov qildim');
    expect(h.lastTextTo(CLIENT.id)).toContain('rasmini');
    expect(await prisma.order.count()).toBe(0);
  });
});

describe('approval and the connection', () => {
  it('✅ connects the channel: client told, group announced, every admin copy updated', async () => {
    await h.svc.admins.add(ADMIN2.id, 'ADMIN', 'Sardor', OWNER.id);
    const id = await orderAs(h, CLIENT);
    const notices = h.of('sendPhoto').filter((p) => p.caption?.includes('Yangi buyurtma'));
    expect(notices.map((n) => n.chat_id).sort()).toEqual([ADMIN2.id, OWNER.id].sort());
    h.reset();

    await h.press(OWNER, `a:o:${id}:ok`, { photo: [{ file_id: 'x', file_unique_id: 'y', width: 1, height: 1 }], caption: 'notice' });
    const o = (await prisma.order.findUnique({ where: { id } }))!;
    expect(o.status).toBe('ACTIVE');
    expect(o.channelLink).toBe('https://t.me/ali_channel');
    expect(o.endsAt!.getTime() - o.startsAt!.getTime()).toBe(6 * HOUR);
    expect(h.lastTextTo(CLIENT.id)).toContain('majburiy obuna qilib ulandi');
    expect(h.lastTextTo(GROUP.id)).toContain('yangi homiy kanal');
    expect(o.announceMsgId).not.toBeNull();
    const edits = h.of('editMessageCaption');
    expect(edits.length).toBe(2);
    expect(edits.every((e) => e.caption.includes('Tasdiqladi'))).toBe(true);
    expect(h.last('answerCallbackQuery').text).toContain('ulandi');

    // A second press (another admin) does nothing.
    await h.press(ADMIN2, `a:o:${id}:ok`);
    expect(h.last('answerCallbackQuery').text).toContain('allaqachon');
  });

  it('private channel → the bot makes an invite link for the group warning', async () => {
    const id = await orderAs(h, CLIENT, { id: -1002000000003, title: 'Yopiq kanal' });
    await h.press(OWNER, `a:o:${id}:ok`);
    const o = (await prisma.order.findUnique({ where: { id } }))!;
    expect(o.channelLink).toBe('https://t.me/+LINK-1002000000003');
    expect(h.last('createChatInviteLink').name).toBe(`Guruh boost #${id}`);
    // Never replace the client's own primary link.
    expect(h.of('exportChatInviteLink')).toHaveLength(0);
  });

  it('❌ with a reason tells the client', async () => {
    const id = await orderAs(h, CLIENT);
    await h.press(OWNER, `a:o:${id}:no`);
    expect(h.last('editMessageReplyMarkup').reply_markup.inline_keyboard.flat().map((b: { callback_data: string }) => b.callback_data)).toContain(`a:o:${id}:no:pay`);
    await h.press(OWNER, `a:o:${id}:no:pay`);
    expect((await prisma.order.findUnique({ where: { id } }))!.status).toBe('REJECTED');
    expect(h.lastTextTo(CLIENT.id)).toContain('To‘lov kelib tushmadi');
  });

  it('❌ with a custom reason', async () => {
    const id = await orderAs(h, CLIENT);
    await h.press(OWNER, `a:o:${id}:no:x`);
    await h.text(OWNER, 'Summa kam tushgan');
    expect((await prisma.order.findUnique({ where: { id } }))!.rejectReason).toBe('Summa kam tushgan');
    expect(h.lastTextTo(CLIENT.id)).toContain('Summa kam tushgan');
  });
});

describe('slots, queue and the clock', () => {
  it('full group → queued; when the time is over the next one starts by itself', async () => {
    const a = await orderAs(h, CLIENT, CHANNEL);
    await h.press(OWNER, `a:o:${a}:ok`);
    const b = await orderAs(h, CLIENT2, CHANNEL2, 12);
    expect(h.lastTextTo(OWNER.id)).toContain('navbatga tushadi');
    await h.press(OWNER, `a:o:${b}:ok`);
    expect((await prisma.order.findUnique({ where: { id: b } }))!.status).toBe('QUEUED');
    expect(h.lastTextTo(CLIENT2.id)).toContain('navbatga');
    expect(h.lastTextTo(CLIENT2.id)).toContain('Taxminiy ulanish vaqti');

    // The showcase now says when the next slot frees up.
    await h.text(MEMBER, '/start');
    expect(showcaseOf(MEMBER.id)).toContain('keyingi bo‘sh vaqt');

    h.reset();
    const later = new Date(Date.now() + 6 * HOUR + 1000);
    await h.svc.scheduler.tick(later);
    const [oa, ob] = await Promise.all([prisma.order.findUnique({ where: { id: a } }), prisma.order.findUnique({ where: { id: b } })]);
    expect(oa!.status).toBe('DONE');
    expect(ob!.status).toBe('ACTIVE');
    expect(ob!.startsAt!.getTime()).toBe(later.getTime());
    expect(ob!.endsAt!.getTime()).toBe(later.getTime() + 12 * HOUR);
    expect(h.textsTo(CLIENT.id).some((t) => t.includes('Ulanish yakunlandi'))).toBe(true);
    expect(h.textsTo(CLIENT2.id).some((t) => t.includes('Navbatingiz keldi'))).toBe(true);
    // The first channel's announcement is removed from the group.
    expect(h.of('deleteMessage').some((d) => d.chat_id === GROUP.id && d.message_id === oa!.announceMsgId)).toBe(true);
  });

  it('two slots → two channels at once; ➕ slot starts the queue immediately', async () => {
    const a = await orderAs(h, CLIENT, CHANNEL);
    const b = await orderAs(h, CLIENT2, CHANNEL2);
    await h.press(OWNER, `a:o:${a}:ok`);
    await h.press(OWNER, `a:o:${b}:ok`);
    expect((await prisma.order.findUnique({ where: { id: b } }))!.status).toBe('QUEUED');
    await h.press(OWNER, `a:g:${groupId}:s+`);
    expect((await prisma.order.findUnique({ where: { id: b } }))!.status).toBe('ACTIVE');
    expect((await h.svc.groups.get(groupId))!.slots).toBe(2);
  });

  it('paying again for a connected channel extends it (no second slot)', async () => {
    const a = await orderAs(h, CLIENT, CHANNEL);
    await h.press(OWNER, `a:o:${a}:ok`);
    const before = (await prisma.order.findUnique({ where: { id: a } }))!.endsAt!;
    await h.press(CLIENT, `u:ext:${a}`);
    const t12 = (await h.svc.groups.tariffs(groupId)).find((t) => t.hours === 12)!;
    await h.press(CLIENT, `u:t:${t12.id}`);
    expect(h.lastTextTo(CLIENT.id)).toContain('ulanish <b>12 soat</b> ga uzayadi');
    await h.photo(CLIENT, 'CHEK2');
    const ext = (await prisma.order.findFirst({ orderBy: { id: 'desc' } }))!;
    await h.press(OWNER, `a:o:${ext.id}:ok`);
    const [oa, oe] = await Promise.all([prisma.order.findUnique({ where: { id: a } }), prisma.order.findUnique({ where: { id: ext.id } })]);
    expect(oe!.status).toBe('MERGED');
    expect(oe!.mergedIntoId).toBe(a);
    expect(oa!.endsAt!.getTime() - before.getTime()).toBe(12 * HOUR);
    expect(oa!.extraHours).toBe(12);
    expect(h.lastTextTo(CLIENT.id)).toContain('uzaytirildi');
  });

  it('reminds the client an hour before the end, once', async () => {
    const a = await orderAs(h, CLIENT, CHANNEL);
    await h.press(OWNER, `a:o:${a}:ok`);
    h.reset();
    const t = new Date(Date.now() + 5 * HOUR + 1000);
    await h.svc.orders.remindDue(t);
    expect(h.lastTextTo(CLIENT.id)).toContain('tugashiga');
    expect(h.buttonsTo(CLIENT.id)).toContain(`u:ext:${a}`);
    h.reset();
    await h.svc.orders.remindDue(new Date(t.getTime() + 60_000));
    expect(h.textsTo(CLIENT.id)).toHaveLength(0);
  });

  it('my orders shows the live connection with time left and results', async () => {
    const a = await orderAs(h, CLIENT, CHANNEL);
    await h.press(OWNER, `a:o:${a}:ok`);
    await h.text(CLIENT, '📦 Buyurtmalarim');
    expect(h.buttonsTo(CLIENT.id)).toContain(`u:o:${a}`);
    await h.press(CLIENT, `u:o:${a}`);
    const card = h.lastTextTo(CLIENT.id);
    expect(card).toContain('Ulangan');
    expect(card).toContain('qoldi');
    expect(card).toContain('Obuna so‘ralgan');
    // Someone else's order is not shown.
    h.reset();
    await h.press(CLIENT2, `u:o:${a}`);
    expect(h.of('answerCallbackQuery')).toHaveLength(1);
    expect(h.last('answerCallbackQuery').text).toContain('topilmadi');
  });

  it('a restart in the middle does not lose the order wizard', async () => {
    const t6 = (await h.svc.groups.tariffs(groupId))[0];
    await h.press(CLIENT, `u:t:${t6.id}`);
    await h.chatShared(CLIENT, 1, CHANNEL);
    const h2 = new Harness(); // "after restart"
    await h2.photo(CLIENT, 'CHEK-AFTER');
    expect((await prisma.order.findFirst())!.receiptFileId).toBe('CHEK-AFTER');
    expect(ME.id).toBe(9000);
  });
});

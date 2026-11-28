import { beforeEach, describe, expect, it } from 'vitest';
import { HOUR } from '../src/lib/time';
import { ADMIN2, CHANNEL, CHANNEL2, CLIENT, CLIENT2, GROUP, Harness, MEMBER, OWNER, orderAs, prisma, resetDb, setup } from './harness';

let h: Harness;
let groupId: number;

beforeEach(async () => {
  await resetDb();
  h = new Harness();
  groupId = await setup(h);
  await h.svc.admins.add(ADMIN2.id, 'ADMIN', 'Sardor', OWNER.id);
  h.reset();
});

describe('panel', () => {
  it('/admin shows the numbers; clients cannot open it', async () => {
    const id = await orderAs(h, CLIENT);
    await h.text(OWNER, '/admin');
    const home = h.lastTextTo(OWNER.id);
    expect(home).toContain('admin panel');
    expect(home).toContain('Tekshiruvda: <b>1</b>');
    expect(h.buttonsTo(OWNER.id)).toContain('a:p');
    await h.press(OWNER, 'a:p');
    expect(h.buttonsTo(OWNER.id)).toContain(`a:o:${id}`);

    h.reset();
    await h.text(CLIENT, '/admin');
    expect(h.lastTextTo(CLIENT.id)).not.toContain('admin panel');
    h.reset();
    await h.press(CLIENT, 'a:p');
    expect(h.textsTo(CLIENT.id)).toHaveLength(0);
    expect(h.of('answerCallbackQuery')).toHaveLength(1);
  });

  it('warns about a missing card and a group without rights', async () => {
    await h.svc.settings.setCards([]);
    await prisma.group.update({ where: { id: groupId }, data: { botCanDelete: false } });
    h.svc.groups.invalidate();
    await h.text(OWNER, '/admin');
    const home = h.lastTextTo(OWNER.id);
    expect(home).toContain('To‘lov kartasi kiritilmagan');
    expect(home).toContain('«Xabarlarni o‘chirish» huquqi yo‘q');
  });
});

describe('prices, cards, settings', () => {
  it('owner adds and edits tariffs', async () => {
    await h.press(OWNER, `a:g:${groupId}:t:add`);
    await h.text(OWNER, '3');
    await h.text(OWNER, '15 000');
    let tariffs = await h.svc.groups.tariffs(groupId);
    expect(tariffs.map((t) => [t.hours, t.price])).toEqual([
      [3, 15000],
      [6, 25000],
      [12, 45000],
      [24, 80000],
    ]);
    const t6 = tariffs.find((t) => t.hours === 6)!;
    await h.press(OWNER, `a:tf:${t6.id}:p`);
    await h.text(OWNER, '30000');
    await h.press(OWNER, `a:tf:${tariffs[0].id}:d`);
    tariffs = await h.svc.groups.tariffs(groupId);
    expect(tariffs.map((t) => [t.hours, t.price])).toEqual([
      [6, 30000],
      [12, 45000],
      [24, 80000],
    ]);
  });

  it('only owners manage cards and prices', async () => {
    await h.press(ADMIN2, 'a:c');
    expect(h.last('answerCallbackQuery').text).toContain('faqat bosh admin');
    await h.press(ADMIN2, `a:g:${groupId}:t:add`);
    expect(h.last('answerCallbackQuery').text).toContain('faqat bosh admin');
  });

  it('owner adds a card (validated) and removes one', async () => {
    await h.press(OWNER, 'a:c:add');
    await h.text(OWNER, '1234');
    expect(h.lastTextTo(OWNER.id)).toContain('16 xonali');
    await h.text(OWNER, '9860 1111 2222 3333');
    await h.text(OWNER, 'ALI VALIYEV');
    expect((await h.svc.settings.cards()).map((c) => c.number)).toEqual(['8600123412345678', '9860111122223333']);
    await h.press(OWNER, 'a:c:0:d!');
    expect((await h.svc.settings.cards()).map((c) => c.holder)).toEqual(['ALI VALIYEV']);
  });

  it('warning lifetime setting', async () => {
    await h.press(OWNER, 'a:set:w:120');
    expect(await h.svc.settings.warnTtl()).toBe(120);
  });

  it('edited warning text is used in the group', async () => {
    const id = await orderAs(h, CLIENT);
    await h.press(OWNER, `a:o:${id}:ok`);
    await h.press(OWNER, 'a:tx:warn_text:e');
    await h.text(OWNER, 'Hurmatli {name}, avval homiyga obuna bo‘ling!');
    await h.group(MEMBER, 'salom');
    expect(h.lastTextTo(GROUP.id)).toContain('Hurmatli <a href="tg://user?id=333">Guli</a>, avval homiyga obuna bo‘ling!');
  });

  it('group card: slots, showcase visibility, description', async () => {
    await h.press(OWNER, `a:g:${groupId}`);
    expect(h.lastTextTo(OWNER.id)).toContain('Bir vaqtda ulanadigan kanallar: <b>1</b>');
    await h.press(OWNER, `a:g:${groupId}:s+`);
    await h.press(OWNER, `a:g:${groupId}:about`);
    await h.text(OWNER, 'Eng faol savdo guruhi');
    await h.press(OWNER, `a:g:${groupId}:l`);
    const g = (await h.svc.groups.get(groupId))!;
    expect([g.slots, g.about, g.listed]).toEqual([2, 'Eng faol savdo guruhi', false]);
    // Hidden from the showcase → clients see «no group».
    await h.text(CLIENT, '/start');
    expect(h.lastTextTo(CLIENT.id)).toContain('Hozircha reklama uchun guruh ulanmagan');
  });
});

describe('connections', () => {
  it('🎁 manual connection: channel via the button, chosen hours, no payment', async () => {
    await h.press(OWNER, 'a:m');
    await h.chatShared(OWNER, 4, CHANNEL2);
    expect(h.buttonsTo(OWNER.id)).toContain('a:m:h:0');
    await h.press(OWNER, 'a:m:h:24');
    const o = (await prisma.order.findFirst())!;
    expect([o.status, o.manual, o.price, o.hours]).toEqual(['ACTIVE', true, 0, 24]);
    expect(o.endsAt!.getTime() - o.startsAt!.getTime()).toBe(24 * HOUR);
  });

  it('🎁 «muddatsiz» never ends; a full group asks before going over the limit', async () => {
    await h.press(OWNER, 'a:m');
    await h.chatShared(OWNER, 4, CHANNEL2);
    await h.press(OWNER, 'a:m:h:0');
    const perm = (await prisma.order.findFirst())!;
    expect(perm.endsAt).toBeNull();
    await h.svc.scheduler.tick(new Date(Date.now() + 1000 * HOUR));
    expect((await prisma.order.findUnique({ where: { id: perm.id } }))!.status).toBe('ACTIVE');

    await h.press(OWNER, 'a:m');
    await h.chatShared(OWNER, 4, CHANNEL);
    await h.press(OWNER, 'a:m:h:6');
    expect(h.lastTextTo(OWNER.id)).toContain('barcha joylar band');
    await h.press(OWNER, 'a:m:go:6:1');
    expect(await prisma.order.count({ where: { status: 'ACTIVE' } })).toBe(2);
    // The showcase is honest: no free slot.
    await h.text(CLIENT, '/start');
    expect(h.textsTo(CLIENT.id).join('\n')).toContain('Hozircha bo‘sh joy yo‘q');
  });

  it('⏹ stop early → client told with results, the queue moves', async () => {
    const a = await orderAs(h, CLIENT, CHANNEL);
    const b = await orderAs(h, CLIENT2, CHANNEL2);
    await h.press(OWNER, `a:o:${a}:ok`);
    await h.press(OWNER, `a:o:${b}:ok`);
    await h.press(ADMIN2, `a:o:${a}:stop!`);
    expect((await prisma.order.findUnique({ where: { id: a } }))!.status).toBe('STOPPED');
    expect((await prisma.order.findUnique({ where: { id: b } }))!.status).toBe('ACTIVE');
    expect(h.textsTo(CLIENT.id).some((t) => t.includes('admin tomonidan to‘xtatildi'))).toBe(true);
  });

  it('➕ extra hours for a running connection', async () => {
    const a = await orderAs(h, CLIENT, CHANNEL);
    await h.press(OWNER, `a:o:${a}:ok`);
    const before = (await prisma.order.findUnique({ where: { id: a } }))!.endsAt!;
    await h.press(OWNER, `a:o:${a}:add:3`);
    const after = (await prisma.order.findUnique({ where: { id: a } }))!;
    expect(after.endsAt!.getTime() - before.getTime()).toBe(3 * HOUR);
    expect(after.extraHours).toBe(3);
    expect(h.lastTextTo(CLIENT.id)).toContain('+3 soat');
  });

  it('🗑 remove from the queue / ▶️ start now', async () => {
    const a = await orderAs(h, CLIENT, CHANNEL);
    const b = await orderAs(h, CLIENT2, CHANNEL2);
    await h.press(OWNER, `a:o:${a}:ok`);
    await h.press(OWNER, `a:o:${b}:ok`);
    await h.press(OWNER, `a:o:${b}:start!`);
    expect((await prisma.order.findUnique({ where: { id: b } }))!.status).toBe('ACTIVE');
    const c = await orderAs(h, MEMBER, { id: -1002000000009, title: 'Uchinchi', username: 'uchinchi_k' });
    h.addChat({ id: -1002000000009, type: 'channel', title: 'Uchinchi', username: 'uchinchi_k' });
    await h.press(OWNER, `a:o:${c}:ok`);
    await h.press(OWNER, `a:o:${c}:cq!`);
    expect((await prisma.order.findUnique({ where: { id: c } }))!.status).toBe('CANCELLED');
    expect(h.lastTextTo(MEMBER.id)).toContain('bekor qilindi');
  });

  it('order card and history', async () => {
    const a = await orderAs(h, CLIENT, CHANNEL);
    await h.press(OWNER, `a:o:${a}:ok`);
    await h.svc.scheduler.tick(new Date(Date.now() + 7 * HOUR));
    await h.press(OWNER, 'a:h:0');
    expect(h.buttonsTo(OWNER.id)).toContain(`a:o:${a}`);
    await h.press(OWNER, `a:o:${a}`);
    const card = h.lastTextTo(OWNER.id);
    expect(card).toContain('Yakunlangan');
    expect(card).toContain('Natija');
    await h.press(OWNER, `a:o:${a}:r`);
    expect(h.last('sendPhoto').photo).toBe('RECEIPT-PHOTO');
  });

  it('statistics shows the revenue', async () => {
    const a = await orderAs(h, CLIENT, CHANNEL);
    await h.press(OWNER, `a:o:${a}:ok`);
    const b = await orderAs(h, CLIENT2, CHANNEL2, 24);
    await h.press(OWNER, `a:o:${b}:no:pay`);
    await h.press(OWNER, 'a:st');
    const st = h.lastTextTo(OWNER.id);
    expect(st).toContain('bugun: <b>25 000 so‘m</b> (1 ta)');
    expect(st).toContain('rad etilgan (30 kun): 1');
  });
});

describe('people', () => {
  it('owner adds an admin by id; the new admin gets orders too', async () => {
    const NEW = { id: 98765432, is_bot: false, first_name: 'Yangi' };
    await h.text(NEW, '/start');
    await h.press(OWNER, 'a:ad:add');
    await h.text(OWNER, String(NEW.id));
    await h.press(OWNER, `a:ad:new:${NEW.id}:A`);
    expect((await h.svc.admins.roleOf(NEW.id))).toBe('ADMIN');
    expect(h.lastTextTo(NEW.id)).toContain('admin etib tayinlandingiz');
    await orderAs(h, CLIENT);
    expect(h.of('sendPhoto').some((p) => p.chat_id === NEW.id && p.caption.includes('Yangi buyurtma'))).toBe(true);
  });

  it('the last owner cannot be removed', async () => {
    await h.press(OWNER, `a:ad:${OWNER.id}:dok`);
    expect(h.last('answerCallbackQuery').text).toContain('yagona bosh admin');
  });

  it('📞 a client writes, an admin answers', async () => {
    await h.text(CLIENT, '📞 Bog‘lanish');
    await h.text(CLIENT, 'To‘lov qildim, qachon ulanadi?');
    expect(h.textsTo(OWNER.id).some((t) => t.includes('Murojaat'))).toBe(true);
    expect(h.of('copyMessage').some((c) => c.chat_id === OWNER.id)).toBe(true);
    expect(h.buttonsTo(OWNER.id)).toContain(`a:rp:${CLIENT.id}`);
    await h.press(OWNER, `a:rp:${CLIENT.id}`);
    await h.text(OWNER, '10 daqiqada ulanadi');
    expect(h.textsTo(CLIENT.id).slice(-2)).toEqual(['📩 <b>Admin javobi:</b>', '10 daqiqada ulanadi']);
  });

  it('📣 broadcast reaches every user', async () => {
    await h.text(CLIENT, '/start');
    await h.text(CLIENT2, '/start');
    await h.press(OWNER, 'a:bc');
    await h.text(OWNER, 'Bugun chegirma!');
    await h.press(OWNER, 'a:bc:go');
    await h.svc.broadcast.tick();
    const to = h.of('copyMessage').map((c) => c.chat_id);
    expect(to).toEqual(expect.arrayContaining([CLIENT.id, CLIENT2.id, OWNER.id]));
  });

  it('❌ cancel leaves any wizard', async () => {
    await h.press(OWNER, 'a:c:add');
    await h.text(OWNER, '❌ Bekor qilish');
    expect(await h.svc.state.get(OWNER.id)).toBeNull();
    expect(h.textsTo(OWNER.id).some((t) => t.includes('Bekor qilindi'))).toBe(true);
  });
});

import { beforeEach, describe, expect, it } from 'vitest';
import { CHANNEL, CLIENT, GROUP, Harness, ME, MEMBER, MEMBER2, OWNER, fail, orderAs, prisma, resetDb, setup } from './harness';

let h: Harness;
let groupId: number;
let orderId: number;

/** Group with CHANNEL connected (approved order). */
async function connected(): Promise<void> {
  orderId = await orderAs(h, CLIENT, CHANNEL);
  await h.press(OWNER, `a:o:${orderId}:ok`);
  h.reset();
}

const deleted = (messageId: number) => h.of('deleteMessage').some((d) => d.chat_id === GROUP.id && d.message_id === messageId);
const warnings = () => h.of('sendMessage').filter((m) => m.chat_id === GROUP.id);

beforeEach(async () => {
  await resetDb();
  h = new Harness();
  groupId = await setup(h);
  h.reset();
});

describe('mandatory subscription in the group', () => {
  it('nothing connected → nobody is touched', async () => {
    const id = await h.group(MEMBER, 'salom');
    expect(deleted(id)).toBe(false);
    expect(warnings()).toHaveLength(0);
  });

  it('a non-subscriber: message deleted, warning with the channel and «✅ Obuna bo‘ldim»', async () => {
    await connected();
    const id = await h.group(MEMBER, 'salom');
    expect(deleted(id)).toBe(true);
    const w = warnings()[0];
    expect(w.text).toContain(`tg://user?id=${MEMBER.id}`);
    expect(w.text).toContain('obuna bo‘ling');
    const buttons = w.reply_markup.inline_keyboard.flat();
    expect(buttons[0]).toMatchObject({ text: '📢 Ali kanali', url: 'https://t.me/ali_channel' });
    expect(buttons[1]).toMatchObject({ callback_data: `g:ok:${MEMBER.id}` });
    // The warning disappears by itself (60 s by default).
    const task = (await prisma.cleanupTask.findFirst())!;
    expect(Number(task.chatId)).toBe(GROUP.id);
    expect(task.deleteAt.getTime() - Date.now()).toBeGreaterThan(55_000);
  });

  it('a subscriber, a group admin and a bot admin write freely', async () => {
    await connected();
    h.subscribe(CHANNEL.id, MEMBER.id);
    h.chatAdmins.set(GROUP.id, [MEMBER2.id]);
    const a = await h.group(MEMBER, 'men obunachiman');
    const b = await h.group(MEMBER2, 'men guruh adminiman');
    const c = await h.group(OWNER, 'men bot adminiman');
    expect([deleted(a), deleted(b), deleted(c)]).toEqual([false, false, false]);
    expect(warnings()).toHaveLength(0);
  });

  it('one warning per person at a time', async () => {
    await connected();
    const a = await h.group(MEMBER, '1');
    const b = await h.group(MEMBER, '2');
    const c = await h.group(MEMBER, '3');
    expect([deleted(a), deleted(b), deleted(c)]).toEqual([true, true, true]);
    expect(warnings()).toHaveLength(1);
  });

  it('«✅ Obuna bo‘ldim»: not for others; checks again; removes the warning; counts the result', async () => {
    await connected();
    await h.group(MEMBER, 'salom');
    await h.groupPress(MEMBER2, `g:ok:${MEMBER.id}`, 50);
    expect(h.last('answerCallbackQuery').text).toContain('siz uchun emas');
    await h.groupPress(MEMBER, `g:ok:${MEMBER.id}`, 50);
    expect(h.last('answerCallbackQuery').text).toContain('Hali obuna bo‘lmagansiz: Ali kanali');
    h.subscribe(CHANNEL.id, MEMBER.id);
    await h.groupPress(MEMBER, `g:ok:${MEMBER.id}`, 50);
    expect(h.last('answerCallbackQuery').text).toContain('Rahmat');
    expect(deleted(50)).toBe(true);
    const id = await h.group(MEMBER, 'endi yoza olaman');
    expect(deleted(id)).toBe(false);
    expect(await h.svc.prompts.stats(orderId)).toEqual({ prompted: 1, subscribed: 1 });
  });

  it('joining the channel (chat_member) counts as subscribed and opens the group at once', async () => {
    await connected();
    await h.group(MEMBER, 'salom');
    await h.group(MEMBER2, 'salom');
    h.subscribe(CHANNEL.id, MEMBER2.id);
    await h.member(CHANNEL, MEMBER2, true);
    const id = await h.group(MEMBER2, 'obuna bo‘ldim');
    expect(deleted(id)).toBe(false);
    expect(await h.svc.prompts.stats(orderId)).toEqual({ prompted: 2, subscribed: 1 });
  });

  it('leaving the channel is noticed (no 10-minute cache)', async () => {
    await connected();
    h.subscribe(CHANNEL.id, MEMBER.id);
    expect(deleted(await h.group(MEMBER, '1'))).toBe(false);
    h.subscribed.delete(`${CHANNEL.id}:${MEMBER.id}`);
    await h.member(CHANNEL, MEMBER, false);
    expect(deleted(await h.group(MEMBER, '2'))).toBe(true);
  });

  it('anonymous admins, linked-channel posts, service messages and other bots are left alone', async () => {
    await connected();
    const anon = await h.group({ id: 1087968824, is_bot: true, first_name: 'Group' }, 'anon', { sender_chat: GROUP });
    const linked = await h.group({ id: 777000, is_bot: false, first_name: 'Telegram' }, 'post', { sender_chat: { id: -100555, type: 'channel', title: 'Linked' }, is_automatic_forward: true });
    const join = await h.group(MEMBER, '', { text: undefined, new_chat_members: [MEMBER] });
    const bot = await h.group({ id: 42, is_bot: true, first_name: 'OtherBot' }, 'bot xabari');
    expect([deleted(anon), deleted(linked), deleted(join), deleted(bot)]).toEqual([false, false, false, false]);
  });

  it('writing «as a channel» is deleted (cannot be checked)', async () => {
    await connected();
    const id = await h.group({ id: 136817688, is_bot: true, first_name: 'Channel_Bot' }, 'reklama', { sender_chat: { id: -100777, type: 'channel', title: 'Begona kanal' } });
    expect(deleted(id)).toBe(true);
    const w = warnings()[0];
    expect(w.text).toContain('kanal nomidan yozib bo‘lmaydi');
    expect(w.reply_markup.inline_keyboard.flat().some((b: { callback_data?: string }) => b.callback_data)).toBe(false);
  });

  it('no right to delete → owners are told, no warnings spam', async () => {
    await connected();
    h.handlers.deleteMessage = () => fail(400, "Bad Request: message can't be deleted");
    await h.group(MEMBER, 'salom');
    expect(warnings()).toHaveLength(0);
    expect(h.lastTextTo(OWNER.id)).toContain('o‘chira olmayapti');
  });

  it('a channel that cannot be checked lets members through and warns the client', async () => {
    await connected();
    h.handlers.getChatMember = (p) =>
      p.user_id === ME.id ? { status: 'administrator', user: ME, can_delete_messages: true } : fail(400, 'Bad Request: member list is inaccessible');
    const id = await h.group(MEMBER, 'salom');
    await new Promise((r) => setTimeout(r, 20)); // the report is sent in the background
    expect(deleted(id)).toBe(false);
    expect(h.textsTo(CLIENT.id).some((t) => t.includes('admin emas'))).toBe(true);
    const before = h.textsTo(CLIENT.id).length;
    await h.group(MEMBER2, 'salom');
    await new Promise((r) => setTimeout(r, 20));
    expect(h.textsTo(CLIENT.id).length).toBe(before); // not every message
  });

  it('flood: at most a burst of warnings, deleting goes on', async () => {
    await connected();
    const ids: number[] = [];
    for (let i = 0; i < 10; i++) ids.push(await h.group({ id: 5000 + i, is_bot: false, first_name: `U${i}` }, 'hi'));
    expect(ids.every(deleted)).toBe(true);
    expect(warnings().length).toBe(6);
  });

  it('a topic message gets its warning in the same topic', async () => {
    await connected();
    await h.group(MEMBER, 'salom', { is_topic_message: true, message_thread_id: 77 });
    expect(warnings()[0].message_thread_id).toBe(77);
  });

  it('old warnings are removed by the scheduler', async () => {
    await connected();
    await h.group(MEMBER, 'salom');
    const warnId = (await prisma.cleanupTask.findFirst())!.messageId;
    await h.svc.cleanup.run(new Date(Date.now() + 61_000));
    expect(deleted(warnId)).toBe(true);
    expect(await prisma.cleanupTask.count()).toBe(0);
  });
});

describe('the bot in groups', () => {
  it('added by a stranger → owners decide; nothing enforced until approved', async () => {
    const OTHER = { id: -1001999, type: 'supergroup' as const, title: 'Begona guruh' };
    h.addChat(OTHER);
    await h.botStatus(OTHER, MEMBER, 'administrator');
    expect(h.lastTextTo(OWNER.id)).toContain('Begona guruh');
    const g = (await h.svc.groups.byChat(OTHER.id))!;
    expect(g.approved).toBe(false);
    expect(h.buttonsTo(OWNER.id)).toEqual([`a:g:${g.id}:ok`, `a:g:${g.id}:leave!`]);
    expect((await h.svc.groups.listed()).map((x) => x.id)).not.toContain(g.id);
    await h.press(OWNER, `a:g:${g.id}:ok`, { photo: undefined, text: 'notice' });
    expect((await h.svc.groups.get(g.id))!.approved).toBe(true);
  });

  it('removed from the group → owners warned, enforcement stops', async () => {
    await connected();
    await h.botStatus(GROUP, OWNER, 'left');
    expect(h.lastTextTo(OWNER.id)).toContain('chiqarildi');
    expect((await h.svc.groups.get(groupId))!.leftAt).not.toBeNull();
    expect(await h.svc.groups.listed()).toHaveLength(0);
  });

  it('admin without «delete messages» → asked to enable it', async () => {
    const G2 = { id: -1001888, type: 'supergroup' as const, title: 'Ikkinchi guruh' };
    h.addChat(G2);
    h.handlers.getChatMember = (p) => (p.user_id === ME.id ? { status: 'administrator', user: ME, can_delete_messages: false } : { status: 'left', user: { id: p.user_id } });
    await h.botStatus(G2, OWNER, 'administrator', { can_delete_messages: false, can_manage_chat: true });
    expect(h.lastTextTo(OWNER.id)).toContain('«Xabarlarni o‘chirish»</b> huquqi yo‘q');
  });

  it('group → supergroup migration keeps the group', async () => {
    const OLD = { id: -4000111, type: 'group' as const, title: 'Oddiy guruh' };
    h.addChat(OLD);
    await h.botStatus(OLD, OWNER, 'administrator');
    const g = (await h.svc.groups.byChat(OLD.id))!;
    await h.group(null, '', { from: OWNER, text: undefined, migrate_to_chat_id: -1004000111 }, OLD);
    expect(Number((await h.svc.groups.get(g.id))!.chatId)).toBe(-1004000111);
  });

  it('activity counts members only (not bots, not channels)', async () => {
    await h.group(MEMBER, 'a');
    await h.group(MEMBER, 'b');
    await h.group({ id: 42, is_bot: true, first_name: 'Bot' }, 'c');
    await h.group({ id: 136817688, is_bot: true, first_name: 'Channel_Bot' }, 'd', { sender_chat: { id: -1, type: 'channel', title: 'x' } });
    const a = await h.svc.activity.summary(groupId, new Date(0));
    expect(a.today).toEqual({ messages: 2, users: 1 });
  });
});

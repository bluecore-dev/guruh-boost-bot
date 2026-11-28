import type { Group, Order, OrderStatus, Prisma, PrismaClient } from '@prisma/client';
import { GrammyError, InlineKeyboard, type Api } from 'grammy';
import { fmtHours, money, num } from '../lib/format';
import { escapeHtml } from '../lib/html';
import { KeyedMutex } from '../lib/mutex';
import { HOUR, MINUTE, formatLeft, formatMoment, startOfDay } from '../lib/time';
import type { Logger } from '../logger';
import type { AdminService } from './admins';
import type { ChannelInfo, ChannelService } from './channels';
import type { CleanupService } from './cleanup';
import type { GroupService } from './groups';
import type { Notifier } from './notifier';
import { adminOrderText, channelHtml, channelShort, durationText, totalHours } from './order-text';
import type { PromptTracker } from './prompts';
import type { SettingsService } from './settings';
import { fill } from './texts';
import type { UserService } from './users';

export interface Receipt {
  fileId: string;
  kind: 'photo' | 'document';
}

interface Notice {
  chat: number;
  msg: number;
}

export type Outcome = 'active' | 'queued' | 'merged';

export interface Placed {
  order: Order;
  outcome: Outcome;
  /** For 'merged': the connection that got longer. */
  target?: Order;
}

export type Decision = { ok: true; placed: Placed } | { ok: false; order: Order | null };

export const REJECT_REASONS: Record<string, string> = {
  pay: 'To‘lov kelib tushmadi',
  receipt: 'Chek noto‘g‘ri yoki o‘qib bo‘lmaydi',
  channel: 'Kanal qoidalarga mos kelmaydi',
};

/** Statuses an order passes through after an admin approved it (used for revenue). */
export const PAID: OrderStatus[] = ['QUEUED', 'ACTIVE', 'MERGED', 'DONE', 'STOPPED'];

const ACTIVE_CACHE_MS = 15_000;
/** How often a client and the admins may be told that a channel cannot be checked. */
const UNCHECKABLE_EVERY_MS = 2 * HOUR;

const HTML = { parse_mode: 'HTML' as const, link_preview_options: { is_disabled: true } };

/** Reminder before the end: an hour for long connections, less for short ones. */
export function remindBefore(hours: number): number {
  if (hours >= 6) return 60 * MINUTE;
  if (hours >= 2) return 30 * MINUTE;
  return 10 * MINUTE;
}

/**
 * When would a new order of the group start? Slots free up as active connections end; queued
 * orders take them first. null = never (every slot is held by a connection without a time limit).
 */
export function estimateStart(
  slots: number,
  activeEnds: (Date | null)[],
  queuedHours: number[],
  now: Date,
): Date | null {
  const INF = Number.POSITIVE_INFINITY;
  const ends = activeEnds.map((d) => (d ? d.getTime() : INF)).sort((a, b) => a - b);
  const n = ends.length;
  // Moments when a slot becomes available: free slots now, then the ends that bring the count below `slots`.
  const free: number[] = [...Array(Math.max(0, slots - n)).fill(now.getTime()), ...ends.slice(Math.max(0, n - slots))];
  if (!free.length) return null;
  free.sort((a, b) => a - b);
  for (const h of queuedHours) {
    const at = Math.max(now.getTime(), free.shift()!);
    free.push(at === INF || h <= 0 ? INF : at + h * HOUR);
    free.sort((a, b) => a - b);
  }
  const start = Math.max(now.getTime(), free[0]);
  return start === INF ? null : new Date(start);
}

export interface OrderDeps {
  prisma: PrismaClient;
  api: Api;
  logger: Logger;
  groups: GroupService;
  channels: ChannelService;
  settings: SettingsService;
  notifier: Notifier;
  prompts: PromptTracker;
  cleanup: CleanupService;
  users: UserService;
  admins: AdminService;
}

/** Orders and the connections they become: approve → connect (or queue) → remind → disconnect. */
export class OrderService {
  private readonly mutex = new KeyedMutex();
  private activeCache: Map<number, Order[]> | null = null;
  private activeAt = 0;
  private uncheckable = new Map<number, number>();

  constructor(private readonly d: OrderDeps) {}

  private get prisma() {
    return this.d.prisma;
  }

  // ───────────────────────── queries ─────────────────────────

  find(id: number): Promise<Order | null> {
    return this.prisma.order.findUnique({ where: { id } });
  }

  private invalidateActive(): void {
    this.activeAt = 0;
  }

  /** Connections running in a group right now (cached — asked on every group message). */
  async activeFor(groupId: number): Promise<Order[]> {
    if (!this.activeCache || Date.now() - this.activeAt > ACTIVE_CACHE_MS) {
      const rows = await this.prisma.order.findMany({ where: { status: 'ACTIVE' }, orderBy: { startsAt: 'asc' } });
      const map = new Map<number, Order[]>();
      for (const o of rows) {
        const list = map.get(o.groupId) ?? [];
        list.push(o);
        map.set(o.groupId, list);
      }
      this.activeCache = map;
      this.activeAt = Date.now();
    }
    return this.activeCache.get(groupId) ?? [];
  }

  /** Every running connection (for chat_member updates of channels). */
  async allActive(): Promise<Order[]> {
    await this.activeFor(-1);
    return [...(this.activeCache?.values() ?? [])].flat();
  }

  list(where: Prisma.OrderWhereInput, take = 10, skip = 0): Promise<Order[]> {
    return this.prisma.order.findMany({ where, orderBy: { id: 'desc' }, take, skip });
  }

  count(where: Prisma.OrderWhereInput): Promise<number> {
    return this.prisma.order.count({ where });
  }

  queue(groupId?: number): Promise<Order[]> {
    return this.prisma.order.findMany({
      where: { status: 'QUEUED', ...(groupId ? { groupId } : {}) },
      orderBy: [{ decidedAt: 'asc' }, { id: 'asc' }],
    });
  }

  /** Estimated start of a new order in this group (now, later, or null = no free slot at all). */
  async estimate(group: Pick<Group, 'id' | 'slots'>, now = new Date()): Promise<Date | null> {
    const [active, queued] = await Promise.all([
      this.prisma.order.findMany({ where: { groupId: group.id, status: 'ACTIVE' }, select: { endsAt: true } }),
      this.prisma.order.findMany({ where: { groupId: group.id, status: 'QUEUED' }, orderBy: [{ decidedAt: 'asc' }, { id: 'asc' }], select: { hours: true } }),
    ]);
    return estimateStart(
      group.slots,
      active.map((a) => a.endsAt),
      queued.map((q) => q.hours),
      now,
    );
  }

  /** Estimated start of one queued order (its place in the line). */
  async queuePosition(o: Order, now = new Date()): Promise<Date | null> {
    const group = await this.d.groups.get(o.groupId);
    if (!group) return null;
    const [active, before] = await Promise.all([
      this.prisma.order.findMany({ where: { groupId: o.groupId, status: 'ACTIVE' }, select: { endsAt: true } }),
      this.prisma.order.findMany({
        where: { groupId: o.groupId, status: 'QUEUED', id: { not: o.id }, decidedAt: { lte: o.decidedAt ?? now } },
        select: { hours: true },
      }),
    ]);
    return estimateStart(
      group.slots,
      active.map((a) => a.endsAt),
      before.map((q) => q.hours),
      now,
    );
  }

  async revenue(since?: Date): Promise<{ sum: number; count: number }> {
    const r = await this.prisma.order.aggregate({
      where: { status: { in: PAID }, manual: false, ...(since ? { decidedAt: { gte: since } } : {}) },
      _sum: { price: true },
      _count: { _all: true },
    });
    return { sum: r._sum.price ?? 0, count: r._count._all };
  }

  todayStart(now = new Date()): Date {
    return startOfDay(0, now);
  }

  // ───────────────────────── messages ─────────────────────────

  /** Message to the client. Never throws; a blocked bot is remembered. */
  private async tell(userId: bigint | number, text: string, kb?: InlineKeyboard): Promise<boolean> {
    try {
      await this.d.api.sendMessage(Number(userId), text, { ...HTML, reply_markup: kb });
      return true;
    } catch (err) {
      if (err instanceof GrammyError && err.error_code === 403) await this.d.users.markBlocked(userId).catch(() => undefined);
      return false;
    }
  }

  private async adminName(id: bigint | number | null): Promise<string> {
    if (id == null) return 'admin';
    const a = await this.d.admins.get(Number(id));
    if (a?.name) return a.name;
    const u = await this.d.users.find(Number(id));
    return u ? [u.firstName, u.lastName].filter(Boolean).join(' ') || 'admin' : 'admin';
  }

  private async caption(o: Order, now: Date, extra = ''): Promise<string> {
    const [group, client] = await Promise.all([this.d.groups.get(o.groupId), this.d.users.find(Number(o.userId))]);
    return adminOrderText(o, group ?? null, client, now) + extra;
  }

  // ───────────────────────── new order ─────────────────────────

  /** The client sent a receipt: the order goes to every admin with ✅ / ❌. */
  async createPaid(
    userId: number,
    input: { groupId: number; hours: number; price: number; channel: ChannelInfo },
    receipt: Receipt,
    now = new Date(),
  ): Promise<Order> {
    const order = await this.prisma.order.create({
      data: {
        userId: BigInt(userId),
        groupId: input.groupId,
        hours: input.hours,
        price: input.price,
        channelId: BigInt(input.channel.id),
        channelTitle: input.channel.title.slice(0, 255),
        channelUsername: input.channel.username,
        status: 'PENDING',
        receiptFileId: receipt.fileId,
        receiptKind: receipt.kind,
      },
    });
    await this.notifyNew(order, now);
    return order;
  }

  private async notifyNew(o: Order, now: Date): Promise<void> {
    const group = await this.d.groups.get(o.groupId);
    const same = await this.prisma.order.findFirst({ where: { groupId: o.groupId, channelId: o.channelId, status: 'ACTIVE' } });
    let when = '';
    if (same) when = `\n\n🔁 Bu kanal hozir ulangan — tasdiqlansa #${same.id} ulanishi ${fmtHours(o.hours)} ga uzayadi.`;
    else if (group) {
      const at = await this.estimate(group, now);
      when = at && at.getTime() <= now.getTime() ? '\n\n▶️ Tasdiqlansa — darhol ulanadi.' : `\n\n⏳ Joylar band — tasdiqlansa navbatga tushadi${at ? ` (taxminan ${formatMoment(at, now)})` : ''}.`;
    }
    const caption = `🆕 <b>Yangi buyurtma!</b>\n\n${await this.caption(o, now, when)}`;
    const kb = new InlineKeyboard().text('✅ Tasdiqlash', `a:o:${o.id}:ok`).text('❌ Rad etish', `a:o:${o.id}:no`);
    const notices: Notice[] = [];
    for (const id of await this.d.admins.ids()) {
      try {
        const opts = { caption, ...HTML, reply_markup: kb };
        const m =
          o.receiptKind === 'document'
            ? await this.d.api.sendDocument(id, o.receiptFileId!, opts)
            : await this.d.api.sendPhoto(id, o.receiptFileId!, opts);
        notices.push({ chat: id, msg: m.message_id });
      } catch (err) {
        this.d.logger.warn({ err: String(err), admin: id, order: o.id }, 'could not deliver an order to an admin');
      }
    }
    if (!notices.length) this.d.logger.error({ order: o.id }, 'no admin received the order (has any admin pressed /start?)');
    await this.prisma.order.update({ where: { id: o.id }, data: { notices: notices as unknown as Prisma.InputJsonValue } });
  }

  /** After a decision every admin's copy shows it, and the ✅/❌ buttons disappear. */
  private async refreshNotices(o: Order, line: string, now: Date): Promise<void> {
    const notices = (o.notices as unknown as Notice[]) ?? [];
    if (!notices.length) return;
    const caption = await this.caption(o, now, `\n\n${line}`);
    const kb = new InlineKeyboard().text('📋 Batafsil', `a:o:${o.id}`);
    for (const n of notices) {
      await this.d.api.editMessageCaption(n.chat, n.msg, { caption, ...HTML, reply_markup: kb }).catch(() => undefined);
    }
  }

  // ───────────────────────── decisions ─────────────────────────

  async approve(id: number, adminId: number, now = new Date()): Promise<Decision> {
    const o = await this.find(id);
    if (!o) return { ok: false, order: null };
    const placed = await this.mutex.run(`g${o.groupId}`, async () => {
      const claimed = await this.prisma.order.updateMany({
        where: { id, status: 'PENDING' },
        data: { status: 'QUEUED', decidedAt: now, decidedById: BigInt(adminId) },
      });
      return claimed.count ? this.place(id, now) : null;
    });
    if (!placed) return { ok: false, order: await this.find(id) };
    await this.afterPlaced(placed, now, 'approved');
    await this.refreshNotices(placed.order, `✅ Tasdiqladi: ${escapeHtml(await this.adminName(adminId))}`, now);
    return { ok: true, placed };
  }

  async reject(id: number, adminId: number, reason: string, now = new Date()): Promise<Order | null> {
    const r = await this.prisma.order.updateMany({
      where: { id, status: 'PENDING' },
      data: { status: 'REJECTED', decidedAt: now, decidedById: BigInt(adminId), rejectReason: reason.slice(0, 500) },
    });
    if (!r.count) return null;
    const o = (await this.find(id))!;
    await this.tell(
      o.userId,
      `❌ <b>Buyurtma #${o.id} rad etildi.</b>\n\n📝 Sabab: ${escapeHtml(reason)}\n\n` + 'Savolingiz bo‘lsa, «📞 Bog‘lanish» tugmasi orqali adminga yozing.',
    );
    await this.refreshNotices(o, `❌ Rad etdi: ${escapeHtml(await this.adminName(adminId))}`, now);
    return o;
  }

  /** An admin connects a channel without payment (his own channel, a bonus…). hours = 0 → no time limit. */
  async createManual(adminId: number, groupId: number, channel: ChannelInfo, hours: number, force: boolean, now = new Date()): Promise<Placed> {
    const o = await this.prisma.order.create({
      data: {
        userId: BigInt(adminId),
        groupId,
        hours,
        price: 0,
        channelId: BigInt(channel.id),
        channelTitle: channel.title.slice(0, 255),
        channelUsername: channel.username,
        status: 'QUEUED',
        manual: true,
        decidedAt: now,
        decidedById: BigInt(adminId),
      },
    });
    const placed = await this.mutex.run(`g${groupId}`, () => this.place(o.id, now, force));
    await this.afterPlaced(placed, now, 'manual');
    return placed;
  }

  // ───────────────────────── placing ─────────────────────────

  /**
   * A QUEUED order takes its place (call under the group's lock): the same channel already connected →
   * that connection gets longer; a free slot (or `force`) → connected now; otherwise it stays in the queue.
   */
  private async place(id: number, now: Date, force = false): Promise<Placed> {
    const o = (await this.find(id))!;
    const target = await this.prisma.order.findFirst({
      where: { groupId: o.groupId, channelId: o.channelId, status: 'ACTIVE', id: { not: o.id } },
    });
    if (target) {
      const endsAt = target.endsAt && o.hours > 0 ? new Date(target.endsAt.getTime() + o.hours * HOUR) : null;
      const [t2, o2] = await this.prisma.$transaction([
        this.prisma.order.update({
          where: { id: target.id },
          data: { extraHours: { increment: o.hours }, endsAt, remindedAt: null, ...(o.hours === 0 ? { hours: 0 } : {}) },
        }),
        this.prisma.order.update({ where: { id: o.id }, data: { status: 'MERGED', mergedIntoId: target.id } }),
      ]);
      this.invalidateActive();
      return { order: o2, outcome: 'merged', target: t2 };
    }
    const group = await this.prisma.group.findUnique({ where: { id: o.groupId } });
    const working = !!group && group.approved && !group.leftAt;
    const active = await this.prisma.order.count({ where: { groupId: o.groupId, status: 'ACTIVE' } });
    if (group && (force || (working && active < group.slots))) {
      return { order: await this.activate(o, now), outcome: 'active' };
    }
    return { order: o, outcome: 'queued' };
  }

  private async activate(o: Order, now: Date): Promise<Order> {
    const link = o.channelLink ?? (await this.d.channels.linkFor({ id: Number(o.channelId), username: o.channelUsername }, o.id));
    const a = await this.prisma.order.update({
      where: { id: o.id },
      data: {
        status: 'ACTIVE',
        startsAt: now,
        endsAt: o.hours > 0 ? new Date(now.getTime() + totalHours(o) * HOUR) : null,
        channelLink: link,
        remindedAt: null,
      },
    });
    this.invalidateActive();
    return a;
  }

  /** Messages after an order found its place. */
  private async afterPlaced(p: Placed, now: Date, how: 'approved' | 'queue' | 'manual'): Promise<void> {
    const o = p.order;
    const group = await this.d.groups.get(o.groupId);
    const gTitle = escapeHtml(group?.title ?? 'guruh');
    const shown = p.target && p.target.userId === o.userId ? p.target.id : o.id;
    const myOrder = new InlineKeyboard().text('📦 Buyurtmani ko‘rish', `u:o:${shown}`);

    if (p.outcome === 'merged' && p.target) {
      const t = p.target;
      if (!o.manual) {
        await this.tell(
          o.userId,
          `✅ <b>To‘lov tasdiqlandi — buyurtma #${o.id}.</b>\n\n` +
            `🔁 ${channelHtml(t)} ulanishi <b>${fmtHours(o.hours)}</b> ga uzaytirildi.\n` +
            (t.endsAt ? `⏹ Yangi uzilish vaqti: <b>${formatMoment(t.endsAt, now)}</b>` : '⏹ Muddatsiz'),
          myOrder,
        );
      }
      if (how === 'queue') {
        await this.d.notifier.all(`🔁 #${o.id} navbatdan #${t.id} ulanishiga qo‘shildi (+${fmtHours(o.hours)}).`, { silent: true });
      }
      return;
    }

    if (p.outcome === 'queued') {
      if (!o.manual) {
        const at = await this.queuePosition(o, now);
        await this.tell(
          o.userId,
          `✅ <b>To‘lov tasdiqlandi — buyurtma #${o.id}.</b>\n\n` +
            `⏳ Hozir «${gTitle}» guruhida bo‘sh joy yo‘q — buyurtmangiz <b>navbatga</b> qo‘yildi.\n` +
            (at ? `🕒 Taxminiy ulanish vaqti: <b>${formatMoment(at, now)}</b>\n` : '') +
            '\nJoy bo‘shashi bilan kanalingiz avtomatik ulanadi va sizga xabar beramiz. Muddat ulangan paytdan boshlab hisoblanadi.',
          myOrder,
        );
      }
      return;
    }

    // Connected.
    if (!o.manual) {
      await this.tell(
        o.userId,
        (how === 'queue' ? `▶️ <b>Navbatingiz keldi — buyurtma #${o.id}.</b>\n\n` : `✅ <b>To‘lov tasdiqlandi — buyurtma #${o.id}.</b>\n\n`) +
          `📣 ${channelHtml(o)} «${gTitle}» guruhiga majburiy obuna qilib ulandi.\n` +
          (o.endsAt ? `⏹ Uziladi: <b>${formatMoment(o.endsAt, now)}</b> (${durationText(o)})\n` : '') +
          '\n📈 Natijani «📦 Buyurtmalarim» bo‘limida kuzatib boring.',
        myOrder,
      );
    }
    if (how !== 'approved') {
      await this.d.notifier.all(
        `▶️ #${o.id} ${how === 'manual' ? 'qo‘lda ' : 'navbatdan '}ulandi: ${channelHtml(o)} → «${gTitle}»` +
          (o.endsAt ? `, uziladi ${formatMoment(o.endsAt, now)}` : ', muddatsiz'),
        { silent: true },
      );
    }
    await this.announce(o, group);
    if ((await this.d.channels.botRights(Number(o.channelId))) !== 'admin') await this.reportUncheckable(o, true);
  }

  private async announce(o: Order, group: Group | undefined): Promise<void> {
    if (!group?.announce || !group.approved || group.leftAt) return;
    const text = fill(await this.d.settings.text('announce_text'), { channel: escapeHtml(o.channelTitle) });
    const kb = o.channelLink ? new InlineKeyboard().url(`📢 ${o.channelTitle}`.slice(0, 60), o.channelLink) : undefined;
    try {
      const m = await this.d.api.sendMessage(Number(group.chatId), text, { ...HTML, reply_markup: kb });
      await this.prisma.order.update({ where: { id: o.id }, data: { announceMsgId: m.message_id } });
    } catch (err) {
      this.d.logger.warn({ err: String(err), group: group.id }, 'announcement failed');
    }
  }

  // ───────────────────────── admin actions ─────────────────────────

  /** ▶️ A queued order starts now, even if every slot is taken. */
  async startNow(id: number, now = new Date()): Promise<Placed | null> {
    const o = await this.find(id);
    if (!o || o.status !== 'QUEUED') return null;
    const placed = await this.mutex.run(`g${o.groupId}`, async () => {
      const fresh = await this.find(id);
      return fresh?.status === 'QUEUED' ? this.place(id, now, true) : null;
    });
    if (placed) await this.afterPlaced(placed, now, 'queue');
    return placed;
  }

  /** ⏹ Disconnect before the time is over. */
  async stop(id: number, now = new Date()): Promise<Order | null> {
    const o = await this.find(id);
    if (!o) return null;
    const ok = await this.mutex.run(`g${o.groupId}`, async () => {
      const r = await this.prisma.order.updateMany({ where: { id, status: 'ACTIVE' }, data: { status: 'STOPPED', finishedAt: now } });
      this.invalidateActive();
      return r.count > 0;
    });
    if (!ok) return null;
    const done = (await this.find(id))!;
    await this.afterFinished(done);
    await this.fillGroup(o.groupId, now);
    return done;
  }

  /** 🗑 Remove from the queue (the money is returned by the admin, outside the bot). */
  async cancelQueued(id: number, now = new Date()): Promise<Order | null> {
    const r = await this.prisma.order.updateMany({ where: { id, status: 'QUEUED' }, data: { status: 'CANCELLED', finishedAt: now } });
    if (!r.count) return null;
    const o = (await this.find(id))!;
    if (!o.manual) {
      await this.tell(
        o.userId,
        `🚫 <b>Navbatdagi buyurtma #${o.id} bekor qilindi.</b>\n\nTo‘lov masalasi bo‘yicha admin siz bilan bog‘lanadi. Savol bo‘lsa — «📞 Bog‘lanish».`,
      );
    }
    return o;
  }

  /** ➕ Extra time for a running connection (compensation, bonus). */
  async addHours(id: number, hours: number, now = new Date()): Promise<Order | null> {
    const o = await this.find(id);
    if (!o || o.status !== 'ACTIVE' || !o.endsAt) return null;
    const updated = await this.mutex.run(`g${o.groupId}`, async () => {
      const cur = await this.find(id);
      if (cur?.status !== 'ACTIVE' || !cur.endsAt) return null;
      return this.prisma.order.update({
        where: { id },
        data: { endsAt: new Date(cur.endsAt.getTime() + hours * HOUR), extraHours: { increment: hours }, remindedAt: null },
      });
    });
    if (!updated) return null;
    this.invalidateActive();
    if (!updated.manual) {
      await this.tell(
        updated.userId,
        `🎁 <b>#${updated.id}</b> ulanishingizga <b>+${fmtHours(hours)}</b> qo‘shildi.\n⏹ Yangi uzilish vaqti: <b>${formatMoment(updated.endsAt!, now)}</b>`,
      );
    }
    return updated;
  }

  // ───────────────────────── scheduler ─────────────────────────

  /** Disconnects every connection whose time is over. */
  async expireDue(now = new Date()): Promise<number> {
    const due = await this.prisma.order.findMany({ where: { status: 'ACTIVE', endsAt: { lte: now } } });
    let n = 0;
    for (const o of due) {
      const ok = await this.mutex.run(`g${o.groupId}`, async () => {
        const r = await this.prisma.order.updateMany({ where: { id: o.id, status: 'ACTIVE', endsAt: { lte: now } }, data: { status: 'DONE', finishedAt: now } });
        this.invalidateActive();
        return r.count > 0;
      });
      if (!ok) continue;
      n++;
      await this.afterFinished((await this.find(o.id))!);
    }
    return n;
  }

  /** Moves queued orders into free slots (and into already connected channels). */
  async fillQueues(now = new Date()): Promise<void> {
    const groups = await this.prisma.order.groupBy({ by: ['groupId'], where: { status: 'QUEUED' } });
    for (const g of groups) await this.fillGroup(g.groupId, now);
  }

  async fillGroup(groupId: number, now = new Date()): Promise<void> {
    const placed = await this.mutex.run(`g${groupId}`, async () => {
      const out: Placed[] = [];
      for (const q of await this.queue(groupId)) {
        const p = await this.place(q.id, now);
        if (p.outcome !== 'queued') out.push(p);
      }
      return out;
    });
    for (const p of placed) await this.afterPlaced(p, now, 'queue');
  }

  /** «⏰ N left — extend?» once per connection end. */
  async remindDue(now = new Date()): Promise<number> {
    const soon = await this.prisma.order.findMany({
      where: { status: 'ACTIVE', remindedAt: null, endsAt: { gt: now, lte: new Date(now.getTime() + 60 * MINUTE) } },
    });
    let n = 0;
    for (const o of soon) {
      const left = o.endsAt!.getTime() - now.getTime();
      if (left > remindBefore(totalHours(o))) continue;
      await this.prisma.order.update({ where: { id: o.id }, data: { remindedAt: now } });
      if (o.manual) continue;
      n++;
      await this.tell(
        o.userId,
        `⏰ <b>#${o.id}</b>: ${channelHtml(o)} ulanishi tugashiga <b>${formatLeft(left)}</b> qoldi ` +
          `(${formatMoment(o.endsAt!, now)} da uziladi).\n\n` +
          'Uzaytirmoqchimisiz? Tarifni tanlab to‘lov qiling — muddat to‘xtamasdan davom etadi.',
        new InlineKeyboard().text('🔁 Uzaytirish', `u:ext:${o.id}`),
      );
    }
    return n;
  }

  private async afterFinished(o: Order): Promise<void> {
    const stats = await this.d.prompts.stats(o.id);
    this.d.prompts.drop(o.id);
    const group = await this.d.groups.get(o.groupId);
    if (o.announceMsgId && group) await this.d.cleanup.deleteNow(group.chatId, o.announceMsgId);
    const gTitle = escapeHtml(group?.title ?? 'guruh');
    const result = `📈 <b>Natija</b>\n👀 Obuna so‘ralgan a’zolar: <b>${num(stats.prompted)}</b>\n✅ Obuna bo‘lganlar: <b>${num(stats.subscribed)}</b>`;
    if (!o.manual) {
      await this.tell(
        o.userId,
        (o.status === 'STOPPED' ? `⏹ <b>Ulanish admin tomonidan to‘xtatildi — #${o.id}</b>\n\n` : `🏁 <b>Ulanish yakunlandi — #${o.id}</b>\n\n`) +
          `📣 ${channelHtml(o)} «${gTitle}» guruhidan uzildi.\n\n${result}\n\nYana ulash uchun 👇`,
        new InlineKeyboard().text('🔁 Yana ulash', `u:ext:${o.id}`),
      );
    }
    if (o.status === 'DONE') {
      await this.d.notifier.all(
        `🏁 #${o.id} ${channelHtml(o)} — vaqti tugadi, «${gTitle}» guruhidan uzildi.\n📈 ${num(stats.prompted)} kishiga so‘raldi · ${num(stats.subscribed)} obuna bo‘ldi`,
        { silent: true },
      );
    }
  }

  /**
   * The bot cannot see the channel's subscribers (not an admin there, channel deleted). Members are let
   * through rather than blocked; the client and the admins are told (at most every 2 hours).
   */
  async reportUncheckable(o: Order, force = false): Promise<void> {
    const last = this.uncheckable.get(o.id) ?? 0;
    if (!force && Date.now() - last < UNCHECKABLE_EVERY_MS) return;
    this.uncheckable.set(o.id, Date.now());
    const why = '⚠️ Bot kanalda admin emas — guruh a’zolarining obunasini tekshira olmaydi, ular obuna bo‘lmasdan yozishi mumkin.';
    if (!o.manual) {
      await this.tell(
        o.userId,
        `${why}\n\n📣 Kanal: ${channelHtml(o)} (#${o.id})\n\n👉 Botni kanalingizga <b>admin</b> qilib qo‘shing — tekshiruv avtomatik tiklanadi.`,
      );
    }
    await this.d.notifier.all(`${why}\n\n📣 ${channelHtml(o)} · buyurtma #${o.id}`, { topic: `uncheckable:${o.id}`, everyMs: UNCHECKABLE_EVERY_MS });
  }
}

/** One line for admin lists: "#12 · @kanal · 6 soat · 25 000". */
export function orderLine(o: Order): string {
  return `#${o.id} · ${channelShort(o, 22)} · ${fmtHours(o.hours)}${o.manual ? ' · 🎁' : ` · ${money(o.price).replace(' so‘m', '')}`}`;
}

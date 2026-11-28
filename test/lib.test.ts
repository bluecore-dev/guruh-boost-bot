import { describe, expect, it } from 'vitest';
import { fmtCard, fmtHours, parseAmount } from '../src/lib/format';
import { KeyedMutex } from '../src/lib/mutex';
import { HOUR, MINUTE, formatLeft, formatMoment } from '../src/lib/time';
import { parseChannelRef } from '../src/services/channels';
import { estimateStart, remindBefore } from '../src/services/orders';

const now = new Date('2026-11-27T10:00:00+05:00');
const at = (h: number) => new Date(now.getTime() + h * HOUR);

describe('estimateStart', () => {
  it('free slot → now', () => {
    expect(estimateStart(1, [], [], now)).toEqual(now);
    expect(estimateStart(2, [at(3)], [], now)).toEqual(now);
  });

  it('full → when the first connection ends', () => {
    expect(estimateStart(1, [at(3)], [], now)).toEqual(at(3));
    expect(estimateStart(2, [at(5), at(2)], [], now)).toEqual(at(2));
  });

  it('queue goes first', () => {
    // one slot ends in 3 h, a 6 h order waits → new one starts in 9 h
    expect(estimateStart(1, [at(3)], [6], now)).toEqual(at(9));
    // two slots: ends at 2 and 5; queued 6 h takes the 2 h slot (→ 8 h); next free = 5 h
    expect(estimateStart(2, [at(2), at(5)], [6], now)).toEqual(at(5));
  });

  it('connections above the limit (forced) delay the next free slot', () => {
    // slots 1 but 2 active (ends 2 and 4): a slot frees only when both are gone → 4 h
    expect(estimateStart(1, [at(2), at(4)], [], now)).toEqual(at(4));
  });

  it('slots held forever → null', () => {
    expect(estimateStart(1, [null], [], now)).toBeNull();
    expect(estimateStart(1, [at(1)], [0], now)).toBeNull();
    expect(estimateStart(0, [], [], now)).toBeNull();
  });
});

describe('parseChannelRef', () => {
  it('links and usernames', () => {
    expect(parseChannelRef('@ali_channel')).toBe('ali_channel');
    expect(parseChannelRef('https://t.me/ali_channel')).toBe('ali_channel');
    expect(parseChannelRef('t.me/ali_channel/125')).toBe('ali_channel');
    expect(parseChannelRef('ali_channel')).toBe('ali_channel');
  });
  it('private links', () => {
    expect(parseChannelRef('https://t.me/+AbCdEf123')).toBe('private');
    expect(parseChannelRef('t.me/joinchat/AbCdEf')).toBe('private');
  });
  it('garbage', () => {
    expect(parseChannelRef('salom qalesiz')).toBeNull();
    expect(parseChannelRef('12')).toBeNull();
  });
});

describe('format', () => {
  it('hours', () => {
    expect(fmtHours(6)).toBe('6 soat');
    expect(fmtHours(24)).toBe('24 soat');
    expect(fmtHours(48)).toBe('2 kun');
    expect(fmtHours(0)).toBe('muddatsiz');
  });
  it('amounts', () => {
    expect(parseAmount('25000')).toBe(25000);
    expect(parseAmount('25 000')).toBe(25000);
    expect(parseAmount('25.000 so‘m')).toBe(25000);
    expect(parseAmount('25k')).toBe(25000);
    expect(parseAmount('abc')).toBeNull();
  });
  it('card', () => {
    expect(fmtCard('8600123412345678')).toBe('8600 1234 1234 5678');
  });
  it('time left', () => {
    expect(formatLeft(3 * HOUR + 20 * MINUTE)).toBe('3 soat 20 daqiqa');
    expect(formatLeft(50_000)).toBe('1 daqiqa');
    expect(formatLeft(26 * HOUR)).toBe('1 kun 2 soat');
  });
  it('moments in Tashkent time', () => {
    expect(formatMoment(new Date('2026-11-27T18:30:00+05:00'), now)).toBe('bugun 18:30');
    expect(formatMoment(new Date('2026-11-28T09:15:00+05:00'), now)).toBe('ertaga 09:15');
    expect(formatMoment(new Date('2026-11-30T09:15:00+05:00'), now)).toBe('30.11 09:15');
  });
  it('reminder lead time', () => {
    expect(remindBefore(24)).toBe(60 * MINUTE);
    expect(remindBefore(3)).toBe(30 * MINUTE);
    expect(remindBefore(1)).toBe(10 * MINUTE);
  });
});

describe('KeyedMutex', () => {
  it('runs one at a time per key', async () => {
    const m = new KeyedMutex();
    const log: string[] = [];
    const job = (name: string, ms: number) =>
      m.run('g1', async () => {
        log.push(`${name}+`);
        await new Promise((r) => setTimeout(r, ms));
        log.push(`${name}-`);
      });
    await Promise.all([job('a', 20), job('b', 1), job('c', 1)]);
    expect(log).toEqual(['a+', 'a-', 'b+', 'b-', 'c+', 'c-']);
  });
  it('a failing job does not block the next', async () => {
    const m = new KeyedMutex();
    await expect(m.run('k', async () => Promise.reject(new Error('x')))).rejects.toThrow('x');
    await expect(m.run('k', async () => 5)).resolves.toBe(5);
  });
});

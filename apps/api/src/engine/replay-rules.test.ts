import { describe, expect, it } from 'vitest';
import { etDateTimeToUtcMs, getUsSessionsBetween, type OrderSide } from '@invest/shared';
import { barIntervalFor, coversSessions } from './catch-up.js';
import { evaluateBar, type BarOrder } from './replay-rules.js';

const bar = (open: number, high: number, low: number, close: number) => ({
  time: 0,
  open,
  high,
  low,
  close,
  volume: 0,
});

const order = (type: BarOrder['type'], side: OrderSide, prices: Partial<BarOrder> = {}) => ({
  type,
  side,
  limitPrice: null,
  stopPrice: null,
  armed: false,
  ...prices,
});

const price = (o: BarOrder, b: ReturnType<typeof bar>) => evaluateBar(o, b).price;

describe('evaluateBar', () => {
  it('fills a market order at the open', () => {
    expect(price(order('MARKET', 'BUY'), bar(101, 105, 99, 103))).toBe(101);
  });

  it('fills a limit order at the limit, or better at the open after a gap', () => {
    const buy = order('LIMIT', 'BUY', { limitPrice: 100 });
    expect(price(buy, bar(103, 104, 99, 102))).toBe(100);
    expect(price(buy, bar(95, 97, 94, 96))).toBe(95);
    expect(price(buy, bar(103, 104, 101, 102))).toBeNull();
    const sell = order('LIMIT', 'SELL', { limitPrice: 100 });
    expect(price(sell, bar(98, 101, 97, 99))).toBe(100);
    expect(price(sell, bar(105, 106, 104, 105))).toBe(105);
  });

  it('fills a stop order at the stop, or worse at the open after a gap', () => {
    const sell = order('STOP', 'SELL', { stopPrice: 100 });
    expect(price(sell, bar(104, 105, 98, 101))).toBe(100);
    expect(price(sell, bar(90, 92, 88, 91))).toBe(90);
    expect(price(sell, bar(104, 105, 101, 102))).toBeNull();
    const buy = order('STOP', 'BUY', { stopPrice: 100 });
    expect(price(buy, bar(96, 101, 95, 99))).toBe(100);
    expect(price(buy, bar(110, 112, 109, 111))).toBe(110);
  });

  it('fills a stop-limit only when the order of prices inside the bar is certain', () => {
    const generous = order('STOP_LIMIT', 'BUY', { stopPrice: 100, limitPrice: 102 });
    expect(price(generous, bar(98, 103, 97, 99))).toBe(100);

    // The limit is below the stop: a low before the stop was touched proves nothing
    const strict = order('STOP_LIMIT', 'BUY', { stopPrice: 100, limitPrice: 98 });
    expect(evaluateBar(strict, bar(99, 101, 97, 99))).toMatchObject({ price: null, armed: true });
    expect(price(strict, bar(99, 101, 97, 97.5))).toBe(98);
    expect(price({ ...strict, armed: true }, bar(99, 99, 97, 98.5))).toBe(98);
  });
});

describe('gap helpers', () => {
  const friday = etDateTimeToUtcMs(2026, 12, 11, 15, 0, 0);
  const monday = etDateTimeToUtcMs(2026, 12, 14, 10, 30, 0);

  it('counts only trading time across a weekend', () => {
    const sessions = getUsSessionsBetween(friday, monday);
    expect(sessions.map((s) => (s.closeAt - s.openAt) / 60_000)).toEqual([60, 60]);
  });

  it('asks for bars in every session of the gap', () => {
    const mondayBar = etDateTimeToUtcMs(2026, 12, 14, 9, 30, 0);
    expect(coversSessions([friday, mondayBar], friday, monday + 60_000 * 5)).toBe(true);
    expect(coversSessions([mondayBar], friday, monday + 60_000 * 5)).toBe(false);
  });

  it('uses coarser bars for older gaps', () => {
    const day = 86_400_000;
    expect([1, 40, 100].map((d) => barIntervalFor(d * day)[0])).toEqual(['1m', '5m', '1h']);
  });
});

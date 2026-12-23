import { afterEach, describe, expect, it } from 'vitest';
import {
  APP_ERROR_CODES,
  etDateTimeToUtcMs,
  getUsSessionsBetween,
  type Candle,
  type CurrencyCode,
  type Quote,
} from '@invest/shared';
import { buildApp, type BuiltApp } from '../app.js';
import type { BarInterval, MarketDataProvider } from '../providers/market-data.interface.js';

const MINUTE = 60_000;
const monday = (hour: number, minute = 0) => etDateTimeToUtcMs(2026, 12, 14, hour, minute, 0);
const SUNDAY_EVENING = etDateTimeToUtcMs(2026, 12, 13, 18, 0, 0);

/** One-minute bars for every regular session, flat unless a minute is overridden. */
class HistoryMarketData implements MarketDataProvider {
  public price = 100;
  public fx = 4;
  public quoteTime = 0;
  public moves = new Map<string, Map<number, Partial<Candle>>>();
  public splits: number[] = [];
  public failures = 0;
  private release: (() => void) | null = null;
  private gate: Promise<void> | null = null;

  /** Keeps history requests waiting until the returned function is called. */
  hold() {
    this.gate = new Promise((resolve) => (this.release = resolve));
    return () => this.release?.();
  }

  move(symbol: string, atMs: number, candle: Partial<Candle>) {
    const moves = this.moves.get(symbol) ?? new Map();
    this.moves.set(symbol, moves.set(atMs, candle));
  }

  async getBars(symbol: string, _interval: BarInterval, fromMs: number, toMs: number) {
    await this.gate;
    if (this.failures > 0) {
      this.failures -= 1;
      throw new Error('network down');
    }
    const flat = symbol.endsWith('=X') ? this.fx : this.price;
    const bars: Candle[] = [];
    for (const session of getUsSessionsBetween(fromMs, toMs)) {
      for (let t = Math.ceil(session.openAt / MINUTE) * MINUTE; t < session.closeAt; t += MINUTE) {
        const base = { open: flat, high: flat, low: flat, close: flat };
        bars.push({ time: t / 1000, volume: 0, ...base, ...this.moves.get(symbol)?.get(t) });
      }
    }
    return { bars, splits: this.splits };
  }

  async getQuote(symbol: string): Promise<Quote> {
    return {
      symbol,
      price: this.price,
      currency: 'USD',
      previousClose: this.price,
      change: 0,
      changePercent: 0,
      quoteTimestamp: this.quoteTime,
      receivedAt: this.quoteTime,
      source: 'finnhub_ws',
      isLive: true,
    };
  }

  async getCandles() {
    return [];
  }

  async searchSymbols() {
    return [];
  }

  async getFxRate(from: CurrencyCode, to: CurrencyCode) {
    return { from, to, rate: from === to ? 1 : this.fx, timestamp: this.quoteTime, source: 'test' };
  }
}

async function statuses(get: (path: string) => Promise<unknown>) {
  const orders = (await get('orders')) as { symbol: string; status: string }[];
  return Object.fromEntries(orders.map((o) => [o.symbol, o.status]));
}

describe('catching up after the app was not running', () => {
  let ctx: BuiltApp | null = null;

  afterEach(async () => {
    await ctx?.app.close();
    ctx = null;
  });

  async function setup() {
    const clock = { now: SUNDAY_EVENING };
    const market = new HistoryMarketData();
    ctx = await buildApp({
      databasePath: ':memory:',
      marketData: market,
      nowProvider: () => clock.now,
      catchUpRetryDelaysMs: [1],
    });
    const app = ctx.app;

    const place = async (order: Record<string, unknown>, portfolioId = 'default-portfolio') => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/orders',
        payload: {
          portfolioId,
          symbol: 'XYZ',
          side: 'BUY',
          type: 'MARKET',
          quantity: 10,
          ...order,
        },
      });
      return { status: res.statusCode, body: res.json() };
    };
    const get = async (path: string, portfolioId = 'default-portfolio') =>
      (await app.inject(`/api/portfolios/${portfolioId}/${path}`)).json();
    /** Opens the app again at the given time and waits for the replay. */
    const reopen = async (at: number) => {
      clock.now = at;
      market.quoteTime = at;
      await app.inject({ method: 'POST', url: '/api/engine/tick' });
      await ctx!.orderEngine.catchUp.whenIdle();
    };
    return { app, clock, market, place, get, reopen };
  }

  it('fills an overnight market order at the opening price although started hours later', async () => {
    const { market, place, get, reopen } = await setup();
    await place({});
    market.move('XYZ', monday(9, 30), { open: 90 });

    await reopen(monday(12, 30));

    const [trade] = await get('trades');
    expect(trade).toMatchObject({
      executionPrice: 90,
      dataSource: 'yahoo_replay',
      executedAt: new Date(monday(9, 30)).toISOString(),
    });
  });

  it('fills a limit order at its limit even though the price has moved back since', async () => {
    const { market, place, get, reopen } = await setup();
    await place({ type: 'LIMIT', limitPrice: 95 });
    market.move('XYZ', monday(10, 15), { low: 94 });

    await reopen(monday(12, 30));

    expect((await get('trades'))[0]).toMatchObject({ executionPrice: 95 });
  });

  it('gives the cash to whichever order would have filled first', async () => {
    const { market, clock, place, get, reopen } = await setup();
    await place({ type: 'STOP', stopPrice: 110, quantity: 40 });
    clock.now += MINUTE;
    // Placed later, but its price is reached earlier
    await place({ symbol: 'ABC', type: 'STOP', stopPrice: 120, quantity: 40 });
    // Both gap far above their stops, so the cash suffices for one of them only
    market.move('ABC', monday(9, 45), { open: 150, high: 150 });
    market.move('XYZ', monday(11, 0), { open: 150, high: 150 });

    await reopen(monday(12, 30));

    expect(await statuses(get)).toEqual({ ABC: 'FILLED', XYZ: 'REJECTED' });
  });

  it('uses the exchange rate from the time of the fill', async () => {
    const { app, market, place, get, reopen } = await setup();
    const portfolio = (
      await app.inject({
        method: 'POST',
        url: '/api/portfolios',
        payload: { name: 'PLN', baseCurrency: 'PLN', initialCash: 10_000 },
      })
    ).json();
    await place({}, portfolio.id);
    market.move('USDPLN=X', monday(9, 30), { open: 5 });

    await reopen(monday(12, 30));

    expect((await get('trades', portfolio.id))[0].fxRateToBase).toBe(5);
  });

  it('expires a day order only after looking at the whole session', async () => {
    const { market, place, get, reopen } = await setup();
    await place({ type: 'LIMIT', limitPrice: 95 });
    await place({ symbol: 'ABC', type: 'LIMIT', limitPrice: 95 });
    market.move('XYZ', monday(15, 59), { low: 95 });

    await reopen(etDateTimeToUtcMs(2026, 12, 15, 8, 0, 0));

    expect(await statuses(get)).toEqual({ XYZ: 'FILLED', ABC: 'EXPIRED' });
  });

  it('does not fill a second time when checked again', async () => {
    const { place, get, reopen } = await setup();
    await place({});
    await reopen(monday(12, 30));
    await reopen(monday(13, 30));
    expect(await get('trades')).toHaveLength(1);
  });

  it('locks the portfolio while checking', async () => {
    const { app, clock, market, place, get } = await setup();
    const { body } = await place({ type: 'LIMIT', limitPrice: 95 });
    const release = market.hold();
    clock.now = monday(12, 30);

    expect((await get('orders'))[0].replay).toBe('catching_up');
    const cancel = await app.inject({ method: 'POST', url: `/api/orders/${body.order.id}/cancel` });
    expect(cancel.statusCode).toBe(409);
    expect(cancel.json().code).toBe(APP_ERROR_CODES.ORDER_CATCHING_UP);
    expect((await place({})).status).toBe(409);
    const remove = await app.inject({ method: 'DELETE', url: '/api/portfolios/default-portfolio' });
    expect(remove.statusCode).toBe(409);
    const view = await app.inject({
      method: 'PATCH',
      url: '/api/settings',
      payload: { uiMode: 'pro' },
    });
    expect(view.statusCode).toBe(200);
    const rules = await app.inject({
      method: 'PATCH',
      url: '/api/settings',
      payload: { enableCommissions: true },
    });
    expect(rules.statusCode).toBe(409);

    release();
    await ctx!.orderEngine.catchUp.whenIdle();
    expect((await get('orders'))[0].replay).toBeNull();
  });

  it('asks the user when history cannot be loaded, and can try again', async () => {
    const { app, market, place, get, reopen } = await setup();
    const { body } = await place({});
    market.move('XYZ', monday(9, 30), { open: 90 });
    market.failures = 2;

    await reopen(monday(12, 30));

    expect((await get('orders'))[0]).toMatchObject({
      status: 'PENDING',
      replay: 'needs_review',
      replayIssue: 'DATA_UNAVAILABLE',
    });
    // Never filled at the current price while waiting for the decision
    await reopen(monday(12, 31));
    expect(await get('trades')).toHaveLength(0);

    await app.inject({ method: 'POST', url: `/api/orders/${body.order.id}/retry-check` });
    await ctx!.orderEngine.catchUp.whenIdle();
    expect((await get('trades'))[0].executionPrice).toBe(90);
  });

  it('can ignore the gap on request and trade at the current price', async () => {
    const { app, market, place, get, reopen } = await setup();
    const { body } = await place({ timeInForce: 'GTC' });
    market.failures = 2;
    await reopen(monday(12, 30));

    await app.inject({ method: 'POST', url: `/api/orders/${body.order.id}/skip-gap` });

    expect((await get('trades'))[0]).toMatchObject({ executionPrice: 100 });
  });

  it('leaves an order to the user after a stock split', async () => {
    const { market, place, get, reopen } = await setup();
    await place({});
    market.splits = [monday(9, 30)];

    await reopen(monday(12, 30));

    expect((await get('orders'))[0].replayIssue).toBe('SPLIT');
    expect(await get('trades')).toHaveLength(0);
  });
});

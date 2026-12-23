import { afterEach, describe, expect, it } from 'vitest';
import { APP_ERROR_CODES, etDateTimeToUtcMs, type Quote } from '@invest/shared';
import { buildApp, type BuiltApp } from '../app.js';
import type { MarketDataProvider } from '../providers/market-data.interface.js';

interface TestClock {
  nowMs: number;
}

class ControllableMarketData implements MarketDataProvider {
  public quotes = new Map<string, Quote>();
  public fxRates = new Map<string, number>([['USD_PLN', 4.0]]);

  public setQuote(
    symbol: string,
    price: number,
    quoteTimestamp: number,
    source: Quote['source'] = 'finnhub_ws',
  ) {
    this.quotes.set(symbol.toUpperCase(), {
      symbol: symbol.toUpperCase(),
      price,
      currency: 'USD',
      previousClose: price,
      change: 0,
      changePercent: 0,
      quoteTimestamp,
      receivedAt: quoteTimestamp,
      source,
      isLive: source === 'finnhub_ws' || source === 'finnhub_rest',
    });
  }

  public async getQuote(symbol: string) {
    return this.quotes.get(symbol.toUpperCase()) ?? null;
  }

  public async getCandles() {
    return [];
  }

  public async searchSymbols() {
    return [];
  }

  public async getFxRate(from: 'USD' | 'PLN' | 'EUR' | 'GBP', to: 'USD' | 'PLN' | 'EUR' | 'GBP') {
    if (from === to) {
      return { from, to, rate: 1, timestamp: Date.now(), source: 'identity' };
    }
    const rate = this.fxRates.get(`${from}_${to}`);
    if (!rate) return null;
    return { from, to, rate, timestamp: Date.now(), source: 'yahoo' };
  }
}

describe('Order Matching Engine & Anti-Stale-Price Guard', () => {
  let ctx: BuiltApp | null = null;

  afterEach(async () => {
    if (ctx) {
      await ctx.app.close();
      ctx = null;
    }
  });

  async function setup(initialTimeMs: number) {
    const clock: TestClock = { nowMs: initialTimeMs };
    const market = new ControllableMarketData();
    ctx = await buildApp({
      databasePath: ':memory:',
      marketData: market,
      nowProvider: () => clock.nowMs,
      maxQuoteAgeMs: 60_000,
      logger: false,
    });
    return { ctx, clock, market };
  }

  it('prevents weekend sell from executing on stale Friday $150 price and fills at Monday $90 gap-down', async () => {
    // 1. Friday 15:50 ET: buy 10 shares of XYZ at $150
    const fridayAfternoon = etDateTimeToUtcMs(2026, 12, 11, 15, 50, 0);
    const { ctx: appCtx, clock, market } = await setup(fridayAfternoon);
    market.setQuote('XYZ', 150, fridayAfternoon - 1000);

    const buyRes = await appCtx.app.inject({
      method: 'POST',
      url: '/api/orders',
      payload: {
        portfolioId: 'default-portfolio',
        symbol: 'XYZ',
        side: 'BUY',
        type: 'MARKET',
        quantity: 10,
      },
    });
    expect(buyRes.statusCode).toBe(201);
    expect(buyRes.json().filled).toBe(true);
    expect(buyRes.json().trade.executionPrice).toBe(150);

    // 2. Sunday 15:00 ET: user decides to sell 10 shares while market is closed
    // Last quote on market is still Friday 15:59:55 ET at $150
    const fridayClose = etDateTimeToUtcMs(2026, 12, 11, 15, 59, 55);
    market.setQuote('XYZ', 150, fridayClose);
    clock.nowMs = etDateTimeToUtcMs(2026, 12, 13, 15, 0, 0);

    const sellRes = await appCtx.app.inject({
      method: 'POST',
      url: '/api/orders',
      payload: {
        portfolioId: 'default-portfolio',
        symbol: 'XYZ',
        side: 'SELL',
        type: 'MARKET',
        quantity: 10,
      },
    });
    expect(sellRes.statusCode).toBe(201);
    expect(sellRes.json().filled).toBe(false);
    expect(sellRes.json().order.status).toBe('PENDING');
    expect(sellRes.json().guardReason).toBe(APP_ERROR_CODES.MARKET_CLOSED);

    // 3. Monday 09:30:05 ET: market opens, BUT feed still holds stale Friday $150 close
    clock.nowMs = etDateTimeToUtcMs(2026, 12, 14, 9, 30, 5);
    const staleTick = await appCtx.app.inject({ method: 'POST', url: '/api/engine/tick' });
    expect(staleTick.json()).toEqual({ checked: 1, filled: 0 });

    const ordersAfterStale = await appCtx.app.inject({
      method: 'GET',
      url: '/api/portfolios/default-portfolio/orders',
    });
    expect(ordersAfterStale.json()[0].status).toBe('PENDING');

    // 4. Monday 09:30:06 ET: real Monday opening print arrives at $90
    const mondayPrintTs = etDateTimeToUtcMs(2026, 12, 14, 9, 30, 6);
    clock.nowMs = mondayPrintTs + 500;
    market.setQuote('XYZ', 90, mondayPrintTs);

    const freshTick = await appCtx.app.inject({ method: 'POST', url: '/api/engine/tick' });
    expect(freshTick.json()).toEqual({ checked: 1, filled: 1 });

    // Verify trade executed at $90 with -$600 realized loss (NOT at stale $150!)
    const tradesRes = await appCtx.app.inject({
      method: 'GET',
      url: '/api/portfolios/default-portfolio/trades',
    });
    const sellTrade = tradesRes.json()[0];
    expect(sellTrade.side).toBe('SELL');
    expect(sellTrade.executionPrice).toBe(90);
    expect(sellTrade.realizedPnlBase).toBe(-600);
    expect(sellTrade.quoteTimestamp).toBe(mondayPrintTs);

    // Portfolio cash should be 10,000 - 1,500 + 900 = 9,400 USD
    const summaryRes = await appCtx.app.inject({
      method: 'GET',
      url: '/api/portfolios/default-portfolio/summary',
    });
    expect(summaryRes.json().cashBalance).toBe(9400);
    expect(summaryRes.json().totalReturnBase).toBe(-600);
  });

  it('queues a LIMIT BUY order until price drops to or below limitPrice', async () => {
    const mondayMorning = etDateTimeToUtcMs(2026, 12, 14, 10, 0, 0);
    const { ctx: appCtx, clock, market } = await setup(mondayMorning);
    market.setQuote('AAPL', 190, mondayMorning - 1000);

    const placeRes = await appCtx.app.inject({
      method: 'POST',
      url: '/api/orders',
      payload: {
        portfolioId: 'default-portfolio',
        symbol: 'AAPL',
        side: 'BUY',
        type: 'LIMIT',
        quantity: 5,
        limitPrice: 180,
      },
    });
    expect(placeRes.statusCode).toBe(201);
    expect(placeRes.json().filled).toBe(false);
    expect(placeRes.json().order.status).toBe('OPEN');

    // Price drops to $179 -> fills at $179
    clock.nowMs += 10_000;
    market.setQuote('AAPL', 179, clock.nowMs - 500);
    const tick = await appCtx.app.inject({ method: 'POST', url: '/api/engine/tick' });
    expect(tick.json()).toEqual({ checked: 1, filled: 1 });

    const positionsRes = await appCtx.app.inject({
      method: 'GET',
      url: '/api/portfolios/default-portfolio/positions',
    });
    expect(positionsRes.json()).toHaveLength(1);
    expect(positionsRes.json()[0].avgEntryPrice).toBe(179);
  });

  it('executes multi-currency PLN portfolio buy/sell with FX spread, commission, and P&L', async () => {
    const mondayMorning = etDateTimeToUtcMs(2026, 12, 14, 11, 0, 0);
    const { ctx: appCtx, clock, market } = await setup(mondayMorning);

    // Enable 0.5% FX spread and 10 PLN flat commission
    await appCtx.app.inject({
      method: 'PATCH',
      url: '/api/settings',
      payload: {
        fxSpreadPercent: 0.5,
        enableCommissions: true,
        commissionFlatBase: 10,
      },
    });

    const plnPortfolioRes = await appCtx.app.inject({
      method: 'POST',
      url: '/api/portfolios',
      payload: { name: 'PLN Portfolio', baseCurrency: 'PLN', initialCash: 10000 },
    });
    const portfolioId = plnPortfolioRes.json().id;

    // Buy 10 shares at $100 with USD/PLN = 4.00
    // Mid = 4000 PLN, FX fee = 20 PLN, commission = 10 PLN => cash = 5970 PLN
    market.setQuote('MSFT', 100, mondayMorning - 1000);
    market.fxRates.set('USD_PLN', 4.0);

    const buyRes = await appCtx.app.inject({
      method: 'POST',
      url: '/api/orders',
      payload: { portfolioId, symbol: 'MSFT', side: 'BUY', type: 'MARKET', quantity: 10 },
    });
    expect(buyRes.json().filled).toBe(true);
    expect(buyRes.json().trade.fxFeeBase).toBe(20);
    expect(buyRes.json().trade.commissionBase).toBe(10);

    // Check unrealized position when MSFT rises to $110 and USD/PLN falls to 3.90
    clock.nowMs += 5000;
    market.setQuote('MSFT', 110, clock.nowMs - 500);
    market.fxRates.set('USD_PLN', 3.9);

    const posRes = await appCtx.app.inject({
      method: 'GET',
      url: `/api/portfolios/${portfolioId}/positions`,
    });
    const pos = posRes.json()[0];
    // Stock P&L = 10 * (110-100) * 3.90 = +390 PLN; FX P&L = 10 * 100 * (3.90-4.00) = -100 PLN
    expect(pos.stockPnlBase).toBe(390);
    expect(pos.fxPnlBase).toBe(-100);
    expect(pos.grossPnlBase).toBe(290);
  });

  it('supports order cancellation and rejects invalid/oversized orders with error codes', async () => {
    const sundayMs = etDateTimeToUtcMs(2026, 12, 13, 12, 0, 0);
    const { ctx: appCtx, market } = await setup(sundayMs);
    market.setQuote('AAPL', 200, etDateTimeToUtcMs(2026, 12, 11, 16, 0, 0));

    // Insufficient funds (100 * $200 = $20,000 > $10,000)
    const tooBig = await appCtx.app.inject({
      method: 'POST',
      url: '/api/orders',
      payload: {
        portfolioId: 'default-portfolio',
        symbol: 'AAPL',
        side: 'BUY',
        type: 'MARKET',
        quantity: 100,
      },
    });
    expect(tooBig.statusCode).toBe(400);
    expect(tooBig.json().code).toBe(APP_ERROR_CODES.INSUFFICIENT_FUNDS);

    // Insufficient shares on SELL
    const noShares = await appCtx.app.inject({
      method: 'POST',
      url: '/api/orders',
      payload: {
        portfolioId: 'default-portfolio',
        symbol: 'AAPL',
        side: 'SELL',
        type: 'MARKET',
        quantity: 1,
      },
    });
    expect(noShares.statusCode).toBe(400);
    expect(noShares.json().code).toBe(APP_ERROR_CODES.INSUFFICIENT_SHARES);

    // Place pending weekend order and cancel it
    const placed = await appCtx.app.inject({
      method: 'POST',
      url: '/api/orders',
      payload: {
        portfolioId: 'default-portfolio',
        symbol: 'AAPL',
        side: 'BUY',
        type: 'MARKET',
        quantity: 5,
      },
    });
    const orderId = placed.json().order.id;

    const cancelled = await appCtx.app.inject({
      method: 'POST',
      url: `/api/orders/${orderId}/cancel`,
    });
    expect(cancelled.statusCode).toBe(200);
    expect(cancelled.json().status).toBe('CANCELLED');

    const cancelAgain = await appCtx.app.inject({
      method: 'POST',
      url: `/api/orders/${orderId}/cancel`,
    });
    expect(cancelAgain.statusCode).toBe(400);
    expect(cancelAgain.json().code).toBe(APP_ERROR_CODES.ORDER_NOT_CANCELLABLE);
  });

  const order = (appCtx: BuiltApp, payload: Record<string, unknown>) =>
    appCtx.app.inject({
      method: 'POST',
      url: '/api/orders',
      payload: { portfolioId: 'default-portfolio', symbol: 'AAPL', side: 'BUY', ...payload },
    });

  const list = async (appCtx: BuiltApp, resource: 'orders' | 'trades') =>
    (await appCtx.app.inject(`/api/portfolios/default-portfolio/${resource}`)).json();

  const cash = async (appCtx: BuiltApp) =>
    (await appCtx.app.inject('/api/portfolios')).json()[0].cashBalance;

  it('fills an order only once when engine ticks run while it is being placed', async () => {
    const monday = etDateTimeToUtcMs(2026, 12, 14, 10, 0, 0);
    const { ctx: appCtx, market } = await setup(monday);
    market.setQuote('AAPL', 100, monday - 1000);

    // Slow quotes widen the window between inserting the order and executing it
    const instant = market.getQuote.bind(market);
    market.getQuote = async (symbol) => {
      await new Promise((resolve) => setTimeout(resolve, 10));
      return instant(symbol);
    };

    const placing = appCtx.orderEngine.placeOrder({
      portfolioId: 'default-portfolio',
      symbol: 'AAPL',
      side: 'BUY',
      type: 'MARKET',
      quantity: 10,
      timeInForce: 'DAY',
    });
    await new Promise((resolve) => setTimeout(resolve, 15));
    await Promise.all([
      placing,
      appCtx.orderEngine.processPendingOrders(),
      appCtx.orderEngine.processPendingOrders(),
    ]);

    expect(await list(appCtx, 'trades')).toHaveLength(1);
    expect(await cash(appCtx)).toBe(9000);
  });

  it('does not let two simultaneous orders spend the same cash', async () => {
    const monday = etDateTimeToUtcMs(2026, 12, 14, 10, 0, 0);
    const { ctx: appCtx, market } = await setup(monday);
    market.setQuote('AAPL', 100, monday - 1000);

    const limit = { type: 'LIMIT', quantity: 60, limitPrice: 90 };
    const [first, second] = await Promise.all([order(appCtx, limit), order(appCtx, limit)]);

    expect([first.statusCode, second.statusCode].sort()).toEqual([201, 400]);
    const tooMuch = await order(appCtx, { type: 'MARKET', quantity: 50 });
    expect(tooMuch.json().code).toBe(APP_ERROR_CODES.INSUFFICIENT_FUNDS);
  });

  it('expires a DAY order at the session close but keeps a GTC order', async () => {
    // Saturday order is valid through Monday's session
    const saturday = etDateTimeToUtcMs(2026, 12, 12, 12, 0, 0);
    const { ctx: appCtx, clock, market } = await setup(saturday);
    market.setQuote('AAPL', 100, saturday);
    const limit = { type: 'LIMIT', quantity: 1, limitPrice: 90 };
    const day = (await order(appCtx, limit)).json().order.id;
    const gtc = (await order(appCtx, { ...limit, timeInForce: 'GTC' })).json().order.id;
    const statusOf = async (id: string) =>
      (await list(appCtx, 'orders')).find((o: { id: string }) => o.id === id).status;

    clock.nowMs = etDateTimeToUtcMs(2026, 12, 14, 15, 59, 0);
    await appCtx.orderEngine.processPendingOrders();
    expect(await statusOf(day)).not.toBe('EXPIRED');

    clock.nowMs = etDateTimeToUtcMs(2026, 12, 14, 16, 0, 0);
    await appCtx.orderEngine.processPendingOrders();
    expect(await statusOf(day)).toBe('EXPIRED');
    expect(await statusOf(gtc)).not.toBe('EXPIRED');
  });

  it('keeps a STOP_LIMIT armed after the stop was touched', async () => {
    const monday = etDateTimeToUtcMs(2026, 12, 14, 10, 0, 0);
    const { ctx: appCtx, clock, market } = await setup(monday);
    const tick = async (price: number) => {
      clock.nowMs += 10_000;
      market.setQuote('AAPL', price, clock.nowMs - 500);
      return appCtx.orderEngine.processPendingOrders();
    };
    market.setQuote('AAPL', 100, monday - 1000);

    const placed = await order(appCtx, {
      type: 'STOP_LIMIT',
      quantity: 1,
      stopPrice: 110,
      limitPrice: 112,
    });
    expect(placed.json().filled).toBe(false);

    // Below the limit but the stop was never reached
    expect((await tick(105)).filled).toBe(0);
    // Gaps over both: stop triggers, price is above the limit
    expect((await tick(115)).filled).toBe(0);
    // Falls back under the limit (and under the stop): now it fills
    expect((await tick(108)).filled).toBe(1);
    expect((await list(appCtx, 'trades'))[0].executionPrice).toBe(108);
  });
});

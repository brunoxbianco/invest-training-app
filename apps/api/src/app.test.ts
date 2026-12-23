import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { APP_ERROR_CODES } from '@invest/shared';
import { buildApp, type BuiltApp } from './app.js';
import type { MarketDataProvider } from './providers/market-data.interface.js';

function createMockMarketData(): MarketDataProvider {
  return {
    async getQuote(symbol) {
      if (symbol === 'AAPL') {
        return {
          symbol: 'AAPL',
          price: 210.5,
          currency: 'USD',
          previousClose: 208,
          change: 2.5,
          changePercent: 1.2,
          quoteTimestamp: Date.now(),
          receivedAt: Date.now(),
          source: 'finnhub_ws',
          isLive: true,
        };
      }
      return null;
    },
    async getCandles(symbol) {
      if (symbol === 'AAPL') {
        return [{ time: 1765200000, open: 208, high: 212, low: 207, close: 210.5, volume: 100000 }];
      }
      return [];
    },
    async searchSymbols(query) {
      if (query.toUpperCase().includes('AAP')) {
        return [
          {
            symbol: 'AAPL',
            name: 'Apple Inc.',
            exchange: 'NMS',
            assetType: 'STOCK',
            currency: 'USD',
          },
        ];
      }
      return [];
    },
    async getFxRate(from, to) {
      if (from === 'USD' && to === 'PLN') {
        return { from: 'USD', to: 'PLN', rate: 4.05, timestamp: Date.now(), source: 'yahoo' };
      }
      if (from === to) {
        return { from, to, rate: 1, timestamp: Date.now(), source: 'identity' };
      }
      return null;
    },
  };
}

describe('API Server (Fastify + Drizzle SQLite)', () => {
  let ctx: BuiltApp;

  beforeEach(async () => {
    ctx = await buildApp({
      databasePath: ':memory:',
      marketData: createMockMarketData(),
      logger: false,
    });
  });

  afterEach(async () => {
    await ctx.app.close();
  });

  it('responds on GET /health with US market status', async () => {
    const res = await ctx.app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.status).toBe('ok');
    expect(body.market.exchange).toBe('US');
  });

  it('serves market search, quotes, candles, and FX rates via MarketDataProvider', async () => {
    const searchRes = await ctx.app.inject({ method: 'GET', url: '/api/market/search?q=AAPL' });
    expect(searchRes.statusCode).toBe(200);
    expect(searchRes.json()[0].symbol).toBe('AAPL');

    const quoteRes = await ctx.app.inject({ method: 'GET', url: '/api/market/quote/aapl' });
    expect(quoteRes.statusCode).toBe(200);
    expect(quoteRes.json()).toMatchObject({ symbol: 'AAPL', price: 210.5, source: 'finnhub_ws' });

    const missingQuote = await ctx.app.inject({ method: 'GET', url: '/api/market/quote/UNKNOWN' });
    expect(missingQuote.statusCode).toBe(404);
    expect(missingQuote.json().code).toBe(APP_ERROR_CODES.SYMBOL_NOT_FOUND);

    const candlesRes = await ctx.app.inject({
      method: 'GET',
      url: '/api/market/candles/AAPL?interval=1d',
    });
    expect(candlesRes.statusCode).toBe(200);
    expect(candlesRes.json()).toHaveLength(1);

    const fxRes = await ctx.app.inject({ method: 'GET', url: '/api/market/fx?from=USD&to=PLN' });
    expect(fxRes.statusCode).toBe(200);
    expect(fxRes.json().rate).toBe(4.05);
  });

  it('manages user watchlist items (add, list, delete)', async () => {
    const addRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/watchlist',
      payload: { symbol: 'nvda' },
    });
    expect(addRes.statusCode).toBe(201);
    expect(addRes.json().symbol).toBe('NVDA');

    const listRes = await ctx.app.inject({ method: 'GET', url: '/api/watchlist' });
    expect(listRes.json()).toHaveLength(1);

    const delRes = await ctx.app.inject({ method: 'DELETE', url: '/api/watchlist/NVDA' });
    expect(delRes.statusCode).toBe(204);
  });

  it('bootstraps default local user settings and allows PATCH updates', async () => {
    const getRes = await ctx.app.inject({ method: 'GET', url: '/api/settings' });
    expect(getRes.statusCode).toBe(200);
    expect(getRes.json()).toMatchObject({
      language: 'pl',
      enforceMarketHours: true,
      uiMode: 'beginner',
    });

    const patchRes = await ctx.app.inject({
      method: 'PATCH',
      url: '/api/settings',
      payload: { language: 'en', fxSpreadPercent: 0.5, uiMode: 'pro' },
    });
    expect(patchRes.statusCode).toBe(200);
    expect(patchRes.json()).toMatchObject({
      language: 'en',
      fxSpreadPercent: 0.5,
      uiMode: 'pro',
    });
  });

  it('creates, lists, and deletes multi-currency portfolios', async () => {
    const initialList = await ctx.app.inject({ method: 'GET', url: '/api/portfolios' });
    expect(initialList.statusCode).toBe(200);
    expect(initialList.json()).toHaveLength(1);

    const createRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/portfolios',
      payload: {
        name: 'PLN Long-Term ETF',
        baseCurrency: 'PLN',
        initialCash: 50000,
      },
    });
    expect(createRes.statusCode).toBe(201);
    const created = createRes.json();
    expect(created.baseCurrency).toBe('PLN');
    expect(created.cashBalance).toBe(50000);

    const listAfterCreate = await ctx.app.inject({ method: 'GET', url: '/api/portfolios' });
    expect(listAfterCreate.json()).toHaveLength(2);

    const delRes = await ctx.app.inject({
      method: 'DELETE',
      url: `/api/portfolios/${created.id}`,
    });
    expect(delRes.statusCode).toBe(204);

    const delMissing = await ctx.app.inject({
      method: 'DELETE',
      url: `/api/portfolios/${created.id}`,
    });
    expect(delMissing.statusCode).toBe(404);
    expect(delMissing.json().code).toBe(APP_ERROR_CODES.PORTFOLIO_NOT_FOUND);
  });

  it('returns machine-readable ERR_VALIDATION on invalid portfolio input', async () => {
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/portfolios',
      payload: { name: '', baseCurrency: 'PLN', initialCash: -100 },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe(APP_ERROR_CODES.VALIDATION);
  });

  it('lets the local UI use PATCH and DELETE and refuses other websites', async () => {
    const preflight = await ctx.app.inject({
      method: 'OPTIONS',
      url: '/api/settings',
      headers: {
        origin: 'http://127.0.0.1:1420',
        'access-control-request-method': 'PATCH',
      },
    });
    expect(preflight.headers['access-control-allow-methods']).toContain('PATCH');
    expect(preflight.headers['access-control-allow-methods']).toContain('DELETE');

    const foreign = await ctx.app.inject({
      method: 'POST',
      url: '/api/engine/tick',
      headers: { origin: 'https://example.com' },
    });
    expect(foreign.statusCode).toBe(403);
  });

  it('returns portfolio history starting at the initial cash, one point per hour', async () => {
    await ctx.app.inject('/api/portfolios/default-portfolio/summary');
    const res = await ctx.app.inject('/api/portfolios/default-portfolio/history');
    expect(res.statusCode).toBe(200);
    const history = res.json();
    expect(history).toHaveLength(2);
    expect(history.map((p: { totalEquity: number }) => p.totalEquity)).toEqual([10_000, 10_000]);
  });
});

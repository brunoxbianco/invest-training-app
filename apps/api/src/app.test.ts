import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { APP_ERROR_CODES } from '@invest/shared';
import { buildApp, type BuiltApp } from './app.js';

describe('API Server (Fastify + Drizzle SQLite)', () => {
  let ctx: BuiltApp;

  beforeEach(async () => {
    ctx = await buildApp({ databasePath: ':memory:', logger: false });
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
});

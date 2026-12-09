import crypto from 'node:crypto';
import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import { and, eq } from 'drizzle-orm';
import {
  APP_ERROR_CODES,
  CreatePortfolioSchema,
  SUPPORTED_CURRENCIES,
  UpdateSettingsSchema,
  getUsMarketStatus,
  type CandleInterval,
  type CurrencyCode,
} from '@invest/shared';
import { initDatabase, LOCAL_DEFAULT_USER_ID, type DatabaseContext } from './db/client.js';
import { portfolios, userSettings, watchlistItems } from './db/schema.js';
import type { MarketDataProvider } from './providers/market-data.interface.js';
import { CompositeMarketDataService } from './providers/composite-market-data.service.js';

export interface BuildAppOptions {
  databasePath: string;
  finnhubApiKey?: string;
  marketData?: MarketDataProvider;
  logger?: boolean;
}

export interface BuiltApp {
  app: FastifyInstance;
  dbContext: DatabaseContext;
  marketData: MarketDataProvider;
}

const VALID_CANDLE_INTERVALS = new Set<CandleInterval>(['1m', '5m', '15m', '1h', '1d', '1wk']);

function isCurrencyCode(value: string): value is CurrencyCode {
  return (SUPPORTED_CURRENCIES as readonly string[]).includes(value);
}

export async function buildApp(options: BuildAppOptions): Promise<BuiltApp> {
  const dbContext = await initDatabase(options.databasePath);
  const { db } = dbContext;
  const marketData: MarketDataProvider =
    options.marketData ??
    new CompositeMarketDataService({
      finnhubApiKey: options.finnhubApiKey ?? '',
    });

  const app = Fastify({
    logger: options.logger ?? false,
  });

  await app.register(cors, {
    origin: true,
  });

  app.addHook('onClose', async () => {
    marketData.close?.();
    dbContext.close();
  });

  // --- Health & Market Data ---

  app.get('/health', async () => {
    return {
      status: 'ok',
      timestamp: new Date().toISOString(),
      market: getUsMarketStatus(),
    };
  });

  app.get('/api/market/status', async () => {
    return getUsMarketStatus();
  });

  app.get<{ Querystring: { q?: string } }>('/api/market/search', async (request) => {
    const q = (request.query.q ?? '').trim();
    if (!q) {
      return [];
    }
    return marketData.searchSymbols(q);
  });

  app.get<{ Params: { symbol: string } }>('/api/market/quote/:symbol', async (request, reply) => {
    const symbol = request.params.symbol.trim().toUpperCase();
    const quote = await marketData.getQuote(symbol);
    if (!quote) {
      return reply.status(404).send({ code: APP_ERROR_CODES.SYMBOL_NOT_FOUND });
    }
    return quote;
  });

  app.get<{
    Params: { symbol: string };
    Querystring: { interval?: string; range?: string };
  }>('/api/market/candles/:symbol', async (request, reply) => {
    const symbol = request.params.symbol.trim().toUpperCase();
    const rawInterval = (request.query.interval ?? '1d') as CandleInterval;
    if (!VALID_CANDLE_INTERVALS.has(rawInterval)) {
      return reply.status(400).send({
        code: APP_ERROR_CODES.VALIDATION,
        details: { interval: 'Unsupported candle interval' },
      });
    }
    return marketData.getCandles(symbol, rawInterval, request.query.range);
  });

  app.get<{ Querystring: { from?: string; to?: string } }>(
    '/api/market/fx',
    async (request, reply) => {
      const from = (request.query.from ?? 'USD').toUpperCase();
      const to = (request.query.to ?? 'PLN').toUpperCase();
      if (!isCurrencyCode(from) || !isCurrencyCode(to)) {
        return reply.status(400).send({ code: APP_ERROR_CODES.VALIDATION });
      }
      const rate = await marketData.getFxRate(from, to);
      if (!rate) {
        return reply.status(404).send({ code: APP_ERROR_CODES.FX_RATE_UNAVAILABLE });
      }
      return rate;
    },
  );

  // --- Watchlist ---

  app.get('/api/watchlist', async () => {
    return db
      .select()
      .from(watchlistItems)
      .where(eq(watchlistItems.userId, LOCAL_DEFAULT_USER_ID));
  });

  app.post<{ Body: { symbol?: string } }>('/api/watchlist', async (request, reply) => {
    const symbol = (request.body?.symbol ?? '').trim().toUpperCase();
    if (!/^[A-Z0-9.-]{1,12}$/.test(symbol)) {
      return reply.status(400).send({ code: APP_ERROR_CODES.VALIDATION });
    }

    const existing = await db
      .select()
      .from(watchlistItems)
      .where(
        and(eq(watchlistItems.userId, LOCAL_DEFAULT_USER_ID), eq(watchlistItems.symbol, symbol)),
      )
      .limit(1);

    if (existing[0]) {
      return existing[0];
    }

    const item = {
      id: crypto.randomUUID(),
      userId: LOCAL_DEFAULT_USER_ID,
      symbol,
      createdAt: new Date().toISOString(),
    };
    await db.insert(watchlistItems).values(item);
    marketData.subscribeSymbol?.(symbol);
    return reply.status(201).send(item);
  });

  app.delete<{ Params: { symbol: string } }>('/api/watchlist/:symbol', async (request, reply) => {
    const symbol = request.params.symbol.trim().toUpperCase();
    await db
      .delete(watchlistItems)
      .where(
        and(eq(watchlistItems.userId, LOCAL_DEFAULT_USER_ID), eq(watchlistItems.symbol, symbol)),
      );
    return reply.status(204).send();
  });

  // --- Settings (scoped to current user; local default user in v1.0) ---

  app.get('/api/settings', async () => {
    const [settings] = await db
      .select()
      .from(userSettings)
      .where(eq(userSettings.userId, LOCAL_DEFAULT_USER_ID))
      .limit(1);

    return settings;
  });

  app.patch('/api/settings', async (request, reply) => {
    const parsed = UpdateSettingsSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        code: APP_ERROR_CODES.VALIDATION,
        details: parsed.error.flatten(),
      });
    }

    await db
      .update(userSettings)
      .set(parsed.data)
      .where(eq(userSettings.userId, LOCAL_DEFAULT_USER_ID));

    const [updated] = await db
      .select()
      .from(userSettings)
      .where(eq(userSettings.userId, LOCAL_DEFAULT_USER_ID))
      .limit(1);

    return updated;
  });

  // --- Portfolios (multi-currency, user-scoped) ---

  app.get('/api/portfolios', async () => {
    return db
      .select()
      .from(portfolios)
      .where(eq(portfolios.userId, LOCAL_DEFAULT_USER_ID));
  });

  app.post('/api/portfolios', async (request, reply) => {
    const parsed = CreatePortfolioSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        code: APP_ERROR_CODES.VALIDATION,
        details: parsed.error.flatten(),
      });
    }

    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const record = {
      id,
      userId: LOCAL_DEFAULT_USER_ID,
      name: parsed.data.name,
      baseCurrency: parsed.data.baseCurrency,
      initialCash: parsed.data.initialCash,
      cashBalance: parsed.data.initialCash,
      createdAt: now,
    };

    await db.insert(portfolios).values(record);
    return reply.status(201).send(record);
  });

  app.delete<{ Params: { id: string } }>('/api/portfolios/:id', async (request, reply) => {
    const { id } = request.params;
    const existing = await db
      .select()
      .from(portfolios)
      .where(and(eq(portfolios.id, id), eq(portfolios.userId, LOCAL_DEFAULT_USER_ID)))
      .limit(1);

    if (existing.length === 0) {
      return reply.status(404).send({ code: APP_ERROR_CODES.PORTFOLIO_NOT_FOUND });
    }

    await db
      .delete(portfolios)
      .where(and(eq(portfolios.id, id), eq(portfolios.userId, LOCAL_DEFAULT_USER_ID)));

    return reply.status(204).send();
  });

  return { app, dbContext, marketData };
}

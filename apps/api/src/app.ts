import crypto from 'node:crypto';
import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import { and, asc, desc, eq } from 'drizzle-orm';
import {
  APP_ERROR_CODES,
  CreatePortfolioSchema,
  PlaceOrderSchema,
  SUPPORTED_CURRENCIES,
  UpdateSettingsSchema,
  calculatePortfolioSummary,
  calculateUnrealizedPositionPnl,
  getUsMarketStatus,
  type CandleInterval,
  type CurrencyCode,
} from '@invest/shared';
import { initDatabase, LOCAL_DEFAULT_USER_ID, type DatabaseContext } from './db/client.js';
import {
  orders,
  portfolioSnapshots,
  portfolios,
  positions,
  trades,
  userSettings,
  watchlistItems,
} from './db/schema.js';
import type { MarketDataProvider } from './providers/market-data.interface.js';
import { CompositeMarketDataService } from './providers/composite-market-data.service.js';
import { DomainError, OrderEngine } from './engine/order-matcher.js';
import { createBenchmark } from './benchmark.js';

export interface BuildAppOptions {
  databasePath: string;
  finnhubApiKey?: string;
  maxQuoteAgeMs?: number;
  marketData?: MarketDataProvider;
  nowProvider?: () => number;
  startOrderEngineLoop?: boolean;
  catchUpRetryDelaysMs?: number[];
  logger?: boolean;
  allowedOrigins?: string[];
}

/** The local web UI (Vite dev server) and the Tauri window. */
export const DEFAULT_ALLOWED_ORIGINS = [
  'http://127.0.0.1:1420',
  'http://localhost:1420',
  'tauri://localhost',
  'http://tauri.localhost',
];

export interface BuiltApp {
  app: FastifyInstance;
  dbContext: DatabaseContext;
  marketData: MarketDataProvider;
  orderEngine: OrderEngine;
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

  const orderEngine = new OrderEngine({
    db,
    marketData,
    maxQuoteAgeMs: options.maxQuoteAgeMs ?? 60_000,
    nowProvider: options.nowProvider,
    catchUpRetryDelaysMs: options.catchUpRetryDelaysMs,
  });

  if (options.startOrderEngineLoop) {
    orderEngine.startBackgroundLoop(5000);
  }

  const addBenchmark = createBenchmark(marketData, options.nowProvider ?? Date.now);

  const app = Fastify({
    logger: options.logger ?? false,
  });

  const allowedOrigins = options.allowedOrigins ?? DEFAULT_ALLOWED_ORIGINS;

  // CORS only hides responses from other sites; this also stops their requests from running
  app.addHook('onRequest', async (request, reply) => {
    const { origin } = request.headers;
    if (origin && !allowedOrigins.includes(origin)) {
      return reply.status(403).send({ code: APP_ERROR_CODES.VALIDATION });
    }
  });

  await app.register(cors, {
    origin: allowedOrigins,
    methods: ['GET', 'HEAD', 'POST', 'PATCH', 'DELETE'],
  });

  app.setErrorHandler((err, _request, reply) => {
    if (err instanceof DomainError) {
      return reply.status(err.statusCode).send({ code: err.code });
    }
    app.log.error(err);
    return reply.status(500).send({ code: APP_ERROR_CODES.INTERNAL_ERROR });
  });

  app.addHook('onClose', async () => {
    orderEngine.stopBackgroundLoop();
    if (snapshotTimer) clearInterval(snapshotTimer);
    marketData.close?.();
    dbContext.close();
  });

  /** Values a portfolio at current prices and records the result in its history. */
  async function valuePortfolio(portfolio: typeof portfolios.$inferSelect) {
    const rawPositions = await db
      .select()
      .from(positions)
      .where(eq(positions.portfolioId, portfolio.id));

    let pricesComplete = true;
    const valuedPositions = await Promise.all(
      rawPositions.map(async (pos) => {
        const quote = await marketData.getQuote(pos.symbol);
        const fx = await marketData.getFxRate(
          pos.instrumentCurrency as CurrencyCode,
          portfolio.baseCurrency as CurrencyCode,
        );
        if (!quote || !fx) pricesComplete = false;
        const pnl = calculateUnrealizedPositionPnl({
          quantity: pos.quantity,
          avgEntryPrice: pos.avgEntryPrice,
          avgEntryFxRate: pos.avgEntryFxRate,
          currentPrice: quote?.price ?? pos.avgEntryPrice,
          currentFxRate: fx?.rate ?? pos.avgEntryFxRate,
        });

        return {
          symbol: pos.symbol,
          costBasisBase: pnl.costBasisBase,
          marketValueBase: pnl.marketValueBase,
          unrealizedPnlBase: pnl.netPnlBase,
        };
      }),
    );

    const summary = calculatePortfolioSummary({
      initialCash: portfolio.initialCash,
      cashBalance: portfolio.cashBalance,
      positions: valuedPositions,
    });

    // Never store a value based on the fallback to the purchase price
    if (pricesComplete) {
      await recordSnapshot(portfolio.id, summary);
    }
    return { summary };
  }

  /** Keeps at most one history point per hour: the latest value of that hour. */
  async function recordSnapshot(
    portfolioId: string,
    summary: { totalEquity: number; cashBalance: number; positionsValue: number },
  ) {
    // Values from the middle of a replay would be a mix of old and new holdings
    if (orderEngine.catchUp.isRunning(portfolioId)) return;
    const recordedAt = new Date(options.nowProvider?.() ?? Date.now()).toISOString();
    const hour = recordedAt.slice(0, 13);
    await db
      .insert(portfolioSnapshots)
      .values({
        id: `${portfolioId}:${hour}`,
        portfolioId,
        totalEquity: summary.totalEquity,
        cashBalance: summary.cashBalance,
        positionsValue: summary.positionsValue,
        recordedAt,
      })
      .onConflictDoUpdate({
        target: portfolioSnapshots.id,
        set: {
          totalEquity: summary.totalEquity,
          cashBalance: summary.cashBalance,
          positionsValue: summary.positionsValue,
          recordedAt,
        },
      });
  }

  // Collect history even when nobody has the app open in a browser
  let snapshotTimer: NodeJS.Timeout | null = null;
  if (options.startOrderEngineLoop) {
    snapshotTimer = setInterval(
      () => {
        void db
          .select()
          .from(portfolios)
          .then((all) => Promise.all(all.map(valuePortfolio)))
          .catch((err) => app.log.error(err));
      },
      15 * 60 * 1000,
    );
  }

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
    return db.select().from(watchlistItems).where(eq(watchlistItems.userId, LOCAL_DEFAULT_USER_ID));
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

    // These change how orders fill, so they must hold still during a replay
    const changesTradingRules = Object.keys(parsed.data).some(
      (key) => key !== 'language' && key !== 'uiMode',
    );
    if (changesTradingRules && orderEngine.catchUp.isRunning()) {
      return reply.status(409).send({ code: APP_ERROR_CODES.ORDER_CATCHING_UP });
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
    return db.select().from(portfolios).where(eq(portfolios.userId, LOCAL_DEFAULT_USER_ID));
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

    await orderEngine.assertChecked(id);
    await db
      .delete(portfolios)
      .where(and(eq(portfolios.id, id), eq(portfolios.userId, LOCAL_DEFAULT_USER_ID)));

    return reply.status(204).send();
  });

  // --- Orders, Positions, Trades & Portfolio Summary ---

  app.post('/api/orders', async (request, reply) => {
    const parsed = PlaceOrderSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        code: APP_ERROR_CODES.VALIDATION,
        details: parsed.error.flatten(),
      });
    }

    const result = await orderEngine.placeOrder(parsed.data);
    return reply.status(201).send(result);
  });

  app.post<{ Params: { id: string } }>('/api/orders/:id/cancel', async (request) => {
    return orderEngine.cancelOrder(request.params.id);
  });

  app.post<{ Params: { id: string } }>('/api/orders/:id/retry-check', async (request) => {
    return orderEngine.resolveReview(request.params.id, 'retry');
  });

  app.post<{ Params: { id: string } }>('/api/orders/:id/skip-gap', async (request) => {
    return orderEngine.resolveReview(request.params.id, 'from-now');
  });

  app.get('/api/catch-up', async () => orderEngine.catchUp.status());

  app.get<{ Params: { id: string } }>('/api/portfolios/:id/orders', async (request, reply) => {
    const [portfolio] = await db
      .select()
      .from(portfolios)
      .where(
        and(eq(portfolios.id, request.params.id), eq(portfolios.userId, LOCAL_DEFAULT_USER_ID)),
      )
      .limit(1);

    if (!portfolio) {
      return reply.status(404).send({ code: APP_ERROR_CODES.PORTFOLIO_NOT_FOUND });
    }

    const catchingUp = await orderEngine.catchUp.ensureChecked(portfolio.id);
    const rows = await db
      .select()
      .from(orders)
      .where(eq(orders.portfolioId, portfolio.id))
      .orderBy(desc(orders.createdAt));
    return rows.map((order) => {
      const active = order.status === 'PENDING' || order.status === 'OPEN';
      const replay = !active
        ? null
        : order.replayIssue
          ? 'needs_review'
          : catchingUp
            ? 'catching_up'
            : null;
      return { ...order, replay };
    });
  });

  app.get<{ Params: { id: string } }>('/api/portfolios/:id/trades', async (request, reply) => {
    const [portfolio] = await db
      .select()
      .from(portfolios)
      .where(
        and(eq(portfolios.id, request.params.id), eq(portfolios.userId, LOCAL_DEFAULT_USER_ID)),
      )
      .limit(1);

    if (!portfolio) {
      return reply.status(404).send({ code: APP_ERROR_CODES.PORTFOLIO_NOT_FOUND });
    }

    return db
      .select()
      .from(trades)
      .where(eq(trades.portfolioId, portfolio.id))
      .orderBy(desc(trades.executedAt));
  });

  app.get<{ Params: { id: string } }>('/api/portfolios/:id/positions', async (request, reply) => {
    const [portfolio] = await db
      .select()
      .from(portfolios)
      .where(
        and(eq(portfolios.id, request.params.id), eq(portfolios.userId, LOCAL_DEFAULT_USER_ID)),
      )
      .limit(1);

    if (!portfolio) {
      return reply.status(404).send({ code: APP_ERROR_CODES.PORTFOLIO_NOT_FOUND });
    }

    const rawPositions = await db
      .select()
      .from(positions)
      .where(eq(positions.portfolioId, portfolio.id));

    const enriched = await Promise.all(
      rawPositions.map(async (pos) => {
        const quote = await marketData.getQuote(pos.symbol);
        const fx = await marketData.getFxRate(
          pos.instrumentCurrency as CurrencyCode,
          portfolio.baseCurrency as CurrencyCode,
        );
        const currentPrice = quote?.price ?? pos.avgEntryPrice;
        const currentFxRate = fx?.rate ?? pos.avgEntryFxRate;

        const pnl = calculateUnrealizedPositionPnl({
          quantity: pos.quantity,
          avgEntryPrice: pos.avgEntryPrice,
          avgEntryFxRate: pos.avgEntryFxRate,
          currentPrice,
          currentFxRate,
        });

        return {
          ...pos,
          currentPrice,
          currentFxRate,
          quoteSource: quote?.source ?? 'cache',
          quoteTimestamp: quote?.quoteTimestamp ?? null,
          isLive: quote?.isLive ?? false,
          ...pnl,
        };
      }),
    );

    return enriched;
  });

  app.get<{ Params: { id: string } }>('/api/portfolios/:id/summary', async (request, reply) => {
    const [portfolio] = await db
      .select()
      .from(portfolios)
      .where(
        and(eq(portfolios.id, request.params.id), eq(portfolios.userId, LOCAL_DEFAULT_USER_ID)),
      )
      .limit(1);

    if (!portfolio) {
      return reply.status(404).send({ code: APP_ERROR_CODES.PORTFOLIO_NOT_FOUND });
    }

    const { summary } = await valuePortfolio(portfolio);
    return {
      portfolio,
      ...summary,
    };
  });

  app.get<{ Params: { id: string } }>('/api/portfolios/:id/history', async (request, reply) => {
    const [portfolio] = await db
      .select()
      .from(portfolios)
      .where(
        and(eq(portfolios.id, request.params.id), eq(portfolios.userId, LOCAL_DEFAULT_USER_ID)),
      )
      .limit(1);

    if (!portfolio) {
      return reply.status(404).send({ code: APP_ERROR_CODES.PORTFOLIO_NOT_FOUND });
    }

    await valuePortfolio(portfolio);
    const snapshots = await db
      .select()
      .from(portfolioSnapshots)
      .where(eq(portfolioSnapshots.portfolioId, portfolio.id))
      .orderBy(asc(portfolioSnapshots.recordedAt));

    // The history always starts with the cash the portfolio was opened with
    return addBenchmark(
      [
        { recordedAt: portfolio.createdAt, totalEquity: portfolio.initialCash },
        ...snapshots.map((s) => ({ recordedAt: s.recordedAt, totalEquity: s.totalEquity })),
      ],
      portfolio.baseCurrency as CurrencyCode,
    );
  });

  app.post('/api/engine/tick', async () => {
    return orderEngine.processPendingOrders();
  });

  return { app, dbContext, marketData, orderEngine };
}

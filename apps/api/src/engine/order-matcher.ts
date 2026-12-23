import crypto from 'node:crypto';
import { and, desc, eq, inArray } from 'drizzle-orm';
import {
  APP_ERROR_CODES,
  calculateOrderExecutionAmounts,
  calculateRealizedPnlOnSell,
  calculateUpdatedPositionOnBuy,
  evaluateExecutionGuard,
  getDayOrderExpiryMs,
  roundTo,
  type AppErrorCode,
  type CurrencyCode,
  type FxRate,
  type OrderSide,
  type OrderStatus,
  type OrderType,
  type PlaceOrderInput,
  type Quote,
  type QuoteSource,
} from '@invest/shared';
import { LOCAL_DEFAULT_USER_ID, type AppDb } from '../db/client.js';
import { orders, portfolios, positions, trades, userSettings } from '../db/schema.js';
import type { MarketDataProvider } from '../providers/market-data.interface.js';

export class DomainError extends Error {
  public readonly code: AppErrorCode;
  public readonly statusCode: number;

  constructor(code: AppErrorCode, statusCode = 400, message?: string) {
    super(message ?? code);
    this.code = code;
    this.statusCode = statusCode;
  }
}

export interface OrderEngineOptions {
  db: AppDb;
  marketData: MarketDataProvider;
  maxQuoteAgeMs?: number;
  nowProvider?: () => number;
}

export interface ExecutionAttemptResult {
  filled: boolean;
  order: typeof orders.$inferSelect;
  trade?: typeof trades.$inferSelect;
  guardReason: AppErrorCode | null;
}

export class OrderEngine {
  private readonly db: AppDb;
  private readonly marketData: MarketDataProvider;
  private readonly maxQuoteAgeMs: number;
  private readonly now: () => number;
  private timer: NodeJS.Timeout | null = null;
  private isTicking = false;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(options: OrderEngineOptions) {
    this.db = options.db;
    this.marketData = options.marketData;
    this.maxQuoteAgeMs = options.maxQuoteAgeMs ?? 60_000;
    this.now = options.nowProvider ?? (() => Date.now());
  }

  public startBackgroundLoop(intervalMs = 5000): void {
    if (this.timer) {
      return;
    }
    this.timer = setInterval(() => {
      if (this.isTicking) return;
      this.isTicking = true;
      void this.processPendingOrders()
        .catch((err) => console.error('Order engine tick failed', err))
        .finally(() => {
          this.isTicking = false;
        });
    }, intervalMs);
  }

  public stopBackgroundLoop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /**
   * Runs tasks one at a time. Every read-check-write of orders, cash and positions goes
   * through here, so an order can never be executed or changed twice concurrently.
   */
  private runExclusive<T>(task: () => Promise<T>): Promise<T> {
    const result = this.queue.then(task);
    this.queue = result.catch(() => undefined);
    return result;
  }

  private async findOrder(orderId: string) {
    const [order] = await this.db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
    if (!order) {
      throw new DomainError(APP_ERROR_CODES.ORDER_NOT_FOUND, 404);
    }
    return order;
  }

  private async findPortfolio(portfolioId: string) {
    const [portfolio] = await this.db
      .select()
      .from(portfolios)
      .where(and(eq(portfolios.id, portfolioId), eq(portfolios.userId, LOCAL_DEFAULT_USER_ID)))
      .limit(1);
    if (!portfolio) {
      throw new DomainError(APP_ERROR_CODES.PORTFOLIO_NOT_FOUND, 404);
    }
    return portfolio;
  }

  private isExpired(order: typeof orders.$inferSelect): boolean {
    return (
      order.timeInForce === 'DAY' &&
      this.now() >= getDayOrderExpiryMs(Date.parse(order.createdAt))
    );
  }

  /** Cash already promised to the portfolio's still active BUY orders. */
  private async getReservedCash(
    portfolio: typeof portfolios.$inferSelect,
    settings: typeof userSettings.$inferSelect,
    midFxRate: number,
  ): Promise<number> {
    const activeBuys = await this.db
      .select()
      .from(orders)
      .where(
        and(
          eq(orders.portfolioId, portfolio.id),
          eq(orders.side, 'BUY'),
          inArray(orders.status, ['PENDING', 'OPEN']),
        ),
      );

    let reserved = 0;
    for (const order of activeBuys) {
      if (this.isExpired(order)) continue;
      const price =
        order.limitPrice ??
        order.stopPrice ??
        (await this.marketData.getQuote(order.symbol))?.price;
      if (!price) continue;
      reserved -= calculateOrderExecutionAmounts({
        side: 'BUY',
        quantity: order.quantity,
        executionPrice: price,
        instrumentCurrency: order.instrumentCurrency as CurrencyCode,
        baseCurrency: portfolio.baseCurrency as CurrencyCode,
        midFxRate,
        fxSpreadPercent: settings.fxSpreadPercent,
        enableCommissions: settings.enableCommissions,
        commissionFlatBase: settings.commissionFlatBase,
        commissionPercent: settings.commissionPercent,
      }).cashDeltaBase;
    }
    return reserved;
  }

  private async getUserSettings() {
    const [settings] = await this.db
      .select()
      .from(userSettings)
      .where(eq(userSettings.userId, LOCAL_DEFAULT_USER_ID))
      .limit(1);

    if (!settings) {
      throw new DomainError(APP_ERROR_CODES.INTERNAL_ERROR, 500);
    }
    return settings;
  }

  /**
   * Validates and places a new order. If market conditions & freshness guard allow,
   * executes immediately; otherwise queues it as PENDING or OPEN.
   */
  public async placeOrder(input: PlaceOrderInput): Promise<ExecutionAttemptResult> {
    // Validation and insert share one slot so two orders cannot claim the same cash or shares
    const orderId = await this.runExclusive(() => this.createOrder(input));
    return this.tryExecuteOrder(orderId);
  }

  private async createOrder(input: PlaceOrderInput): Promise<string> {
    const portfolio = await this.findPortfolio(input.portfolioId);

    const settings = await this.getUserSettings();

    if (!settings.allowFractionalShares && !Number.isInteger(input.quantity)) {
      throw new DomainError(APP_ERROR_CODES.FRACTIONAL_SHARES_DISABLED, 400);
    }

    const symbol = input.symbol.toUpperCase();

    // Validate available shares for SELL orders (accounting for already open/pending sells)
    if (input.side === 'SELL') {
      const [pos] = await this.db
        .select()
        .from(positions)
        .where(and(eq(positions.portfolioId, portfolio.id), eq(positions.symbol, symbol)))
        .limit(1);

      const ownedQty = pos?.quantity ?? 0;
      const openSellOrders = await this.db
        .select()
        .from(orders)
        .where(
          and(
            eq(orders.portfolioId, portfolio.id),
            eq(orders.symbol, symbol),
            eq(orders.side, 'SELL'),
            inArray(orders.status, ['PENDING', 'OPEN']),
          ),
        );
      const reservedQty = openSellOrders
        .filter((o) => !this.isExpired(o))
        .reduce((sum, o) => sum + o.quantity, 0);

      if (ownedQty - reservedQty + 1e-8 < input.quantity) {
        throw new DomainError(APP_ERROR_CODES.INSUFFICIENT_SHARES, 400);
      }
    }

    // Preliminary cash check for BUY orders when a reference price is known
    if (input.side === 'BUY') {
      const refPrice =
        input.limitPrice ?? input.stopPrice ?? (await this.marketData.getQuote(symbol))?.price;
      if (refPrice && refPrice > 0) {
        const fx = await this.marketData.getFxRate('USD', portfolio.baseCurrency as CurrencyCode);
        if (fx) {
          const estimated = calculateOrderExecutionAmounts({
            side: 'BUY',
            quantity: input.quantity,
            executionPrice: refPrice,
            instrumentCurrency: 'USD',
            baseCurrency: portfolio.baseCurrency as CurrencyCode,
            midFxRate: fx.rate,
            fxSpreadPercent: settings.fxSpreadPercent,
            enableCommissions: settings.enableCommissions,
            commissionFlatBase: settings.commissionFlatBase,
            commissionPercent: settings.commissionPercent,
          });
          const reserved = await this.getReservedCash(portfolio, settings, fx.rate);
          if (portfolio.cashBalance - reserved + estimated.cashDeltaBase < -0.0001) {
            throw new DomainError(APP_ERROR_CODES.INSUFFICIENT_FUNDS, 400);
          }
        }
      }
    }

    const orderId = crypto.randomUUID();
    const nowIso = new Date(this.now()).toISOString();
    const initialStatus: OrderStatus = input.type === 'MARKET' ? 'PENDING' : 'OPEN';

    const newOrder: typeof orders.$inferInsert = {
      id: orderId,
      portfolioId: portfolio.id,
      symbol,
      instrumentCurrency: 'USD',
      side: input.side,
      type: input.type,
      quantity: input.quantity,
      limitPrice: input.limitPrice ?? null,
      stopPrice: input.stopPrice ?? null,
      timeInForce: input.timeInForce,
      status: initialStatus,
      rejectionCode: null,
      createdAt: nowIso,
      filledAt: null,
    };

    await this.db.insert(orders).values(newOrder);
    this.marketData.subscribeSymbol?.(symbol);

    return orderId;
  }

  /**
   * Attempts to execute a single PENDING or OPEN order against the latest quote,
   * strictly enforcing Anti-Stale-Price Guard and trigger rules.
   */
  public async tryExecuteOrder(orderId: string): Promise<ExecutionAttemptResult> {
    // Market data is fetched outside the queue so a slow provider does not block other orders
    const pending = await this.findOrder(orderId);
    if (pending.status !== 'PENDING' && pending.status !== 'OPEN') {
      return { filled: false, order: pending, guardReason: null };
    }
    const { baseCurrency } = await this.findPortfolio(pending.portfolioId);
    const quote = await this.marketData.getQuote(pending.symbol);
    const fx = await this.marketData.getFxRate(
      pending.instrumentCurrency as CurrencyCode,
      baseCurrency as CurrencyCode,
    );

    return this.runExclusive(() => this.executeOrder(orderId, quote, fx));
  }

  private async executeOrder(
    orderId: string,
    quote: Quote | null,
    fx: FxRate | null,
  ): Promise<ExecutionAttemptResult> {
    // Re-read: the order may have been filled or cancelled while waiting for market data
    const order = await this.findOrder(orderId);

    if (order.status !== 'PENDING' && order.status !== 'OPEN') {
      return { filled: false, order, guardReason: null };
    }

    if (this.isExpired(order)) {
      await this.db.update(orders).set({ status: 'EXPIRED' }).where(eq(orders.id, order.id));
      return { filled: false, order: await this.findOrder(orderId), guardReason: null };
    }

    const portfolio = await this.findPortfolio(order.portfolioId);
    const settings = await this.getUserSettings();

    if (!quote) {
      return { filled: false, order, guardReason: APP_ERROR_CODES.STALE_QUOTE };
    }

    // 1. Anti-Stale-Price & Market Hours Guard
    const guard = evaluateExecutionGuard({
      nowMs: this.now(),
      quote,
      enforceMarketHours: settings.enforceMarketHours,
      allowExtendedHours: settings.allowExtendedHours,
      maxQuoteAgeMs: this.maxQuoteAgeMs,
    });

    if (!guard.allowed) {
      if (order.status !== 'PENDING') {
        await this.db
          .update(orders)
          .set({ status: 'PENDING' })
          .where(eq(orders.id, order.id));
        const [updated] = await this.db.select().from(orders).where(eq(orders.id, order.id));
        return { filled: false, order: updated ?? order, guardReason: guard.code };
      }
      return { filled: false, order, guardReason: guard.code };
    }

    // 2. Price Trigger Check (MARKET / LIMIT / STOP / STOP_LIMIT)
    // A STOP_LIMIT stays armed once its stop was touched and then behaves like a LIMIT order
    let stopTriggeredAt = order.stopTriggeredAt;
    if (
      order.type === 'STOP_LIMIT' &&
      !stopTriggeredAt &&
      order.stopPrice != null &&
      this.isPriceTriggered('STOP', order.side as OrderSide, quote.price, null, order.stopPrice)
    ) {
      stopTriggeredAt = new Date(this.now()).toISOString();
      await this.db.update(orders).set({ stopTriggeredAt }).where(eq(orders.id, order.id));
    }

    const awaitingStop = order.type === 'STOP_LIMIT' && !stopTriggeredAt;
    const triggered =
      !awaitingStop &&
      this.isPriceTriggered(
        order.type === 'STOP_LIMIT' ? 'LIMIT' : (order.type as OrderType),
        order.side as OrderSide,
        quote.price,
        order.limitPrice,
        order.stopPrice,
      );

    if (!triggered) {
      if (order.status !== 'OPEN') {
        await this.db.update(orders).set({ status: 'OPEN' }).where(eq(orders.id, order.id));
        const [updated] = await this.db.select().from(orders).where(eq(orders.id, order.id));
        return { filled: false, order: updated ?? order, guardReason: null };
      }
      return { filled: false, order, guardReason: null };
    }

    // 3. FX Rate Resolution
    if (!fx) {
      return { filled: false, order, guardReason: APP_ERROR_CODES.FX_RATE_UNAVAILABLE };
    }

    // 4. Financial Calculations
    const amounts = calculateOrderExecutionAmounts({
      side: order.side as OrderSide,
      quantity: order.quantity,
      executionPrice: quote.price,
      instrumentCurrency: order.instrumentCurrency as CurrencyCode,
      baseCurrency: portfolio.baseCurrency as CurrencyCode,
      midFxRate: fx.rate,
      fxSpreadPercent: settings.fxSpreadPercent,
      enableCommissions: settings.enableCommissions,
      commissionFlatBase: settings.commissionFlatBase,
      commissionPercent: settings.commissionPercent,
    });

    const nowIso = new Date(this.now()).toISOString();

    // 5. Final Balance / Position Verification at Execution Time
    if (order.side === 'BUY') {
      if (portfolio.cashBalance + amounts.cashDeltaBase < -0.0001) {
        await this.db
          .update(orders)
          .set({ status: 'REJECTED', rejectionCode: APP_ERROR_CODES.INSUFFICIENT_FUNDS })
          .where(eq(orders.id, order.id));
        const [rejected] = await this.db.select().from(orders).where(eq(orders.id, order.id));
        return {
          filled: false,
          order: rejected ?? order,
          guardReason: APP_ERROR_CODES.INSUFFICIENT_FUNDS,
        };
      }

      const [existingPos] = await this.db
        .select()
        .from(positions)
        .where(and(eq(positions.portfolioId, portfolio.id), eq(positions.symbol, order.symbol)))
        .limit(1);

      const nextPos = calculateUpdatedPositionOnBuy(
        existingPos
          ? {
              quantity: existingPos.quantity,
              avgEntryPrice: existingPos.avgEntryPrice,
              avgEntryFxRate: existingPos.avgEntryFxRate,
            }
          : null,
        order.quantity,
        quote.price,
        fx.rate,
      );

      const positionWrite = existingPos
        ? this.db
            .update(positions)
            .set({
              quantity: nextPos.quantity,
              avgEntryPrice: nextPos.avgEntryPrice,
              avgEntryFxRate: nextPos.avgEntryFxRate,
              updatedAt: nowIso,
            })
            .where(eq(positions.id, existingPos.id))
        : this.db.insert(positions).values({
            id: crypto.randomUUID(),
            portfolioId: portfolio.id,
            symbol: order.symbol,
            instrumentCurrency: order.instrumentCurrency,
            quantity: nextPos.quantity,
            avgEntryPrice: nextPos.avgEntryPrice,
            avgEntryFxRate: nextPos.avgEntryFxRate,
            updatedAt: nowIso,
          });

      const newCash = roundTo(portfolio.cashBalance + amounts.cashDeltaBase, 4);

      const tradeRecord: typeof trades.$inferInsert = {
        id: crypto.randomUUID(),
        portfolioId: portfolio.id,
        orderId: order.id,
        symbol: order.symbol,
        instrumentCurrency: order.instrumentCurrency,
        side: 'BUY',
        quantity: order.quantity,
        executionPrice: quote.price,
        fxRateToBase: amounts.effectiveFxRate,
        fxFeeBase: amounts.fxFeeBase,
        commissionBase: amounts.commissionBase,
        realizedPnlBase: null,
        dataSource: quote.source as QuoteSource,
        quoteTimestamp: quote.quoteTimestamp,
        notes: null,
        executedAt: nowIso,
      };

      // All writes of a fill succeed or fail together
      await this.db.batch([
        positionWrite,
        this.db
          .update(portfolios)
          .set({ cashBalance: newCash })
          .where(eq(portfolios.id, portfolio.id)),
        this.db.insert(trades).values(tradeRecord),
        this.db
          .update(orders)
          .set({ status: 'FILLED', filledAt: nowIso })
          .where(eq(orders.id, order.id)),
      ]);

      const [filledOrder] = await this.db.select().from(orders).where(eq(orders.id, order.id));
      const [createdTrade] = await this.db
        .select()
        .from(trades)
        .where(eq(trades.id, tradeRecord.id));

      return {
        filled: true,
        order: filledOrder ?? order,
        trade: createdTrade,
        guardReason: null,
      };
    }

    // SELL execution
    const [existingPos] = await this.db
      .select()
      .from(positions)
      .where(and(eq(positions.portfolioId, portfolio.id), eq(positions.symbol, order.symbol)))
      .limit(1);

    if (!existingPos || existingPos.quantity + 1e-8 < order.quantity) {
      await this.db
        .update(orders)
        .set({ status: 'REJECTED', rejectionCode: APP_ERROR_CODES.INSUFFICIENT_SHARES })
        .where(eq(orders.id, order.id));
      const [rejected] = await this.db.select().from(orders).where(eq(orders.id, order.id));
      return {
        filled: false,
        order: rejected ?? order,
        guardReason: APP_ERROR_CODES.INSUFFICIENT_SHARES,
      };
    }

    const realized = calculateRealizedPnlOnSell({
      avgEntryPrice: existingPos.avgEntryPrice,
      avgEntryFxRate: existingPos.avgEntryFxRate,
      sellQuantity: order.quantity,
      sellPrice: quote.price,
      sellMidFxRate: fx.rate,
      commissionBase: amounts.commissionBase,
      fxFeeBase: amounts.fxFeeBase,
    });

    const remainingQty = roundTo(existingPos.quantity - order.quantity, 8);
    const positionWrite =
      remainingQty <= 1e-8
        ? this.db.delete(positions).where(eq(positions.id, existingPos.id))
        : this.db
            .update(positions)
            .set({ quantity: remainingQty, updatedAt: nowIso })
            .where(eq(positions.id, existingPos.id));

    const newCash = roundTo(portfolio.cashBalance + amounts.cashDeltaBase, 4);
    const tradeRecord: typeof trades.$inferInsert = {
      id: crypto.randomUUID(),
      portfolioId: portfolio.id,
      orderId: order.id,
      symbol: order.symbol,
      instrumentCurrency: order.instrumentCurrency,
      side: 'SELL',
      quantity: order.quantity,
      executionPrice: quote.price,
      fxRateToBase: amounts.effectiveFxRate,
      fxFeeBase: amounts.fxFeeBase,
      commissionBase: amounts.commissionBase,
      realizedPnlBase: realized.netPnlBase,
      dataSource: quote.source as QuoteSource,
      quoteTimestamp: quote.quoteTimestamp,
      notes: null,
      executedAt: nowIso,
    };

    await this.db.batch([
      positionWrite,
      this.db
        .update(portfolios)
        .set({ cashBalance: newCash })
        .where(eq(portfolios.id, portfolio.id)),
      this.db.insert(trades).values(tradeRecord),
      this.db
        .update(orders)
        .set({ status: 'FILLED', filledAt: nowIso })
        .where(eq(orders.id, order.id)),
    ]);

    const [filledOrder] = await this.db.select().from(orders).where(eq(orders.id, order.id));
    const [createdTrade] = await this.db
      .select()
      .from(trades)
      .where(eq(trades.id, tradeRecord.id));

    return {
      filled: true,
      order: filledOrder ?? order,
      trade: createdTrade,
      guardReason: null,
    };
  }

  /**
   * Cancels a PENDING or OPEN order belonging to the current user.
   */
  public async cancelOrder(orderId: string) {
    return this.runExclusive(() => this.cancelActiveOrder(orderId));
  }

  private async cancelActiveOrder(orderId: string) {
    const [order] = await this.db
      .select()
      .from(orders)
      .where(eq(orders.id, orderId))
      .limit(1);

    if (!order) {
      throw new DomainError(APP_ERROR_CODES.ORDER_NOT_FOUND, 404);
    }

    const [portfolio] = await this.db
      .select()
      .from(portfolios)
      .where(
        and(eq(portfolios.id, order.portfolioId), eq(portfolios.userId, LOCAL_DEFAULT_USER_ID)),
      )
      .limit(1);

    if (!portfolio) {
      throw new DomainError(APP_ERROR_CODES.ORDER_NOT_FOUND, 404);
    }

    if (order.status !== 'PENDING' && order.status !== 'OPEN') {
      throw new DomainError(APP_ERROR_CODES.ORDER_NOT_CANCELLABLE, 400);
    }

    await this.db
      .update(orders)
      .set({ status: 'CANCELLED' })
      .where(eq(orders.id, order.id));

    const [cancelled] = await this.db.select().from(orders).where(eq(orders.id, order.id));
    return cancelled;
  }

  /**
   * Checks all PENDING and OPEN orders and executes any whose market & price conditions are now met.
   */
  public async processPendingOrders(): Promise<{ checked: number; filled: number }> {
    const activeOrders = await this.db
      .select()
      .from(orders)
      .where(inArray(orders.status, ['PENDING', 'OPEN']))
      .orderBy(desc(orders.createdAt));

    let filled = 0;
    for (const order of activeOrders) {
      const result = await this.tryExecuteOrder(order.id);
      if (result.filled) {
        filled += 1;
      }
    }

    return { checked: activeOrders.length, filled };
  }

  private isPriceTriggered(
    type: OrderType,
    side: OrderSide,
    marketPrice: number,
    limitPrice: number | null,
    stopPrice: number | null,
  ): boolean {
    switch (type) {
      case 'MARKET':
        return true;
      case 'LIMIT':
        if (limitPrice == null) return false;
        return side === 'BUY' ? marketPrice <= limitPrice : marketPrice >= limitPrice;
      case 'STOP':
        if (stopPrice == null) return false;
        return side === 'SELL' ? marketPrice <= stopPrice : marketPrice >= stopPrice;
      case 'STOP_LIMIT':
        if (stopPrice == null || limitPrice == null) return false;
        return side === 'SELL'
          ? marketPrice <= stopPrice && marketPrice >= limitPrice
          : marketPrice >= stopPrice && marketPrice <= limitPrice;
      default:
        return false;
    }
  }
}

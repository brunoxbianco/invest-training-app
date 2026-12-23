import crypto from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import {
  APP_ERROR_CODES,
  calculateOrderExecutionAmounts,
  calculateRealizedPnlOnSell,
  calculateUpdatedPositionOnBuy,
  roundTo,
  type AppErrorCode,
  type CurrencyCode,
  type OrderSide,
  type QuoteSource,
} from '@invest/shared';
import type { AppDb } from '../db/client.js';
import { orders, portfolios, positions, trades, userSettings } from '../db/schema.js';

export interface FillDetails {
  price: number;
  fxRate: number;
  /** When the trade happened, in UTC ms */
  atMs: number;
  source: QuoteSource;
  quoteTimestamp: number;
}

export interface FillResult {
  trade: typeof trades.$inferSelect | null;
  /** Set when the order was rejected instead of filled */
  rejection: AppErrorCode | null;
}

/**
 * Turns an order into a trade: checks cash or shares and writes everything at once.
 * The caller must hold the engine's queue.
 */
export async function fillOrder(
  db: AppDb,
  order: typeof orders.$inferSelect,
  portfolio: typeof portfolios.$inferSelect,
  settings: typeof userSettings.$inferSelect,
  fill: FillDetails,
): Promise<FillResult> {
  const side = order.side as OrderSide;
  const amounts = calculateOrderExecutionAmounts({
    side,
    quantity: order.quantity,
    executionPrice: fill.price,
    instrumentCurrency: order.instrumentCurrency as CurrencyCode,
    baseCurrency: portfolio.baseCurrency as CurrencyCode,
    midFxRate: fill.fxRate,
    fxSpreadPercent: settings.fxSpreadPercent,
    enableCommissions: settings.enableCommissions,
    commissionFlatBase: settings.commissionFlatBase,
    commissionPercent: settings.commissionPercent,
  });
  const at = new Date(fill.atMs).toISOString();

  const reject = async (code: AppErrorCode): Promise<FillResult> => {
    await db
      .update(orders)
      .set({ status: 'REJECTED', rejectionCode: code })
      .where(eq(orders.id, order.id));
    return { trade: null, rejection: code };
  };

  const [position] = await db
    .select()
    .from(positions)
    .where(and(eq(positions.portfolioId, portfolio.id), eq(positions.symbol, order.symbol)))
    .limit(1);

  let positionWrite;
  let realizedPnlBase: number | null = null;

  if (side === 'BUY') {
    if (portfolio.cashBalance + amounts.cashDeltaBase < -0.0001) {
      return reject(APP_ERROR_CODES.INSUFFICIENT_FUNDS);
    }
    const next = calculateUpdatedPositionOnBuy(
      position ?? null,
      order.quantity,
      fill.price,
      fill.fxRate,
    );
    positionWrite = position
      ? db
          .update(positions)
          .set({
            quantity: next.quantity,
            avgEntryPrice: next.avgEntryPrice,
            avgEntryFxRate: next.avgEntryFxRate,
            updatedAt: at,
          })
          .where(eq(positions.id, position.id))
      : db.insert(positions).values({
          id: crypto.randomUUID(),
          portfolioId: portfolio.id,
          symbol: order.symbol,
          instrumentCurrency: order.instrumentCurrency,
          quantity: next.quantity,
          avgEntryPrice: next.avgEntryPrice,
          avgEntryFxRate: next.avgEntryFxRate,
          updatedAt: at,
        });
  } else {
    if (!position || position.quantity + 1e-8 < order.quantity) {
      return reject(APP_ERROR_CODES.INSUFFICIENT_SHARES);
    }
    realizedPnlBase = calculateRealizedPnlOnSell({
      avgEntryPrice: position.avgEntryPrice,
      avgEntryFxRate: position.avgEntryFxRate,
      sellQuantity: order.quantity,
      sellPrice: fill.price,
      sellMidFxRate: fill.fxRate,
      commissionBase: amounts.commissionBase,
      fxFeeBase: amounts.fxFeeBase,
    }).netPnlBase;
    const remaining = roundTo(position.quantity - order.quantity, 8);
    positionWrite =
      remaining <= 1e-8
        ? db.delete(positions).where(eq(positions.id, position.id))
        : db
            .update(positions)
            .set({ quantity: remaining, updatedAt: at })
            .where(eq(positions.id, position.id));
  }

  const trade: typeof trades.$inferInsert = {
    id: crypto.randomUUID(),
    portfolioId: portfolio.id,
    orderId: order.id,
    symbol: order.symbol,
    instrumentCurrency: order.instrumentCurrency,
    side,
    quantity: order.quantity,
    executionPrice: fill.price,
    fxRateToBase: amounts.effectiveFxRate,
    fxFeeBase: amounts.fxFeeBase,
    commissionBase: amounts.commissionBase,
    realizedPnlBase,
    dataSource: fill.source,
    quoteTimestamp: fill.quoteTimestamp,
    notes: null,
    executedAt: at,
  };

  // All writes of a fill succeed or fail together
  await db.batch([
    positionWrite,
    db
      .update(portfolios)
      .set({ cashBalance: roundTo(portfolio.cashBalance + amounts.cashDeltaBase, 4) })
      .where(eq(portfolios.id, portfolio.id)),
    db.insert(trades).values(trade),
    db
      .update(orders)
      .set({ status: 'FILLED', filledAt: at, checkedUntil: fill.atMs, replayIssue: null })
      .where(eq(orders.id, order.id)),
  ]);

  const [created] = await db.select().from(trades).where(eq(trades.id, trade.id));
  return { trade: created ?? null, rejection: null };
}

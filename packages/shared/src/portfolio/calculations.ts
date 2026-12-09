import type { CurrencyCode } from '../types/market.js';
import type { OrderSide } from '../types/trading.js';

/**
 * Rounds a number to a fixed number of decimal places to avoid IEEE 754 drift.
 */
export function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

export interface FxConversionResult {
  /** Effective FX rate applied to the trade (including spread if applicable) */
  effectiveRate: number;
  /** Explicit FX spread cost expressed in portfolio base currency */
  fxFeeBase: number;
}

/**
 * Computes effective FX rate and FX spread fee in base currency.
 * When instrumentCurrency === baseCurrency, rate is 1 and fee is 0.
 * - On BUY: user buys foreign currency, so effective rate is slightly higher (+spread).
 * - On SELL: user sells foreign currency, so effective rate is slightly lower (-spread).
 */
export function calculateFxConversion(params: {
  instrumentCurrency: CurrencyCode;
  baseCurrency: CurrencyCode;
  midFxRate: number;
  side: OrderSide;
  notionalInstrument: number;
  fxSpreadPercent: number;
}): FxConversionResult {
  const {
    instrumentCurrency,
    baseCurrency,
    midFxRate,
    side,
    notionalInstrument,
    fxSpreadPercent,
  } = params;

  if (instrumentCurrency === baseCurrency) {
    return { effectiveRate: 1, fxFeeBase: 0 };
  }

  const spreadFraction = Math.max(0, fxSpreadPercent) / 100;
  const effectiveRate =
    side === 'BUY'
      ? midFxRate * (1 + spreadFraction)
      : midFxRate * (1 - spreadFraction);

  const fxFeeBase = roundTo(notionalInstrument * midFxRate * spreadFraction, 4);

  return {
    effectiveRate: roundTo(effectiveRate, 6),
    fxFeeBase,
  };
}

/**
 * Calculates broker commission in portfolio base currency.
 */
export function calculateCommissionBase(params: {
  notionalBase: number;
  enableCommissions: boolean;
  commissionFlatBase: number;
  commissionPercent: number;
}): number {
  const { notionalBase, enableCommissions, commissionFlatBase, commissionPercent } = params;
  if (!enableCommissions) {
    return 0;
  }
  const percentCost = notionalBase * (Math.max(0, commissionPercent) / 100);
  return roundTo(Math.max(0, commissionFlatBase) + percentCost, 4);
}

export interface OrderExecutionAmounts {
  notionalInstrument: number;
  notionalBaseAtMid: number;
  effectiveFxRate: number;
  fxFeeBase: number;
  commissionBase: number;
  /**
   * Signed cash impact in portfolio base currency:
   * - Negative for BUY (cash leaves portfolio)
   * - Positive for SELL (cash enters portfolio)
   */
  cashDeltaBase: number;
}

/**
 * Calculates full cash flow breakdown for executing a BUY or SELL order.
 */
export function calculateOrderExecutionAmounts(params: {
  side: OrderSide;
  quantity: number;
  executionPrice: number;
  instrumentCurrency: CurrencyCode;
  baseCurrency: CurrencyCode;
  midFxRate: number;
  fxSpreadPercent: number;
  enableCommissions: boolean;
  commissionFlatBase: number;
  commissionPercent: number;
}): OrderExecutionAmounts {
  const notionalInstrument = roundTo(params.quantity * params.executionPrice, 6);
  const effectiveMidRate =
    params.instrumentCurrency === params.baseCurrency ? 1 : params.midFxRate;
  const notionalBaseAtMid = roundTo(notionalInstrument * effectiveMidRate, 4);

  const { effectiveRate, fxFeeBase } = calculateFxConversion({
    instrumentCurrency: params.instrumentCurrency,
    baseCurrency: params.baseCurrency,
    midFxRate: effectiveMidRate,
    side: params.side,
    notionalInstrument,
    fxSpreadPercent: params.fxSpreadPercent,
  });

  const commissionBase = calculateCommissionBase({
    notionalBase: notionalBaseAtMid,
    enableCommissions: params.enableCommissions,
    commissionFlatBase: params.commissionFlatBase,
    commissionPercent: params.commissionPercent,
  });

  const cashDeltaBase =
    params.side === 'BUY'
      ? roundTo(-(notionalBaseAtMid + fxFeeBase + commissionBase), 4)
      : roundTo(notionalBaseAtMid - fxFeeBase - commissionBase, 4);

  return {
    notionalInstrument,
    notionalBaseAtMid,
    effectiveFxRate: effectiveRate,
    fxFeeBase,
    commissionBase,
    cashDeltaBase,
  };
}

export interface PositionCostBasis {
  quantity: number;
  avgEntryPrice: number;
  avgEntryFxRate: number;
}

/**
 * Updates position quantity, weighted average entry price, and weighted average entry FX rate
 * after a BUY execution.
 */
export function calculateUpdatedPositionOnBuy(
  existing: PositionCostBasis | null,
  buyQuantity: number,
  buyPrice: number,
  buyFxRate: number,
): PositionCostBasis {
  if (!existing || existing.quantity <= 0) {
    return {
      quantity: roundTo(buyQuantity, 8),
      avgEntryPrice: roundTo(buyPrice, 6),
      avgEntryFxRate: roundTo(buyFxRate, 6),
    };
  }

  const totalQty = existing.quantity + buyQuantity;
  const prevInstrumentCost = existing.quantity * existing.avgEntryPrice;
  const newInstrumentCost = buyQuantity * buyPrice;
  const totalInstrumentCost = prevInstrumentCost + newInstrumentCost;

  const avgEntryPrice = totalInstrumentCost / totalQty;

  const prevBaseCost = prevInstrumentCost * existing.avgEntryFxRate;
  const newBaseCost = newInstrumentCost * buyFxRate;
  const avgEntryFxRate =
    totalInstrumentCost > 0 ? (prevBaseCost + newBaseCost) / totalInstrumentCost : buyFxRate;

  return {
    quantity: roundTo(totalQty, 8),
    avgEntryPrice: roundTo(avgEntryPrice, 6),
    avgEntryFxRate: roundTo(avgEntryFxRate, 6),
  };
}

export interface PnlDecomposition {
  /** Cost basis in portfolio base currency */
  costBasisBase: number;
  /** Market value / gross proceeds in portfolio base currency at mid FX rate */
  marketValueBase: number;
  /** P&L attributable purely to the instrument's price change (evaluated at current FX rate) */
  stockPnlBase: number;
  /** P&L attributable purely to FX rate movement on original instrument cost */
  fxPnlBase: number;
  /** Gross P&L before fees (exact identity: stockPnlBase + fxPnlBase) */
  grossPnlBase: number;
  /** Net P&L after commissions and FX fees */
  netPnlBase: number;
  /** Net return percentage relative to cost basis */
  netPnlPercent: number;
}

/**
 * Computes realized P&L decomposition on a SELL trade.
 * Satisfies the exact identity: stockPnlBase + fxPnlBase === grossPnlBase.
 */
export function calculateRealizedPnlOnSell(params: {
  avgEntryPrice: number;
  avgEntryFxRate: number;
  sellQuantity: number;
  sellPrice: number;
  sellMidFxRate: number;
  commissionBase: number;
  fxFeeBase: number;
}): PnlDecomposition {
  const {
    avgEntryPrice,
    avgEntryFxRate,
    sellQuantity,
    sellPrice,
    sellMidFxRate,
    commissionBase,
    fxFeeBase,
  } = params;

  const costBasisBase = roundTo(sellQuantity * avgEntryPrice * avgEntryFxRate, 4);
  const marketValueBase = roundTo(sellQuantity * sellPrice * sellMidFxRate, 4);

  const stockPnlBase = roundTo(sellQuantity * (sellPrice - avgEntryPrice) * sellMidFxRate, 4);
  const fxPnlBase = roundTo(sellQuantity * avgEntryPrice * (sellMidFxRate - avgEntryFxRate), 4);
  const grossPnlBase = roundTo(marketValueBase - costBasisBase, 4);
  const netPnlBase = roundTo(grossPnlBase - commissionBase - fxFeeBase, 4);
  const netPnlPercent = costBasisBase > 0 ? roundTo((netPnlBase / costBasisBase) * 100, 2) : 0;

  return {
    costBasisBase,
    marketValueBase,
    stockPnlBase,
    fxPnlBase,
    grossPnlBase,
    netPnlBase,
    netPnlPercent,
  };
}

/**
 * Computes unrealized P&L decomposition for an open position.
 */
export function calculateUnrealizedPositionPnl(params: {
  quantity: number;
  avgEntryPrice: number;
  avgEntryFxRate: number;
  currentPrice: number;
  currentFxRate: number;
}): PnlDecomposition {
  return calculateRealizedPnlOnSell({
    avgEntryPrice: params.avgEntryPrice,
    avgEntryFxRate: params.avgEntryFxRate,
    sellQuantity: params.quantity,
    sellPrice: params.currentPrice,
    sellMidFxRate: params.currentFxRate,
    commissionBase: 0,
    fxFeeBase: 0,
  });
}

export interface PortfolioPositionAllocation {
  symbol: string;
  marketValueBase: number;
  weightPercent: number;
}

export interface PortfolioSummaryMetrics {
  cashBalance: number;
  positionsValue: number;
  totalEquity: number;
  totalUnrealizedPnlBase: number;
  totalUnrealizedPnlPercent: number;
  totalReturnBase: number;
  totalReturnPercent: number;
  allocations: PortfolioPositionAllocation[];
}

/**
 * Aggregates portfolio-level valuation, returns, and position weights.
 */
export function calculatePortfolioSummary(params: {
  initialCash: number;
  cashBalance: number;
  positions: Array<{
    symbol: string;
    costBasisBase: number;
    marketValueBase: number;
    unrealizedPnlBase: number;
  }>;
}): PortfolioSummaryMetrics {
  const positionsValue = roundTo(
    params.positions.reduce((sum, p) => sum + p.marketValueBase, 0),
    4,
  );
  const totalCostBasis = roundTo(
    params.positions.reduce((sum, p) => sum + p.costBasisBase, 0),
    4,
  );
  const totalUnrealizedPnlBase = roundTo(
    params.positions.reduce((sum, p) => sum + p.unrealizedPnlBase, 0),
    4,
  );
  const totalEquity = roundTo(params.cashBalance + positionsValue, 4);
  const totalReturnBase = roundTo(totalEquity - params.initialCash, 4);
  const totalReturnPercent =
    params.initialCash > 0 ? roundTo((totalReturnBase / params.initialCash) * 100, 2) : 0;
  const totalUnrealizedPnlPercent =
    totalCostBasis > 0 ? roundTo((totalUnrealizedPnlBase / totalCostBasis) * 100, 2) : 0;

  const allocations: PortfolioPositionAllocation[] = params.positions.map((p) => ({
    symbol: p.symbol,
    marketValueBase: p.marketValueBase,
    weightPercent: totalEquity > 0 ? roundTo((p.marketValueBase / totalEquity) * 100, 2) : 0,
  }));

  return {
    cashBalance: roundTo(params.cashBalance, 4),
    positionsValue,
    totalEquity,
    totalUnrealizedPnlBase,
    totalUnrealizedPnlPercent,
    totalReturnBase,
    totalReturnPercent,
    allocations,
  };
}

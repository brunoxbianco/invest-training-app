import { describe, expect, it } from 'vitest';
import {
  calculateCommissionBase,
  calculateFxConversion,
  calculateOrderExecutionAmounts,
  calculatePortfolioSummary,
  calculateRealizedPnlOnSell,
  calculateUnrealizedPositionPnl,
  calculateUpdatedPositionOnBuy,
} from './calculations.js';
import { PlaceOrderSchema } from '../types/trading.js';

describe('calculateFxConversion', () => {
  it('returns rate 1 and 0 fee when instrument and portfolio share the same currency', () => {
    const result = calculateFxConversion({
      instrumentCurrency: 'USD',
      baseCurrency: 'USD',
      midFxRate: 4.0,
      side: 'BUY',
      notionalInstrument: 1000,
      fxSpreadPercent: 0.5,
    });
    expect(result).toEqual({ effectiveRate: 1, fxFeeBase: 0 });
  });

  it('applies positive FX spread on BUY and negative FX spread on SELL', () => {
    const buy = calculateFxConversion({
      instrumentCurrency: 'USD',
      baseCurrency: 'PLN',
      midFxRate: 4.0,
      side: 'BUY',
      notionalInstrument: 100,
      fxSpreadPercent: 0.5,
    });
    expect(buy.effectiveRate).toBe(4.02);
    expect(buy.fxFeeBase).toBe(2);

    const sell = calculateFxConversion({
      instrumentCurrency: 'USD',
      baseCurrency: 'PLN',
      midFxRate: 4.0,
      side: 'SELL',
      notionalInstrument: 100,
      fxSpreadPercent: 0.5,
    });
    expect(sell.effectiveRate).toBe(3.98);
    expect(sell.fxFeeBase).toBe(2);
  });
});

describe('calculateCommissionBase', () => {
  it('returns 0 when commissions are disabled', () => {
    expect(
      calculateCommissionBase({
        notionalBase: 10000,
        enableCommissions: false,
        commissionFlatBase: 5,
        commissionPercent: 0.2,
      }),
    ).toBe(0);
  });

  it('sums flat fee and percentage fee when enabled', () => {
    expect(
      calculateCommissionBase({
        notionalBase: 10000,
        enableCommissions: true,
        commissionFlatBase: 5,
        commissionPercent: 0.25,
      }),
    ).toBe(30);
  });
});

describe('calculateOrderExecutionAmounts', () => {
  it('computes cash delta for a PLN portfolio buying a USD stock with FX spread and commission', () => {
    const amounts = calculateOrderExecutionAmounts({
      side: 'BUY',
      quantity: 10,
      executionPrice: 100,
      instrumentCurrency: 'USD',
      baseCurrency: 'PLN',
      midFxRate: 4.0,
      fxSpreadPercent: 0.5,
      enableCommissions: true,
      commissionFlatBase: 10,
      commissionPercent: 0.1,
    });

    // Notional = 1000 USD = 4000 PLN at mid; FX fee = 20 PLN; commission = 10 + 4 = 14 PLN
    expect(amounts.notionalInstrument).toBe(1000);
    expect(amounts.notionalBaseAtMid).toBe(4000);
    expect(amounts.fxFeeBase).toBe(20);
    expect(amounts.commissionBase).toBe(14);
    expect(amounts.cashDeltaBase).toBe(-4034);
  });

  it('computes positive cash delta on SELL minus fees', () => {
    const amounts = calculateOrderExecutionAmounts({
      side: 'SELL',
      quantity: 10,
      executionPrice: 90,
      instrumentCurrency: 'USD',
      baseCurrency: 'PLN',
      midFxRate: 4.0,
      fxSpreadPercent: 0.5,
      enableCommissions: true,
      commissionFlatBase: 0,
      commissionPercent: 0.2,
    });

    // Notional = 900 USD = 3600 PLN; FX fee = 18 PLN; commission = 7.2 PLN; cash = 3574.8 PLN
    expect(amounts.cashDeltaBase).toBe(3574.8);
  });
});

describe('calculateUpdatedPositionOnBuy', () => {
  it('creates initial position cost basis when none exists', () => {
    const pos = calculateUpdatedPositionOnBuy(null, 5, 100, 4.0);
    expect(pos).toEqual({
      quantity: 5,
      avgEntryPrice: 100,
      avgEntryFxRate: 4.0,
    });
  });

  it('computes weighted average entry price and weighted average FX rate across multiple buys', () => {
    const first = calculateUpdatedPositionOnBuy(null, 10, 100, 4.0); // 1000 USD = 4000 PLN
    const second = calculateUpdatedPositionOnBuy(first, 10, 200, 4.3); // 2000 USD = 8600 PLN
    // Total: 20 shares, 3000 USD => avgPrice = 150 USD
    // Total PLN cost = 12600 PLN / 3000 USD => avgEntryFxRate = 4.2
    expect(second.quantity).toBe(20);
    expect(second.avgEntryPrice).toBe(150);
    expect(second.avgEntryFxRate).toBe(4.2);
  });
});

describe('calculateRealizedPnlOnSell & FX decomposition', () => {
  it('satisfies stockPnlBase + fxPnlBase === grossPnlBase with stock gain and FX loss', () => {
    // Bought 10 shares at 100 USD when USD/PLN = 4.20 (cost = 4200 PLN)
    // Sold 10 shares at 120 USD when USD/PLN = 3.90 (proceeds = 4680 PLN)
    const pnl = calculateRealizedPnlOnSell({
      avgEntryPrice: 100,
      avgEntryFxRate: 4.2,
      sellQuantity: 10,
      sellPrice: 120,
      sellMidFxRate: 3.9,
      commissionBase: 10,
      fxFeeBase: 5,
    });

    expect(pnl.costBasisBase).toBe(4200);
    expect(pnl.marketValueBase).toBe(4680);
    expect(pnl.grossPnlBase).toBe(480);
    // Stock gain: 10 * (120 - 100) * 3.90 = +780 PLN
    expect(pnl.stockPnlBase).toBe(780);
    // FX loss on original 1000 USD: 10 * 100 * (3.90 - 4.20) = -300 PLN
    expect(pnl.fxPnlBase).toBe(-300);
    expect(pnl.stockPnlBase + pnl.fxPnlBase).toBe(pnl.grossPnlBase);
    expect(pnl.netPnlBase).toBe(465);
    expect(pnl.netPnlPercent).toBe(11.07);
  });

  it('calculates Monday gap-down loss accurately (150 USD -> 90 USD)', () => {
    const pnl = calculateUnrealizedPositionPnl({
      quantity: 10,
      avgEntryPrice: 150,
      avgEntryFxRate: 1,
      currentPrice: 90,
      currentFxRate: 1,
    });
    expect(pnl.costBasisBase).toBe(1500);
    expect(pnl.marketValueBase).toBe(900);
    expect(pnl.stockPnlBase).toBe(-600);
    expect(pnl.fxPnlBase).toBe(0);
    expect(pnl.netPnlPercent).toBe(-40);
  });
});

describe('calculatePortfolioSummary', () => {
  it('aggregates equity, unrealized P&L, total return, and position weights', () => {
    const summary = calculatePortfolioSummary({
      initialCash: 10000,
      cashBalance: 2500,
      positions: [
        { symbol: 'AAPL', costBasisBase: 4000, marketValueBase: 5000, unrealizedPnlBase: 1000 },
        { symbol: 'SPY', costBasisBase: 3500, marketValueBase: 2500, unrealizedPnlBase: -1000 },
      ],
    });

    expect(summary.positionsValue).toBe(7500);
    expect(summary.totalEquity).toBe(10000);
    expect(summary.totalUnrealizedPnlBase).toBe(0);
    expect(summary.totalReturnBase).toBe(0);
    expect(summary.allocations).toEqual([
      { symbol: 'AAPL', marketValueBase: 5000, weightPercent: 50 },
      { symbol: 'SPY', marketValueBase: 2500, weightPercent: 25 },
    ]);
  });
});

describe('PlaceOrderSchema validation', () => {
  it('requires limitPrice for LIMIT orders and normalizes symbol to uppercase', () => {
    const missingLimit = PlaceOrderSchema.safeParse({
      portfolioId: 'p1',
      symbol: 'aapl',
      side: 'BUY',
      type: 'LIMIT',
      quantity: 2,
    });
    expect(missingLimit.success).toBe(false);

    const validLimit = PlaceOrderSchema.safeParse({
      portfolioId: 'p1',
      symbol: ' aapl ',
      side: 'BUY',
      type: 'LIMIT',
      quantity: 2,
      limitPrice: 185.5,
    });
    expect(validLimit.success).toBe(true);
    if (validLimit.success) {
      expect(validLimit.data.symbol).toBe('AAPL');
      expect(validLimit.data.timeInForce).toBe('DAY');
    }
  });
});

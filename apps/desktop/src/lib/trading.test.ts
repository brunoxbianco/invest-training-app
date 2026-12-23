import { describe, expect, it } from 'vitest';
import { estimateOrder, quantityForAmount, rsi, sectorExposure, sma } from './trading';

const fees = {
  fxSpreadPercent: 0.5,
  enableCommissions: true,
  commissionFlatBase: 5,
  commissionPercent: 0.2,
};

describe('quantityForAmount', () => {
  it('buys as much as the amount allows without exceeding it, fees included', () => {
    const base = { price: 342.88, baseCurrency: 'PLN' as const, fxRate: 4.1494, fees };
    const quantity = quantityForAmount({ ...base, amount: 2000, fractional: true });
    const cost = -estimateOrder({ ...base, side: 'BUY', quantity }).cashDeltaBase;
    expect(cost).toBeLessThanOrEqual(2000);
    expect(cost).toBeGreaterThan(1999.8);
  });

  it('rounds down to whole shares and returns 0 when the amount is too small', () => {
    const base = { price: 100, baseCurrency: 'USD' as const, fxRate: 1, fees, fractional: false };
    expect(quantityForAmount({ ...base, amount: 350 })).toBe(3);
    expect(quantityForAmount({ ...base, amount: 4 })).toBe(0);
  });
});

describe('sectorExposure', () => {
  it('groups positions by catalog sector', () => {
    expect(
      sectorExposure([
        { symbol: 'AAPL', marketValueBase: 100 },
        { symbol: 'MSFT', marketValueBase: 50 },
        { symbol: 'VOO', marketValueBase: 40 },
        { symbol: 'ZZZZ', marketValueBase: 10 },
      ]),
    ).toEqual([
      { sector: 'tech', value: 150 },
      { sector: 'etfs', value: 40 },
      { sector: 'other', value: 10 },
    ]);
  });
});

describe('indicators', () => {
  it('computes a moving average and a bounded RSI', () => {
    expect(sma([1, 2, 3, 4], 2)).toEqual([1.5, 2.5, 3.5]);
    expect(rsi([1, 2, 3, 4], 2)).toEqual([100, 100]);
    expect(rsi([4, 3, 2], 2)).toEqual([0]);
  });
});

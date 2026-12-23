import { calculateOrderExecutionAmounts, type CurrencyCode } from '@invest/shared';
import { US_MARKET_CATALOG, type CatalogCategory } from '../data/us-catalog';

export interface Fees {
  fxSpreadPercent: number;
  enableCommissions: boolean;
  commissionFlatBase: number;
  commissionPercent: number;
}

export function estimateOrder(params: {
  side: 'BUY' | 'SELL';
  quantity: number;
  price: number;
  baseCurrency: CurrencyCode;
  fxRate: number;
  fees: Fees;
}) {
  return calculateOrderExecutionAmounts({
    side: params.side,
    quantity: params.quantity,
    executionPrice: params.price,
    instrumentCurrency: 'USD',
    baseCurrency: params.baseCurrency,
    midFxRate: params.fxRate,
    ...params.fees,
  });
}

/** Most shares whose total cost, fees included, fits into `amount` of the base currency. */
export function quantityForAmount(params: {
  amount: number;
  price: number;
  baseCurrency: CurrencyCode;
  fxRate: number;
  fees: Fees;
  fractional: boolean;
}): number {
  const { amount, price, baseCurrency, fxRate, fees, fractional } = params;
  const rate = baseCurrency === 'USD' ? 1 : fxRate;
  const spread = baseCurrency === 'USD' ? 0 : fees.fxSpreadPercent / 100;
  const percent = fees.enableCommissions ? fees.commissionPercent / 100 : 0;
  const flat = fees.enableCommissions ? fees.commissionFlatBase : 0;
  if (!(price > 0) || !(rate > 0) || !(amount > flat)) return 0;

  const exact = (amount - flat) / (price * rate * (1 + spread + percent));
  const step = fractional ? 10_000 : 1;
  return Math.floor(exact * step) / step;
}

export type Sector = CatalogCategory['id'] | 'other';

const SECTOR_BY_SYMBOL = new Map<string, Sector>(
  US_MARKET_CATALOG.flatMap((c) => c.items.map((i) => [i.symbol, c.id] as const)),
);

export function sectorOf(symbol: string): Sector {
  return SECTOR_BY_SYMBOL.get(symbol) ?? 'other';
}

/** Value held per sector, largest first. */
export function sectorExposure(
  positions: Array<{ symbol: string; marketValueBase: number }>,
): Array<{ sector: Sector; value: number }> {
  const totals = new Map<Sector, number>();
  for (const p of positions) {
    const sector = sectorOf(p.symbol);
    totals.set(sector, (totals.get(sector) ?? 0) + p.marketValueBase);
  }
  return [...totals]
    .map(([sector, value]) => ({ sector, value }))
    .sort((a, b) => b.value - a.value);
}

/** Simple moving average; the result starts at index `period - 1` of the input. */
export function sma(values: number[], period: number): number[] {
  const out: number[] = [];
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i] as number;
    if (i >= period) sum -= values[i - period] as number;
    if (i >= period - 1) out.push(sum / period);
  }
  return out;
}

/** Wilder's RSI; the result starts at index `period` of the input. */
export function rsi(values: number[], period = 14): number[] {
  const out: number[] = [];
  let gain = 0;
  let loss = 0;
  for (let i = 1; i < values.length; i++) {
    const change = (values[i] as number) - (values[i - 1] as number);
    const up = Math.max(change, 0);
    const down = Math.max(-change, 0);
    if (i <= period) {
      gain += up / period;
      loss += down / period;
    } else {
      gain = (gain * (period - 1) + up) / period;
      loss = (loss * (period - 1) + down) / period;
    }
    if (i >= period) out.push(loss === 0 ? 100 : 100 - 100 / (1 + gain / loss));
  }
  return out;
}

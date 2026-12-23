import type { Candle, CandleInterval, CurrencyCode } from '@invest/shared';
import type { MarketDataProvider } from './providers/market-data.interface.js';

export const BENCHMARK_SYMBOL = 'SPY';

const DAY_MS = 86_400_000;
const CACHE_TTL_MS = 5 * 60_000;

export interface HistoryPoint {
  recordedAt: string;
  totalEquity: number;
  /** What the initial cash would be worth if it had all gone into the benchmark. */
  benchmarkEquity?: number;
}

/** Close of the last candle that started at or before the given moment. */
function closeAt(candles: Candle[], timeMs: number): number | undefined {
  let close = candles[0]?.close;
  for (const candle of candles) {
    if (candle.time * 1000 > timeMs) break;
    close = candle.close;
  }
  return close;
}

/** The finest candles that still reach back to the start of the history. */
function candleWindow(ageMs: number): [CandleInterval, string] {
  if (ageMs <= 4 * DAY_MS) return ['15m', '5d'];
  if (ageMs <= 28 * DAY_MS) return ['1h', '1mo'];
  if (ageMs <= 360 * DAY_MS) return ['1d', '1y'];
  return ['1wk', '5y'];
}

/**
 * Adds benchmark values to a history whose first point is the initial cash.
 * The points stay unchanged when market data is missing.
 */
export function withBenchmark(
  points: HistoryPoint[],
  prices: Candle[],
  fxRates: Candle[] | null,
): HistoryPoint[] {
  const valueAt = (timeMs: number) => {
    const price = closeAt(prices, timeMs);
    const fx = fxRates ? closeAt(fxRates, timeMs) : 1;
    return price && fx ? price * fx : undefined;
  };

  const first = points[0];
  const base = first && valueAt(Date.parse(first.recordedAt));
  if (!first || !base) return points;

  return points.map((point) => {
    const value = valueAt(Date.parse(point.recordedAt));
    return value ? { ...point, benchmarkEquity: (first.totalEquity * value) / base } : point;
  });
}

/** Loads the candles for the comparison, keeping them for a few minutes. */
export function createBenchmark(marketData: MarketDataProvider, now: () => number) {
  const cache = new Map<string, { candles: Candle[]; expiresAt: number }>();

  async function load(symbol: string, interval: CandleInterval, range: string) {
    const key = `${symbol}:${interval}:${range}`;
    const cached = cache.get(key);
    if (cached && cached.expiresAt > now()) return cached.candles;
    const candles = await marketData.getCandles(symbol, interval, range).catch(() => []);
    if (candles.length === 0) return cached?.candles ?? [];
    cache.set(key, { candles, expiresAt: now() + CACHE_TTL_MS });
    return candles;
  }

  return async (points: HistoryPoint[], currency: CurrencyCode): Promise<HistoryPoint[]> => {
    const start = points[0];
    if (!start) return points;
    const [interval, range] = candleWindow(now() - Date.parse(start.recordedAt));
    const [prices, fxRates] = await Promise.all([
      load(BENCHMARK_SYMBOL, interval, range),
      currency === 'USD' ? null : load(`USD${currency}=X`, interval, range),
    ]);
    // Without the exchange rate the comparison in another currency would mislead
    if (fxRates && fxRates.length === 0) return points;
    return withBenchmark(points, prices, fxRates);
  };
}

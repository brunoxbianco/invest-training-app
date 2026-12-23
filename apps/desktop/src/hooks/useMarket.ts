import { useState } from 'react';
import type { Candle, CandleInterval, CurrencyCode, Quote } from '@invest/shared';
import { apiClient } from '../api/client';
import { usePolling } from './usePolling';

export const TIMEFRAMES = [
  { id: '1D', interval: '5m', range: '1d' },
  { id: '1W', interval: '15m', range: '5d' },
  { id: '1M', interval: '1h', range: '1mo' },
  { id: '3M', interval: '1d', range: '3mo' },
  { id: '1Y', interval: '1d', range: '1y' },
  { id: '5Y', interval: '1wk', range: '5y' },
] as const satisfies ReadonlyArray<{ id: string; interval: CandleInterval; range: string }>;

export type TimeframeId = (typeof TIMEFRAMES)[number]['id'];

/** Live quote, candles and FX rate for one instrument. */
export function useMarket(symbol: string, baseCurrency: CurrencyCode, timeframeId: TimeframeId) {
  // Kept per symbol, range and currency, so a late response can never replace newer data
  const [quotes, setQuotes] = useState<Record<string, Quote | null>>({});
  const [candles, setCandles] = useState<Record<string, Candle[]>>({});
  const [rates, setRates] = useState<Partial<Record<CurrencyCode, number>>>({});

  const timeframe = TIMEFRAMES.find((t) => t.id === timeframeId) ?? TIMEFRAMES[3];
  const chartKey = `${symbol}:${timeframe.id}`;

  usePolling(
    () =>
      void apiClient.getQuote(symbol).then(
        (quote) => setQuotes((prev) => ({ ...prev, [symbol]: quote })),
        () => setQuotes((prev) => ({ ...prev, [symbol]: null })),
      ),
    10_000,
    symbol,
  );
  usePolling(
    () =>
      void apiClient.getCandles(symbol, timeframe.interval, timeframe.range).then(
        (list) => setCandles((prev) => ({ ...prev, [chartKey]: list })),
        // A failed refresh keeps the chart that is already there
        () => setCandles((prev) => ({ ...prev, [chartKey]: prev[chartKey] ?? [] })),
      ),
    60_000,
    chartKey,
  );
  usePolling(
    () =>
      void apiClient.getFxRate('USD', baseCurrency).then(
        (fx) => setRates((prev) => ({ ...prev, [baseCurrency]: fx.rate })),
        () => undefined,
      ),
    60_000,
    baseCurrency,
  );

  return {
    chartKey,
    quote: quotes[symbol] ?? null,
    candles: candles[chartKey] ?? null,
    fxRate: baseCurrency === 'USD' ? 1 : (rates[baseCurrency] ?? null),
  };
}

import {
  SUPPORTED_CURRENCIES,
  type AssetType,
  type Candle,
  type CandleInterval,
  type CurrencyCode,
  type FxRate,
  type InstrumentSummary,
  type Quote,
} from '@invest/shared';
import type { BarInterval, HistoricalBars } from './market-data.interface.js';

interface YahooChartResponse {
  chart?: {
    result?: Array<{
      meta?: {
        symbol?: string;
        currency?: string;
        regularMarketPrice?: number;
        chartPreviousClose?: number;
        previousClose?: number;
        regularMarketTime?: number;
      };
      timestamp?: number[];
      events?: { splits?: Record<string, { date?: number }> };
      indicators?: {
        quote?: Array<{
          open?: Array<number | null>;
          high?: Array<number | null>;
          low?: Array<number | null>;
          close?: Array<number | null>;
          volume?: Array<number | null>;
        }>;
      };
    }>;
  };
}

interface YahooSearchResponse {
  quotes?: Array<{
    symbol?: string;
    shortname?: string;
    longname?: string;
    exchange?: string;
    quoteType?: string;
  }>;
}

const DEFAULT_RANGE_BY_INTERVAL: Record<CandleInterval, string> = {
  '1m': '1d',
  '5m': '5d',
  '15m': '5d',
  '1h': '1mo',
  '1d': '6mo',
  '1wk': '5y',
};

const US_EXCHANGES = new Set(['NMS', 'NYQ', 'PCX', 'ASE', 'NGM', 'NCM', 'BTS', 'NASDAQ', 'NYSE']);

function toCurrencyCode(raw: string | undefined): CurrencyCode {
  const upper = (raw ?? 'USD').toUpperCase();
  return (SUPPORTED_CURRENCIES as readonly string[]).includes(upper)
    ? (upper as CurrencyCode)
    : 'USD';
}

function toAssetType(quoteType: string | undefined): AssetType {
  if (quoteType === 'ETF') return 'ETF';
  if (quoteType === 'INDEX') return 'INDEX';
  return 'STOCK';
}

type YahooChartResult = NonNullable<NonNullable<YahooChartResponse['chart']>['result']>[number];

/** Skips the incomplete rows Yahoo leaves as nulls. */
function toCandles(result: YahooChartResult): Candle[] {
  const timestamps = result.timestamp ?? [];
  const quoteData = result.indicators?.quote?.[0];
  if (!quoteData) return [];

  const candles: Candle[] = [];
  for (let i = 0; i < timestamps.length; i++) {
    const time = timestamps[i];
    const open = quoteData.open?.[i];
    const high = quoteData.high?.[i];
    const low = quoteData.low?.[i];
    const close = quoteData.close?.[i];
    const volume = quoteData.volume?.[i] ?? 0;

    if (
      time == null ||
      open == null ||
      high == null ||
      low == null ||
      close == null ||
      !Number.isFinite(close)
    ) {
      continue;
    }

    candles.push({
      time,
      open,
      high,
      low,
      close,
      volume: Number.isFinite(volume) ? volume : 0,
    });
  }
  return candles;
}

/**
 * Yahoo Finance public JSON provider for historical OHLCV candles, symbol search,
 * FX rates, and fallback quotes when Finnhub API key is not configured.
 */
export class YahooFinanceProvider {
  private readonly userAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) InvestTrainingApp/0.1';

  public async fetchQuote(symbol: string): Promise<Quote | null> {
    const normalized = symbol.toUpperCase();
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(normalized)}?interval=1m&range=1d`;

    const response = await fetch(url, {
      headers: {
        Accept: 'application/json',
        'User-Agent': this.userAgent,
      },
      signal: AbortSignal.timeout(8000),
    });

    if (!response.ok) {
      return null;
    }

    const payload = (await response.json()) as YahooChartResponse;
    const result = payload.chart?.result?.[0];
    const meta = result?.meta;
    if (!meta || !Number.isFinite(meta.regularMarketPrice) || (meta.regularMarketPrice ?? 0) <= 0) {
      return null;
    }

    const price = meta.regularMarketPrice as number;
    const previousClose = meta.chartPreviousClose ?? meta.previousClose ?? price;
    const change = price - previousClose;
    const changePercent = previousClose > 0 ? (change / previousClose) * 100 : 0;
    const quoteTimestamp =
      meta.regularMarketTime && Number.isFinite(meta.regularMarketTime)
        ? meta.regularMarketTime * 1000
        : Date.now();

    return {
      symbol: normalized,
      price,
      currency: toCurrencyCode(meta.currency),
      previousClose,
      change,
      changePercent,
      quoteTimestamp,
      receivedAt: Date.now(),
      source: 'yahoo',
      isLive: false,
    };
  }

  public async fetchCandles(
    symbol: string,
    interval: CandleInterval,
    range?: string,
  ): Promise<Candle[]> {
    const normalized = symbol.toUpperCase();
    const effectiveRange = range ?? DEFAULT_RANGE_BY_INTERVAL[interval];
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(normalized)}?interval=${encodeURIComponent(interval)}&range=${encodeURIComponent(effectiveRange)}`;

    const response = await fetch(url, {
      headers: {
        Accept: 'application/json',
        'User-Agent': this.userAgent,
      },
      signal: AbortSignal.timeout(10_000),
    });

    if (!response.ok) {
      return [];
    }

    const payload = (await response.json()) as YahooChartResponse;
    const result = payload.chart?.result?.[0];
    return result ? toCandles(result) : [];
  }

  public async fetchBars(
    symbol: string,
    interval: BarInterval,
    fromMs: number,
    toMs: number,
  ): Promise<HistoricalBars> {
    // Yahoo writes share classes with a dash: BRK.B is BRK-B
    const ticker = encodeURIComponent(symbol.toUpperCase().replace('.', '-'));
    // One request may cover only 8 days of 1-minute bars
    const window = interval === '1m' ? 7 * 86_400_000 : toMs - fromMs;
    const bars: Candle[] = [];
    const splits: number[] = [];

    for (let start = fromMs; start < toMs; start += window) {
      const end = Math.min(start + window, toMs);
      const url =
        `https://query1.finance.yahoo.com/v8/finance/chart/${ticker}?interval=${interval}` +
        `&period1=${Math.floor(start / 1000)}&period2=${Math.ceil(end / 1000)}` +
        `&includePrePost=true&events=splits`;
      const response = await fetch(url, {
        headers: { Accept: 'application/json', 'User-Agent': this.userAgent },
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) {
        throw new Error(`Yahoo returned ${response.status} for ${symbol} ${interval} bars`);
      }
      const payload = (await response.json()) as YahooChartResponse;
      const result = payload.chart?.result?.[0];
      if (!result) {
        throw new Error(`Yahoo returned no data for ${symbol}`);
      }
      // Yahoo can append the current price as an extra bar outside the requested period
      bars.push(...toCandles(result).filter((c) => c.time * 1000 >= start && c.time * 1000 < end));
      for (const split of Object.values(result.events?.splits ?? {})) {
        if (split.date) splits.push(split.date * 1000);
      }
    }

    return { bars, splits };
  }

  public async searchSymbols(query: string): Promise<InstrumentSummary[]> {
    const trimmed = query.trim();
    if (!trimmed) {
      return [];
    }

    const url = `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(trimmed)}&quotesCount=15&newsCount=0`;
    const response = await fetch(url, {
      headers: {
        Accept: 'application/json',
        'User-Agent': this.userAgent,
      },
      signal: AbortSignal.timeout(8000),
    });

    if (!response.ok) {
      return [];
    }

    const payload = (await response.json()) as YahooSearchResponse;
    const items = payload.quotes ?? [];

    return items
      .filter((q) => {
        if (!q.symbol) return false;
        const isSupportedType = q.quoteType === 'EQUITY' || q.quoteType === 'ETF';
        const isUsExchange = q.exchange ? US_EXCHANGES.has(q.exchange) : false;
        return isSupportedType && isUsExchange;
      })
      .slice(0, 10)
      .map((q) => ({
        symbol: (q.symbol as string).toUpperCase(),
        name: q.longname ?? q.shortname ?? (q.symbol as string),
        exchange: q.exchange ?? 'US',
        assetType: toAssetType(q.quoteType),
        currency: 'USD' as const,
      }));
  }

  public async fetchFxRate(from: CurrencyCode, to: CurrencyCode): Promise<FxRate | null> {
    if (from === to) {
      return {
        from,
        to,
        rate: 1,
        timestamp: Date.now(),
        source: 'identity',
      };
    }

    const ticker = `${from}${to}=X`;
    const quote = await this.fetchQuote(ticker);
    if (!quote || quote.price <= 0) {
      return null;
    }

    return {
      from,
      to,
      rate: quote.price,
      timestamp: quote.quoteTimestamp,
      source: 'yahoo',
    };
  }
}

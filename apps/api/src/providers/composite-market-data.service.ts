import type {
  Candle,
  CandleInterval,
  CurrencyCode,
  FxRate,
  InstrumentSummary,
  Quote,
} from '@invest/shared';
import type { BarInterval, MarketDataProvider } from './market-data.interface.js';
import { FinnhubProvider } from './finnhub.provider.js';
import { YahooFinanceProvider } from './yahoo.provider.js';

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

export interface CompositeMarketDataOptions {
  finnhubApiKey?: string;
  quoteCacheTtlMs?: number;
  fxCacheTtlMs?: number;
  finnhubProvider?: FinnhubProvider;
  yahooProvider?: YahooFinanceProvider;
}

/**
 * Composite MarketDataProvider:
 * - Quotes: Finnhub WebSocket live tick -> Finnhub REST -> Yahoo Finance fallback (all with exact exchange timestamps).
 * - Historical candles, symbol search, FX rates: Yahoo Finance with short TTL caching.
 */
export class CompositeMarketDataService implements MarketDataProvider {
  private readonly finnhub: FinnhubProvider;
  private readonly yahoo: YahooFinanceProvider;
  private readonly quoteCacheTtlMs: number;
  private readonly fxCacheTtlMs: number;

  private readonly quoteCache = new Map<string, CacheEntry<Quote>>();
  private readonly fxCache = new Map<string, CacheEntry<FxRate>>();

  constructor(options: CompositeMarketDataOptions = {}) {
    this.finnhub = options.finnhubProvider ?? new FinnhubProvider(options.finnhubApiKey ?? '');
    this.yahoo = options.yahooProvider ?? new YahooFinanceProvider();
    this.quoteCacheTtlMs = options.quoteCacheTtlMs ?? 3000;
    this.fxCacheTtlMs = options.fxCacheTtlMs ?? 60_000;
  }

  public subscribeSymbol(symbol: string): void {
    this.finnhub.subscribe(symbol);
  }

  public async getQuote(symbol: string): Promise<Quote | null> {
    const normalized = symbol.toUpperCase();
    const now = Date.now();

    // 1. Prefer live WebSocket tick from Finnhub if fresher than cache TTL
    if (this.finnhub.isEnabled()) {
      this.finnhub.subscribe(normalized);
      const wsQuote = this.finnhub.getLiveStreamQuote(normalized);
      if (wsQuote && wsQuote.source === 'finnhub_ws' && now - wsQuote.receivedAt < 15_000) {
        return wsQuote;
      }
    }

    // 2. Check short-lived quote cache to avoid rate limit spikes
    const cached = this.quoteCache.get(normalized);
    if (cached && cached.expiresAt > now) {
      return cached.value;
    }

    // 3. Try Finnhub REST (real-time US trade timestamp)
    if (this.finnhub.isEnabled()) {
      try {
        const fhQuote = await this.finnhub.fetchRestQuote(normalized);
        if (fhQuote) {
          this.quoteCache.set(normalized, {
            value: fhQuote,
            expiresAt: now + this.quoteCacheTtlMs,
          });
          return fhQuote;
        }
      } catch {
        // Fall through to Yahoo fallback
      }
    }

    // 4. Fallback to Yahoo Finance chart meta quote
    try {
      const yahooQuote = await this.yahoo.fetchQuote(normalized);
      if (yahooQuote) {
        this.quoteCache.set(normalized, {
          value: yahooQuote,
          expiresAt: now + this.quoteCacheTtlMs,
        });
        return yahooQuote;
      }
    } catch {
      // Return stale cache only if explicitly marked as cache source
    }

    if (cached) {
      return {
        ...cached.value,
        source: 'cache',
        isLive: false,
      };
    }

    return null;
  }

  public async getCandles(
    symbol: string,
    interval: CandleInterval,
    range?: string,
  ): Promise<Candle[]> {
    return this.yahoo.fetchCandles(symbol, interval, range);
  }

  public async getBars(symbol: string, interval: BarInterval, fromMs: number, toMs: number) {
    return this.yahoo.fetchBars(symbol, interval, fromMs, toMs);
  }

  public async searchSymbols(query: string): Promise<InstrumentSummary[]> {
    return this.yahoo.searchSymbols(query);
  }

  public async getFxRate(from: CurrencyCode, to: CurrencyCode): Promise<FxRate | null> {
    if (from === to) {
      return {
        from,
        to,
        rate: 1,
        timestamp: Date.now(),
        source: 'identity',
      };
    }

    const key = `${from}_${to}`;
    const now = Date.now();
    const cached = this.fxCache.get(key);
    if (cached && cached.expiresAt > now) {
      return cached.value;
    }

    const rate = await this.yahoo.fetchFxRate(from, to);
    if (rate) {
      this.fxCache.set(key, {
        value: rate,
        expiresAt: now + this.fxCacheTtlMs,
      });
      return rate;
    }

    return cached?.value ?? null;
  }

  public close(): void {
    this.finnhub.close();
  }
}

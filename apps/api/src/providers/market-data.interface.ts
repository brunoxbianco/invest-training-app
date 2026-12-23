import type {
  Candle,
  CandleInterval,
  CurrencyCode,
  FxRate,
  InstrumentSummary,
  Quote,
} from '@invest/shared';

export type BarInterval = '1m' | '5m' | '1h';

export interface HistoricalBars {
  bars: Candle[];
  /** UTC ms of stock splits inside the period */
  splits: number[];
}

export interface MarketDataProvider {
  getQuote(symbol: string): Promise<Quote | null>;
  getCandles(symbol: string, interval: CandleInterval, range?: string): Promise<Candle[]>;
  /** Historical bars in [fromMs, toMs); throws when they cannot be loaded. */
  getBars?(
    symbol: string,
    interval: BarInterval,
    fromMs: number,
    toMs: number,
  ): Promise<HistoricalBars>;
  searchSymbols(query: string): Promise<InstrumentSummary[]>;
  getFxRate(from: CurrencyCode, to: CurrencyCode): Promise<FxRate | null>;
  subscribeSymbol?(symbol: string): void;
  close?(): void;
}

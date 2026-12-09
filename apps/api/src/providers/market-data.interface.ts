import type {
  Candle,
  CandleInterval,
  CurrencyCode,
  FxRate,
  InstrumentSummary,
  Quote,
} from '@invest/shared';

export interface MarketDataProvider {
  getQuote(symbol: string): Promise<Quote | null>;
  getCandles(symbol: string, interval: CandleInterval, range?: string): Promise<Candle[]>;
  searchSymbols(query: string): Promise<InstrumentSummary[]>;
  getFxRate(from: CurrencyCode, to: CurrencyCode): Promise<FxRate | null>;
  subscribeSymbol?(symbol: string): void;
  close?(): void;
}

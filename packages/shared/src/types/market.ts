export const SUPPORTED_CURRENCIES = ['USD', 'PLN', 'EUR', 'GBP'] as const;
export type CurrencyCode = (typeof SUPPORTED_CURRENCIES)[number];

export type MarketSessionState = 'OPEN' | 'PRE_MARKET' | 'AFTER_HOURS' | 'CLOSED';

export type QuoteSource =
  'finnhub_ws' | 'finnhub_rest' | 'alpaca_ws' | 'yahoo' | 'yahoo_replay' | 'cache' | 'sim';

export interface Quote {
  symbol: string;
  price: number;
  currency: CurrencyCode;
  previousClose: number;
  change: number;
  changePercent: number;
  /** Exchange timestamp of the trade/quote in UTC epoch milliseconds */
  quoteTimestamp: number;
  /** Local timestamp when the quote was received by the API in UTC epoch milliseconds */
  receivedAt: number;
  source: QuoteSource;
  isLive: boolean;
}

export type CandleInterval = '1m' | '5m' | '15m' | '1h' | '1d' | '1wk';

export interface Candle {
  /** Unix timestamp in seconds (TradingView Lightweight Charts format) */
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export type AssetType = 'STOCK' | 'ETF' | 'INDEX';

export interface InstrumentSummary {
  symbol: string;
  name: string;
  exchange: string;
  assetType: AssetType;
  currency: CurrencyCode;
}

export interface FxRate {
  from: CurrencyCode;
  to: CurrencyCode;
  rate: number;
  /** Timestamp of the FX quote in UTC epoch milliseconds */
  timestamp: number;
  source: string;
}

export interface MarketStatus {
  exchange: 'US';
  state: MarketSessionState;
  isRegularOpen: boolean;
  isExtendedOpen: boolean;
  /** Current or most recent regular session open timestamp (UTC epoch ms) */
  currentSessionOpenAt: number | null;
  /** Current or most recent regular session close timestamp (UTC epoch ms) */
  currentSessionCloseAt: number | null;
  /** Next regular session open timestamp (UTC epoch ms) */
  nextOpenAt: number;
  /** Next regular session close timestamp (UTC epoch ms) */
  nextCloseAt: number;
  /** Holiday or early-close description if applicable */
  specialDayName: string | null;
  isEarlyClose: boolean;
}

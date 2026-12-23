import type {
  CatchUpStatus,
  ApiErrorResponse,
  AppErrorCode,
  Candle,
  CandleInterval,
  CreatePortfolioInput,
  CurrencyCode,
  FxRate,
  InstrumentSummary,
  MarketStatus,
  Order,
  PlaceOrderInput,
  Portfolio,
  PortfolioSummaryMetrics,
  Position,
  Quote,
  QuoteSource,
  Trade,
  UpdateSettingsInput,
  UserSettings,
} from '@invest/shared';

const API_BASE_URL =
  (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://127.0.0.1:3001';

export class ApiClientError extends Error {
  public readonly code: AppErrorCode;
  public readonly status: number;

  constructor(code: AppErrorCode, status: number) {
    super(code);
    this.code = code;
    this.status = status;
  }
}

export interface EnrichedPosition extends Position {
  currentPrice: number;
  currentFxRate: number;
  quoteSource: QuoteSource;
  quoteTimestamp: number | null;
  isLive: boolean;
  costBasisBase: number;
  marketValueBase: number;
  stockPnlBase: number;
  fxPnlBase: number;
  grossPnlBase: number;
  netPnlBase: number;
  netPnlPercent: number;
}

export interface PortfolioSummaryResponse extends PortfolioSummaryMetrics {
  portfolio: Portfolio;
}

export interface HistoryPoint {
  recordedAt: string;
  totalEquity: number;
  /** The initial cash invested in S&P 500 (SPY) instead; missing without market data */
  benchmarkEquity?: number;
}

export interface PlaceOrderResponse {
  filled: boolean;
  order: Order;
  trade?: Trade;
  guardReason: AppErrorCode | null;
}

export interface WatchlistItem {
  id: string;
  userId: string;
  symbol: string;
  createdAt: string;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers: {
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers ?? {}),
    },
  });

  if (!response.ok) {
    let code: AppErrorCode = 'ERR_INTERNAL_ERROR';
    try {
      const body = (await response.json()) as Partial<ApiErrorResponse>;
      if (body.code) {
        code = body.code;
      }
    } catch {
      // Ignore non-JSON error responses
    }
    throw new ApiClientError(code, response.status);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

export const apiClient = {
  getMarketStatus: () => request<MarketStatus>('/api/market/status'),
  searchSymbols: (q: string) =>
    request<InstrumentSummary[]>(`/api/market/search?q=${encodeURIComponent(q)}`),
  getQuote: (symbol: string) =>
    request<Quote>(`/api/market/quote/${encodeURIComponent(symbol.toUpperCase())}`),
  getCandles: (symbol: string, interval: CandleInterval, range?: string) => {
    const params = new URLSearchParams({ interval });
    if (range) params.set('range', range);
    return request<Candle[]>(
      `/api/market/candles/${encodeURIComponent(symbol.toUpperCase())}?${params.toString()}`,
    );
  },
  getFxRate: (from: CurrencyCode, to: CurrencyCode) =>
    request<FxRate>(`/api/market/fx?from=${from}&to=${to}`),

  getWatchlist: () => request<WatchlistItem[]>('/api/watchlist'),
  addWatchlist: (symbol: string) =>
    request<WatchlistItem>('/api/watchlist', {
      method: 'POST',
      body: JSON.stringify({ symbol }),
    }),
  removeWatchlist: (symbol: string) =>
    request<void>(`/api/watchlist/${encodeURIComponent(symbol.toUpperCase())}`, {
      method: 'DELETE',
    }),

  getSettings: () => request<UserSettings>('/api/settings'),
  updateSettings: (patch: UpdateSettingsInput) =>
    request<UserSettings>('/api/settings', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  getPortfolios: () => request<Portfolio[]>('/api/portfolios'),
  createPortfolio: (input: CreatePortfolioInput) =>
    request<Portfolio>('/api/portfolios', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  deletePortfolio: (id: string) =>
    request<void>(`/api/portfolios/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  getPortfolioSummary: (id: string) =>
    request<PortfolioSummaryResponse>(`/api/portfolios/${encodeURIComponent(id)}/summary`),
  getPortfolioHistory: (id: string) =>
    request<HistoryPoint[]>(`/api/portfolios/${encodeURIComponent(id)}/history`),
  getPortfolioPositions: (id: string) =>
    request<EnrichedPosition[]>(`/api/portfolios/${encodeURIComponent(id)}/positions`),
  getPortfolioOrders: (id: string) =>
    request<Order[]>(`/api/portfolios/${encodeURIComponent(id)}/orders`),
  getPortfolioTrades: (id: string) =>
    request<Trade[]>(`/api/portfolios/${encodeURIComponent(id)}/trades`),

  placeOrder: (input: PlaceOrderInput) =>
    request<PlaceOrderResponse>('/api/orders', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  cancelOrder: (id: string) =>
    request<Order>(`/api/orders/${encodeURIComponent(id)}/cancel`, {
      method: 'POST',
      body: JSON.stringify({}),
    }),
  retryCheck: (id: string) =>
    request<Order>(`/api/orders/${encodeURIComponent(id)}/retry-check`, {
      method: 'POST',
      body: JSON.stringify({}),
    }),
  skipGap: (id: string) =>
    request<Order>(`/api/orders/${encodeURIComponent(id)}/skip-gap`, {
      method: 'POST',
      body: JSON.stringify({}),
    }),
  getCatchUp: () => request<CatchUpStatus>('/api/catch-up'),
  triggerEngineTick: () =>
    request<{ checked: number; filled: number }>('/api/engine/tick', {
      method: 'POST',
      body: JSON.stringify({}),
    }),
};

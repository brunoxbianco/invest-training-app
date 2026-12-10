import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RefreshCw, Search, Star } from 'lucide-react';
import type {
  Candle,
  CandleInterval,
  FxRate,
  InstrumentSummary,
  MarketStatus,
  Order,
  Portfolio,
  Quote,
  UserSettings,
} from '@invest/shared';
import { apiClient, type EnrichedPosition, type WatchlistItem } from '../api/client';
import { PriceChart, type ChartMode } from '../components/PriceChart';
import { OrderTicket } from '../components/OrderTicket';
import { formatDateTime, formatPercent } from '../utils/format';

interface MarketPageProps {
  initialSymbol?: string;
  portfolio: Portfolio | undefined;
  settings: UserSettings | null;
  marketStatus: MarketStatus | null;
  onPortfolioActivity: () => Promise<void>;
}

interface TimeframeOption {
  id: string;
  label: string;
  interval: CandleInterval;
  range: string;
}

const TIMEFRAMES: TimeframeOption[] = [
  { id: '1D', label: '1D', interval: '5m', range: '1d' },
  { id: '1W', label: '1W', interval: '15m', range: '5d' },
  { id: '1M', label: '1M', interval: '1h', range: '1mo' },
  { id: '3M', label: '3M', interval: '1d', range: '3mo' },
  { id: '1Y', label: '1Y', interval: '1d', range: '1y' },
  { id: '5Y', label: '5Y', interval: '1wk', range: '5y' },
];

const POPULAR_SYMBOLS = ['AAPL', 'MSFT', 'NVDA', 'SPY', 'VOO', 'QQQ', 'AMZN', 'TSLA'];

export function MarketPage({
  initialSymbol,
  portfolio,
  settings,
  marketStatus,
  onPortfolioActivity,
}: MarketPageProps) {
  const { t, i18n } = useTranslation();
  const [symbol, setSymbol] = useState<string>(initialSymbol ?? 'AAPL');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<InstrumentSummary[]>([]);
  const [watchlist, setWatchlist] = useState<WatchlistItem[]>([]);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [fxRate, setFxRate] = useState<FxRate | null>(null);
  const [candles, setCandles] = useState<Candle[]>([]);
  const [timeframe, setTimeframe] = useState<TimeframeOption>(TIMEFRAMES[3] as TimeframeOption);
  const [chartMode, setChartMode] = useState<ChartMode>('candles');
  const [positions, setPositions] = useState<EnrichedPosition[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [loadingQuote, setLoadingQuote] = useState(false);

  useEffect(() => {
    if (initialSymbol) {
      setSymbol(initialSymbol.toUpperCase());
    }
  }, [initialSymbol]);

  const loadWatchlist = useCallback(async () => {
    try {
      const items = await apiClient.getWatchlist();
      setWatchlist(items);
    } catch {
      // ignore
    }
  }, []);

  const loadPortfolioContext = useCallback(async () => {
    if (!portfolio) return;
    try {
      const [pos, ord] = await Promise.all([
        apiClient.getPortfolioPositions(portfolio.id),
        apiClient.getPortfolioOrders(portfolio.id),
      ]);
      setPositions(pos);
      setOrders(ord);
    } catch {
      // ignore
    }
  }, [portfolio]);

  const loadMarketData = useCallback(async () => {
    setLoadingQuote(true);
    try {
      const baseCurrency = portfolio?.baseCurrency ?? 'USD';
      const [q, c, fx] = await Promise.all([
        apiClient.getQuote(symbol).catch(() => null),
        apiClient.getCandles(symbol, timeframe.interval, timeframe.range).catch(() => []),
        apiClient.getFxRate('USD', baseCurrency).catch(() => null),
      ]);
      setQuote(q);
      setCandles(c);
      setFxRate(fx);
    } finally {
      setLoadingQuote(false);
    }
  }, [symbol, timeframe, portfolio?.baseCurrency]);

  useEffect(() => {
    void loadWatchlist();
  }, [loadWatchlist]);

  useEffect(() => {
    void loadPortfolioContext();
  }, [loadPortfolioContext]);

  useEffect(() => {
    void loadMarketData();
    const timer = setInterval(() => {
      void apiClient
        .getQuote(symbol)
        .then((q) => setQuote(q))
        .catch(() => undefined);
    }, 10_000);
    return () => clearInterval(timer);
  }, [loadMarketData, symbol]);

  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      setSearchResults([]);
      return;
    }
    const handle = setTimeout(() => {
      void apiClient
        .searchSymbols(trimmed)
        .then((res) => setSearchResults(res))
        .catch(() => setSearchResults([]));
    }, 300);
    return () => clearTimeout(handle);
  }, [searchQuery]);

  const isWatchlisted = watchlist.some((w) => w.symbol === symbol);

  async function toggleWatchlist() {
    if (isWatchlisted) {
      await apiClient.removeWatchlist(symbol);
    } else {
      await apiClient.addWatchlist(symbol);
    }
    await loadWatchlist();
  }

  const ownedShares = positions.find((p) => p.symbol === symbol)?.quantity ?? 0;
  const activeOrdersForSymbol = orders.filter(
    (o) => o.symbol === symbol && (o.status === 'PENDING' || o.status === 'OPEN'),
  );

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      {/* Search & Quick Tickers Bar */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative w-full max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t('market.searchPlaceholder')}
            className="w-full rounded-lg border border-slate-700 bg-slate-900 py-2 pl-9 pr-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
          />

          {searchResults.length > 0 && (
            <div className="absolute left-0 right-0 top-11 z-40 max-h-64 overflow-y-auto rounded-lg border border-slate-700 bg-slate-900 shadow-2xl">
              {searchResults.map((item) => (
                <button
                  key={item.symbol}
                  type="button"
                  onClick={() => {
                    setSymbol(item.symbol);
                    setSearchQuery('');
                    setSearchResults([]);
                  }}
                  className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-slate-800"
                >
                  <div>
                    <span className="font-semibold text-slate-100">{item.symbol}</span>
                    <span className="ml-2 text-xs text-slate-400">{item.name}</span>
                  </div>
                  <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-400">
                    {item.assetType}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Popular & Watchlist Pills */}
        <div className="flex flex-wrap items-center gap-1.5">
          {Array.from(new Set([...watchlist.map((w) => w.symbol), ...POPULAR_SYMBOLS])).map(
            (sym) => {
              const pinned = watchlist.some((w) => w.symbol === sym);
              return (
                <button
                  key={sym}
                  type="button"
                  onClick={() => setSymbol(sym)}
                  className={`flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-medium transition ${
                    sym === symbol
                      ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
                      : 'border-slate-800 bg-slate-900/70 text-slate-300 hover:border-slate-700'
                  }`}
                >
                  {pinned && <Star className="h-3 w-3 fill-amber-400 text-amber-400" />}
                  <span>{sym}</span>
                </button>
              );
            },
          )}
        </div>
      </div>

      {/* Main Split: Chart (Left) + OrderTicket (Right) */}
      <div className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/60 p-5 lg:col-span-2">
          {/* Instrument Header */}
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="flex items-center gap-2.5">
                <h2 className="text-2xl font-bold tracking-tight text-slate-50">{symbol}</h2>
                <button
                  type="button"
                  onClick={() => void toggleWatchlist()}
                  className="rounded-lg border border-slate-800 p-1.5 text-slate-400 hover:bg-slate-800 hover:text-amber-400"
                  title={t('market.toggleWatchlist')}
                >
                  <Star
                    className={`h-4 w-4 ${isWatchlisted ? 'fill-amber-400 text-amber-400' : ''}`}
                  />
                </button>
                <button
                  type="button"
                  onClick={() => void loadMarketData()}
                  className="rounded-lg border border-slate-800 p-1.5 text-slate-400 hover:bg-slate-800"
                  title={t('dashboard.refresh')}
                >
                  <RefreshCw className={`h-4 w-4 ${loadingQuote ? 'animate-spin' : ''}`} />
                </button>
              </div>

              {quote ? (
                <div className="mt-2 flex flex-wrap items-baseline gap-3">
                  <span className="text-3xl font-bold tabular-nums text-slate-50">
                    ${quote.price.toFixed(2)}
                  </span>
                  <span
                    className={`text-sm font-semibold tabular-nums ${
                      quote.change >= 0 ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {quote.change >= 0 ? '+' : ''}
                    {quote.change.toFixed(2)} ({formatPercent(quote.changePercent)})
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                      quote.isLive
                        ? 'bg-emerald-500/15 text-emerald-400'
                        : 'bg-amber-500/15 text-amber-300'
                    }`}
                  >
                    {quote.isLive ? 'LIVE' : quote.source.toUpperCase()} -{' '}
                    {formatDateTime(quote.quoteTimestamp, i18n.language)}
                  </span>
                </div>
              ) : (
                <div className="mt-2 text-sm text-slate-400">{t('market.loadingQuote')}</div>
              )}
            </div>

            {/* Chart Mode + Timeframe Switcher */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex rounded-lg border border-slate-800 bg-slate-950 p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setChartMode('candles')}
                  className={`rounded px-2.5 py-1 font-medium ${
                    chartMode === 'candles'
                      ? 'bg-slate-800 text-slate-100'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {t('market.candles')}
                </button>
                <button
                  type="button"
                  onClick={() => setChartMode('area')}
                  className={`rounded px-2.5 py-1 font-medium ${
                    chartMode === 'area'
                      ? 'bg-slate-800 text-slate-100'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {t('market.line')}
                </button>
              </div>

              <div className="flex rounded-lg border border-slate-800 bg-slate-950 p-0.5 text-xs">
                {TIMEFRAMES.map((tf) => (
                  <button
                    key={tf.id}
                    type="button"
                    onClick={() => setTimeframe(tf)}
                    className={`rounded px-2 py-1 font-medium ${
                      timeframe.id === tf.id
                        ? 'bg-emerald-600 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {tf.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* TradingView Lightweight Chart */}
          {candles.length > 0 ? (
            <PriceChart
              candles={candles}
              mode={chartMode}
              activeOrders={activeOrdersForSymbol}
            />
          ) : (
            <div className="flex h-[380px] items-center justify-center rounded-lg border border-slate-800 bg-slate-950/60 text-sm text-slate-400">
              {t('market.noChartData')}
            </div>
          )}
        </div>

        {/* Order Ticket */}
        <div>
          <OrderTicket
            symbol={symbol}
            quote={quote}
            fxRate={fxRate}
            portfolio={portfolio}
            ownedShares={ownedShares}
            settings={settings}
            marketStatus={marketStatus}
            onOrderSubmitted={async () => {
              await Promise.all([loadPortfolioContext(), onPortfolioActivity()]);
            }}
          />
        </div>
      </div>
    </div>
  );
}

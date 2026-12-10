import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown, ChevronRight, Maximize2, RefreshCw, Search, Star } from 'lucide-react';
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
import { US_MARKET_CATALOG } from '../data/us-catalog';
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
  const [resetZoomSignal, setResetZoomSignal] = useState(0);
  const [rightPanelTab, setRightPanelTab] = useState<'order' | 'watchlist' | 'catalog'>('order');
  const [catalogFilter, setCatalogFilter] = useState('');
  const [collapsedCategories, setCollapsedCategories] = useState<Record<string, boolean>>({});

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

  async function toggleWatchlist(targetSymbol = symbol) {
    const pinned = watchlist.some((w) => w.symbol === targetSymbol);
    if (pinned) {
      await apiClient.removeWatchlist(targetSymbol);
    } else {
      await apiClient.addWatchlist(targetSymbol);
    }
    await loadWatchlist();
  }

  const ownedShares = positions.find((p) => p.symbol === symbol)?.quantity ?? 0;

  const activeOrdersForSymbol = useMemo(
    () =>
      orders.filter(
        (o) => o.symbol === symbol && (o.status === 'PENDING' || o.status === 'OPEN'),
      ),
    [orders, symbol],
  );

  const quickSymbols = useMemo(
    () => Array.from(new Set([...watchlist.map((w) => w.symbol), ...POPULAR_SYMBOLS])),
    [watchlist],
  );

  const filteredCatalog = useMemo(() => {
    const q = catalogFilter.trim().toLowerCase();
    if (!q) return US_MARKET_CATALOG;
    return US_MARKET_CATALOG.map((cat) => ({
      ...cat,
      items: cat.items.filter(
        (item) =>
          item.symbol.toLowerCase().includes(q) || item.name.toLowerCase().includes(q),
      ),
    })).filter((cat) => cat.items.length > 0);
  }, [catalogFilter]);

  function toggleCategory(id: string) {
    setCollapsedCategories((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-[#0b0f17]">
      {/* TradingView-style Compact Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/90 bg-[#111622] px-4 py-2">
        <div className="flex flex-wrap items-center gap-3">
          {/* Compact Symbol Search */}
          <div className="relative w-52">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('market.searchShort')}
              className="w-full rounded-md border border-slate-700/80 bg-[#0b0f17] py-1.5 pl-8 pr-2.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
            />
            {searchResults.length > 0 && (
              <div className="absolute left-0 top-9 z-50 max-h-72 w-80 overflow-y-auto rounded-lg border border-slate-700 bg-[#131926] shadow-2xl">
                {searchResults.map((item) => (
                  <button
                    key={item.symbol}
                    type="button"
                    onClick={() => {
                      setSymbol(item.symbol);
                      setSearchQuery('');
                      setSearchResults([]);
                    }}
                    className="flex w-full items-center justify-between px-3 py-2 text-left text-xs hover:bg-slate-800"
                  >
                    <div className="truncate pr-2">
                      <span className="font-semibold text-slate-100">{item.symbol}</span>
                      <span className="ml-2 text-slate-400">{item.name}</span>
                    </div>
                    <span className="shrink-0 rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-400">
                      {item.assetType}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="h-5 w-px bg-slate-800" />

          {/* Active Symbol & Live Price */}
          <div className="flex items-center gap-2.5">
            <span className="text-base font-bold tracking-tight text-slate-50">{symbol}</span>
            <button
              type="button"
              onClick={() => void toggleWatchlist(symbol)}
              className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-amber-400"
              title={t('market.toggleWatchlist')}
            >
              <Star
                className={`h-3.5 w-3.5 ${isWatchlisted ? 'fill-amber-400 text-amber-400' : ''}`}
              />
            </button>

            {quote ? (
              <div className="flex items-baseline gap-2">
                <span className="text-base font-bold tabular-nums text-slate-50">
                  ${quote.price.toFixed(2)}
                </span>
                <span
                  className={`text-xs font-semibold tabular-nums ${
                    quote.change >= 0 ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {quote.change >= 0 ? '+' : ''}
                  {quote.change.toFixed(2)} ({formatPercent(quote.changePercent)})
                </span>
                <span
                  className={`hidden rounded px-1.5 py-0.5 text-[10px] font-medium xl:inline-block ${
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
              <span className="text-xs text-slate-400">{t('market.loadingQuote')}</span>
            )}
          </div>
        </div>

        {/* Right Toolbar Controls: Timeframes, Chart Mode, Reset Zoom, Refresh */}
        <div className="flex items-center gap-2">
          <div className="flex rounded-md border border-slate-800 bg-[#0b0f17] p-0.5 text-xs">
            {TIMEFRAMES.map((tf) => (
              <button
                key={tf.id}
                type="button"
                onClick={() => setTimeframe(tf)}
                className={`rounded px-2 py-1 font-medium transition ${
                  timeframe.id === tf.id
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {tf.label}
              </button>
            ))}
          </div>

          <div className="flex rounded-md border border-slate-800 bg-[#0b0f17] p-0.5 text-xs">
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

          <button
            type="button"
            onClick={() => setResetZoomSignal((n) => n + 1)}
            className="rounded-md border border-slate-800 bg-[#0b0f17] p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
            title={t('market.resetZoom')}
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => void loadMarketData()}
            className="rounded-md border border-slate-800 bg-[#0b0f17] p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
            title={t('dashboard.refresh')}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingQuote ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Full-height Workspace: Massive Center Chart + Right Dock */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Main Full-Bleed Chart Canvas */}
        <div className="relative flex min-h-0 min-w-0 flex-1 flex-col bg-[#0d1117]">
          {candles.length > 0 ? (
            <PriceChart
              chartKey={`${symbol}:${timeframe.id}`}
              candles={candles}
              liveQuote={quote}
              mode={chartMode}
              activeOrders={activeOrdersForSymbol}
              resetZoomSignal={resetZoomSignal}
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-sm text-slate-400">
              {t('market.noChartData')}
            </div>
          )}
        </div>

        {/* Right Dock (Order Ticket + Watchlist + Categorized US Catalog) */}
        <aside className="flex w-80 shrink-0 flex-col border-l border-slate-800/90 bg-[#111622] xl:w-[350px]">
          {/* Dock Tabs (3 tabs: Order / Watchlist / Catalog) */}
          <div className="grid grid-cols-3 border-b border-slate-800/90 text-xs font-medium">
            <button
              type="button"
              onClick={() => setRightPanelTab('order')}
              className={`py-2.5 text-center transition ${
                rightPanelTab === 'order'
                  ? 'border-b-2 border-emerald-500 text-emerald-400'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {t('market.orderTab')}
            </button>
            <button
              type="button"
              onClick={() => setRightPanelTab('watchlist')}
              className={`py-2.5 text-center transition ${
                rightPanelTab === 'watchlist'
                  ? 'border-b-2 border-emerald-500 text-emerald-400'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {t('market.watchlistTab')} ({watchlist.length})
            </button>
            <button
              type="button"
              onClick={() => setRightPanelTab('catalog')}
              className={`py-2.5 text-center transition ${
                rightPanelTab === 'catalog'
                  ? 'border-b-2 border-emerald-500 text-emerald-400'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {t('market.catalogTab')}
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-3.5">
            {rightPanelTab === 'order' && (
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
            )}

            {rightPanelTab === 'watchlist' && (
              <div className="space-y-1">
                {watchlist.length === 0 ? (
                  <div className="rounded-lg border border-slate-800/80 bg-[#0b0f17] p-4 text-center text-xs text-slate-400">
                    <p>{t('market.emptyWatchlist')}</p>
                    <button
                      type="button"
                      onClick={() => setRightPanelTab('catalog')}
                      className="mt-3 rounded-md bg-emerald-600/20 px-3 py-1.5 font-medium text-emerald-300 hover:bg-emerald-600/30"
                    >
                      {t('market.openCatalogBtn')}
                    </button>
                  </div>
                ) : (
                  watchlist.map((item) => {
                    const isActive = item.symbol === symbol;
                    return (
                      <div
                        key={item.id}
                        className={`flex items-center justify-between rounded-lg px-3 py-2 text-sm transition ${
                          isActive
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : 'text-slate-200 hover:bg-slate-800/60'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => setSymbol(item.symbol)}
                          className="flex-1 text-left font-semibold"
                        >
                          {item.symbol}
                        </button>
                        <button
                          type="button"
                          onClick={() => void toggleWatchlist(item.symbol)}
                          className="p-1 text-amber-400 hover:text-slate-400"
                          title={t('market.toggleWatchlist')}
                        >
                          <Star className="h-3.5 w-3.5 fill-amber-400" />
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            )}

            {rightPanelTab === 'catalog' && (
              <div className="space-y-3">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                  <input
                    type="text"
                    value={catalogFilter}
                    onChange={(e) => setCatalogFilter(e.target.value)}
                    placeholder={t('market.catalogFilterPlaceholder')}
                    className="w-full rounded-md border border-slate-700/80 bg-[#0b0f17] py-1.5 pl-8 pr-2.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
                  />
                </div>

                <div className="space-y-2">
                  {filteredCatalog.map((category) => {
                    const isCollapsed = collapsedCategories[category.id] ?? false;
                    return (
                      <div
                        key={category.id}
                        className="overflow-hidden rounded-lg border border-slate-800/80 bg-[#0b0f17]"
                      >
                        <button
                          type="button"
                          onClick={() => toggleCategory(category.id)}
                          className="flex w-full items-center justify-between bg-slate-900/70 px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-300 hover:bg-slate-800/70"
                        >
                          <span className="flex items-center gap-1.5">
                            {isCollapsed ? (
                              <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
                            ) : (
                              <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
                            )}
                            {t(`market.catalogCategories.${category.id}`)}
                          </span>
                          <span className="text-[10px] text-slate-500">
                            {category.items.length}
                          </span>
                        </button>

                        {!isCollapsed && (
                          <div className="divide-y divide-slate-800/60">
                            {category.items.map((item) => {
                              const pinned = watchlist.some((w) => w.symbol === item.symbol);
                              const isActive = item.symbol === symbol;
                              return (
                                <div
                                  key={item.symbol}
                                  className={`flex items-center justify-between px-3 py-2 text-xs transition ${
                                    isActive
                                      ? 'bg-emerald-500/15 text-emerald-300'
                                      : 'text-slate-200 hover:bg-slate-800/50'
                                  }`}
                                >
                                  <button
                                    type="button"
                                    onClick={() => setSymbol(item.symbol)}
                                    className="min-w-0 flex-1 pr-2 text-left"
                                  >
                                    <div className="flex items-center gap-1.5">
                                      <span className="font-semibold">{item.symbol}</span>
                                      <span className="rounded bg-slate-800 px-1 py-0.5 text-[9px] text-slate-400">
                                        {item.assetType}
                                      </span>
                                    </div>
                                    <div className="truncate text-[11px] text-slate-400">
                                      {item.name}
                                    </div>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void toggleWatchlist(item.symbol)}
                                    className="shrink-0 p-1 text-slate-400 hover:text-amber-400"
                                    title={t('market.toggleWatchlist')}
                                  >
                                    <Star
                                      className={`h-3.5 w-3.5 ${
                                        pinned ? 'fill-amber-400 text-amber-400' : ''
                                      }`}
                                    />
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Quick Symbol Strip at Bottom of Right Dock when on Order tab */}
          {rightPanelTab === 'order' && (
            <div className="border-t border-slate-800/90 p-3">
              <div className="mb-2 text-[11px] font-medium uppercase tracking-wider text-slate-400">
                {t('market.quickWatchlist')}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {quickSymbols.slice(0, 10).map((sym) => {
                  const pinned = watchlist.some((w) => w.symbol === sym);
                  return (
                    <button
                      key={sym}
                      type="button"
                      onClick={() => setSymbol(sym)}
                      className={`flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium transition ${
                        sym === symbol
                          ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
                          : 'border-slate-800 bg-[#0b0f17] text-slate-300 hover:border-slate-700'
                      }`}
                    >
                      {pinned && <Star className="h-2.5 w-2.5 fill-amber-400 text-amber-400" />}
                      <span>{sym}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

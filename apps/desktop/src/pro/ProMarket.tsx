import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Maximize2, Star } from 'lucide-react';
import type { Quote } from '@invest/shared';
import { apiClient } from '../api/client';
import { PriceChart, type ChartMode } from '../components/PriceChart';
import { SymbolSearch } from '../components/SymbolSearch';
import { OrdersTable, PositionsTable, TradesTable } from '../components/tables';
import { US_MARKET_CATALOG } from '../data/us-catalog';
import type { AppData } from '../hooks/useAppData';
import { TIMEFRAMES, useMarket, type TimeframeId } from '../hooks/useMarket';
import { usePolling } from '../hooks/usePolling';
import { formatDateTime, formatPercent } from '../utils/format';
import { ProTicket } from './ProTicket';

function WatchRow({
  symbol,
  quote,
  active,
  onSelect,
}: {
  symbol: string;
  quote: Quote | undefined;
  active: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className={`grid w-full grid-cols-3 px-3 py-1.5 text-right tabular-nums hover:bg-soft ${active ? 'bg-soft' : ''}`}
    >
      <b className="text-left">{symbol}</b>
      <span>{quote?.price.toFixed(2) ?? '—'}</span>
      <span className={(quote?.change ?? 0) >= 0 ? 'text-up' : 'text-down'}>
        {quote ? formatPercent(quote.changePercent) : ''}
      </span>
    </button>
  );
}

function Watchlist({
  app,
  symbol,
  onSelect,
}: {
  app: AppData;
  symbol: string;
  onSelect: (symbol: string) => void;
}) {
  const { t } = useTranslation();
  const [tab, setTab] = useState<'watch' | 'catalog'>(app.watchlist.length ? 'watch' : 'catalog');
  const [quotes, setQuotes] = useState<Record<string, Quote>>({});
  const symbols = app.watchlist.map((w) => w.symbol);

  usePolling(
    () => {
      for (const s of symbols) {
        void apiClient.getQuote(s).then(
          (q) => setQuotes((prev) => ({ ...prev, [s]: q })),
          () => undefined,
        );
      }
    },
    20_000,
    symbols.join(),
  );

  return (
    <div className="flex h-full flex-col">
      <div className="flex gap-1 border-b border-line p-1.5">
        <button
          type="button"
          aria-pressed={tab === 'watch'}
          onClick={() => setTab('watch')}
          className="chip"
        >
          {t('market.watchlistTab')} ({symbols.length})
        </button>
        <button
          type="button"
          aria-pressed={tab === 'catalog'}
          onClick={() => setTab('catalog')}
          className="chip"
        >
          {t('market.catalogTab')}
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {tab === 'watch' ? (
          symbols.length === 0 ? (
            <p className="p-3 text-dim">{t('market.emptyWatchlist')}</p>
          ) : (
            symbols.map((s) => (
              <WatchRow
                key={s}
                symbol={s}
                quote={quotes[s]}
                active={s === symbol}
                onSelect={() => onSelect(s)}
              />
            ))
          )
        ) : (
          US_MARKET_CATALOG.map((category) => (
            <details key={category.id} open={category.id === 'etfs' || category.id === 'tech'}>
              <summary className="px-3 py-1.5 text-[11px] uppercase tracking-wide text-dim">
                {t(`market.catalogCategories.${category.id}`)}
              </summary>
              {category.items.map((item) => (
                <button
                  key={item.symbol}
                  type="button"
                  onClick={() => onSelect(item.symbol)}
                  className={`flex w-full gap-2 px-3 py-1.5 text-left hover:bg-soft ${item.symbol === symbol ? 'bg-soft' : ''}`}
                >
                  <b className="w-12 shrink-0">{item.symbol}</b>
                  <span className="truncate text-dim">{item.name}</span>
                </button>
              ))}
            </details>
          ))
        )}
      </div>
    </div>
  );
}

export function ProMarket({
  app,
  symbol,
  onSelect,
}: {
  app: AppData;
  symbol: string;
  onSelect: (symbol: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const [timeframe, setTimeframe] = useState<TimeframeId>('3M');
  const [mode, setMode] = useState<ChartMode>('candles');
  const [showSma, setShowSma] = useState(false);
  const [showRsi, setShowRsi] = useState(false);
  const [resetZoom, setResetZoom] = useState(0);
  const [panel, setPanel] = useState<'positions' | 'orders' | 'trades'>('positions');
  const base = app.portfolio?.baseCurrency ?? 'USD';
  const { chartKey, quote, candles, fxRate } = useMarket(symbol, base, timeframe);
  const watched = app.watchlist.some((w) => w.symbol === symbol);
  const activeOrders = useMemo(
    () =>
      app.orders.filter(
        (o) => o.symbol === symbol && (o.status === 'PENDING' || o.status === 'OPEN'),
      ),
    [app.orders, symbol],
  );
  const openCount = app.orders.filter((o) => o.status === 'PENDING' || o.status === 'OPEN').length;

  const toggle = (label: string, pressed: boolean, onClick: () => void) => (
    <button type="button" aria-pressed={pressed} onClick={onClick} className="chip">
      {label}
    </button>
  );

  return (
    <div className="flex h-full min-h-0 flex-col overflow-y-auto md:overflow-hidden">
      <div className="flex flex-wrap items-center gap-3 border-b border-line bg-surface px-3 py-1.5">
        <div className="flex w-56">
          <SymbolSearch onSelect={onSelect} />
        </div>
        <b className="text-base">{symbol}</b>
        <button
          type="button"
          onClick={() => void app.toggleWatchlist(symbol)}
          title={t('market.toggleWatchlist')}
          aria-label={t('market.toggleWatchlist')}
          aria-pressed={watched}
        >
          <Star className={`h-4 w-4 ${watched ? 'fill-warn text-warn' : 'text-dim'}`} />
        </button>
        {quote ? (
          <>
            <span className="text-base font-semibold tabular-nums">{quote.price.toFixed(2)}</span>
            <span className={`tabular-nums ${quote.change >= 0 ? 'text-up' : 'text-down'}`}>
              {quote.change >= 0 ? '+' : ''}
              {quote.change.toFixed(2)} ({formatPercent(quote.changePercent)})
            </span>
            <span className={quote.isLive ? 'text-up' : 'text-warn'}>
              ● {quote.isLive ? 'LIVE' : quote.source.toUpperCase()}
            </span>
            <span className="text-dim">{formatDateTime(quote.quoteTimestamp, i18n.language)}</span>
          </>
        ) : (
          <span className="text-dim">{t('market.loadingQuote')}</span>
        )}
      </div>

      <div className="flex flex-col md:min-h-0 md:flex-1 md:flex-row">
        <aside className="hidden w-56 shrink-0 border-r border-line bg-surface xl:block">
          <Watchlist app={app} symbol={symbol} onSelect={onSelect} />
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 bg-surface px-2 py-1">
            <div className="flex">
              {TIMEFRAMES.map((tf) => (
                <span key={tf.id}>
                  {toggle(tf.id, timeframe === tf.id, () => setTimeframe(tf.id))}
                </span>
              ))}
            </div>
            <div className="flex items-center">
              {toggle(t('market.candles'), mode === 'candles', () => setMode('candles'))}
              {toggle(t('market.line'), mode === 'area', () => setMode('area'))}
              {toggle('SMA 20', showSma, () => setShowSma((v) => !v))}
              {toggle('RSI', showRsi, () => setShowRsi((v) => !v))}
              <button
                type="button"
                onClick={() => setResetZoom((n) => n + 1)}
                className="chip"
                title={t('market.resetZoom')}
                aria-label={t('market.resetZoom')}
              >
                <Maximize2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
          <div className="h-96 md:h-auto md:min-h-0 md:flex-[3]">
            {candles?.length ? (
              <PriceChart
                chartKey={chartKey}
                candles={candles}
                liveQuote={quote}
                mode={mode}
                activeOrders={activeOrders}
                showSma={showSma}
                showRsi={showRsi}
                resetZoomSignal={resetZoom}
              />
            ) : (
              <p className="p-6 text-center text-dim">
                {candles ? t('market.noChartData') : t('common.loading')}
              </p>
            )}
          </div>
          <div className="flex min-h-48 flex-col border-t border-line bg-surface md:flex-[2]">
            <div className="flex gap-1 p-1.5">
              {toggle(
                `${t('pro.positions')} (${app.positions.length})`,
                panel === 'positions',
                () => setPanel('positions'),
              )}
              {toggle(`${t('pro.orders')} (${openCount})`, panel === 'orders', () =>
                setPanel('orders'),
              )}
              {toggle(t('pro.history'), panel === 'trades', () => setPanel('trades'))}
            </div>
            <div className="min-h-0 flex-1 overflow-auto">
              {panel === 'positions' && <PositionsTable app={app} onOpen={onSelect} />}
              {panel === 'orders' && <OrdersTable app={app} activeOnly />}
              {panel === 'trades' && <TradesTable app={app} />}
            </div>
          </div>
        </div>

        <aside className="shrink-0 border-l border-line bg-surface md:w-80 md:overflow-y-auto">
          <ProTicket
            key={app.portfolio?.id}
            app={app}
            symbol={symbol}
            quote={quote}
            fxRate={fxRate}
          />
          <div className="border-t border-line xl:hidden">
            <div className="h-72">
              <Watchlist app={app} symbol={symbol} onSelect={onSelect} />
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}

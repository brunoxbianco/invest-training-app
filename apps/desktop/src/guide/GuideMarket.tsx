import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Star } from 'lucide-react';
import { PriceChart, type ChartMode } from '../components/PriceChart';
import { SymbolSearch } from '../components/SymbolSearch';
import { US_MARKET_CATALOG } from '../data/us-catalog';
import type { AppData } from '../hooks/useAppData';
import { TIMEFRAMES, useMarket, type TimeframeId } from '../hooks/useMarket';
import { formatCurrency } from '../utils/format';
import { BuyPanel } from './BuyPanel';
import { useLessons } from './lessons';

const CHART_MODE_KEY = 'invest.guideChartMode';
const ITEMS = US_MARKET_CATALOG.flatMap((c) => c.items.map((item) => ({ ...item, sector: c.id })));

export function GuideMarket({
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
  const [chartMode, setChartMode] = useState<ChartMode>(() =>
    localStorage.getItem(CHART_MODE_KEY) === 'candles' ? 'candles' : 'area',
  );
  const selectChartMode = (next: ChartMode) => {
    setChartMode(next);
    localStorage.setItem(CHART_MODE_KEY, next);
  };
  const { chartKey, quote, candles, fxRate } = useMarket(
    symbol,
    app.portfolio?.baseCurrency ?? 'USD',
    timeframe,
  );
  const { lessons } = useLessons();
  const lesson = lessons[symbol.length % lessons.length];
  const item = ITEMS.find((i) => i.symbol === symbol);
  const name = item?.name ?? symbol;
  const watched = app.watchlist.some((w) => w.symbol === symbol);
  const up = (quote?.change ?? 0) >= 0;

  return (
    <div className="space-y-4">
      <div className="flex">
        <SymbolSearch onSelect={onSelect} />
      </div>
      <div className="flex flex-wrap gap-2 text-sm">
        {[
          ...new Set([...app.watchlist.map((w) => w.symbol), 'VOO', 'SPY', 'AAPL', 'MSFT', 'KO']),
        ].map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={s === symbol}
            onClick={() => onSelect(s)}
            className="rounded-full border border-line bg-surface px-3 py-1 aria-pressed:border-acc aria-pressed:text-acc"
          >
            {s}
          </button>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_390px]">
        <div className="min-w-0 space-y-4">
          <section className="card">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="flex items-center gap-2 text-xl font-bold">
                  {name} <span className="font-normal text-dim">{symbol}</span>
                  <button
                    type="button"
                    onClick={() => void app.toggleWatchlist(symbol)}
                    title={t('market.toggleWatchlist')}
                    aria-label={t('market.toggleWatchlist')}
                    aria-pressed={watched}
                  >
                    <Star className={`h-4 w-4 ${watched ? 'fill-warn text-warn' : 'text-dim'}`} />
                  </button>
                </h2>
                {item && (
                  <div className="text-sm text-dim">
                    {t(`market.catalogCategories.${item.sector}`)}
                  </div>
                )}
              </div>
              {quote ? (
                <div className="text-right">
                  <div className="text-2xl font-bold tabular-nums">
                    {formatCurrency(quote.price, 'USD', i18n.language)}
                  </div>
                  <div className={up ? 'text-up' : 'text-down'}>
                    {up ? '▲' : '▼'}{' '}
                    {t('guide.sinceYesterday', {
                      change: formatCurrency(Math.abs(quote.change), 'USD', i18n.language),
                    })}
                  </div>
                </div>
              ) : (
                <span className="text-dim">{t('market.loadingQuote')}</span>
              )}
            </div>
            <div className="my-3 h-72">
              {candles?.length ? (
                <PriceChart
                  chartKey={chartKey}
                  candles={candles}
                  liveQuote={quote}
                  mode={chartMode}
                  showVolume={false}
                />
              ) : (
                <p className="py-10 text-center text-dim">
                  {candles ? t('market.noChartData') : t('common.loading')}
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <div className="flex flex-wrap gap-1">
                {TIMEFRAMES.map((tf) => (
                  <button
                    key={tf.id}
                    type="button"
                    aria-pressed={timeframe === tf.id}
                    onClick={() => setTimeframe(tf.id)}
                    className="chip"
                  >
                    {t(`guide.ranges.${tf.id}`)}
                  </button>
                ))}
              </div>
              <div className="flex gap-1">
                {(['area', 'candles'] as const).map((option) => (
                  <button
                    key={option}
                    type="button"
                    aria-pressed={chartMode === option}
                    onClick={() => selectChartMode(option)}
                    className="chip"
                  >
                    {t(option === 'area' ? 'market.line' : 'market.candles')}
                  </button>
                ))}
              </div>
            </div>
            {chartMode === 'candles' && (
              <p className="mt-2 text-sm text-dim">{t('guide.candleHint')}</p>
            )}
          </section>

          {lesson && (
            <aside className="card border-tip-line bg-tip">
              <b>💡 {t('guide.didYouKnow')}</b>
              <p className="mb-1 mt-1">{lesson.teaser}</p>
              <a href="#/learn" className="underline">
                {t('guide.readLesson')}: {lesson.title}
              </a>
            </aside>
          )}

          <section className="card">
            <h3 className="mb-2 font-semibold">{t('guide.browse')}</h3>
            {US_MARKET_CATALOG.map((category) => (
              <details key={category.id} className="border-t border-line py-2">
                <summary>{t(`market.catalogCategories.${category.id}`)}</summary>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  {category.items.map((i) => (
                    <button
                      key={i.symbol}
                      type="button"
                      onClick={() => {
                        onSelect(i.symbol);
                        document.querySelector('main')?.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                      className="btn-ghost truncate text-left text-sm"
                    >
                      <b>{i.symbol}</b> <span className="text-dim">{i.name}</span>
                    </button>
                  ))}
                </div>
              </details>
            ))}
          </section>
        </div>

        <div>
          <BuyPanel
            key={`${symbol}:${app.portfolio?.id}`}
            app={app}
            symbol={symbol}
            name={name}
            quote={quote}
            fxRate={fxRate}
          />
        </div>
      </div>
    </div>
  );
}

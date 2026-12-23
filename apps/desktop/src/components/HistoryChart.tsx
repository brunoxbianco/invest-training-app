import { useTranslation } from 'react-i18next';
import type { HistoryPoint } from '../api/client';
import { formatCurrency, formatDateTime } from '../utils/format';

/** Portfolio value over time. */
export function HistoryChart({ points, currency }: { points: HistoryPoint[]; currency: string }) {
  const { t, i18n } = useTranslation();
  const first = points[0];
  const last = points.at(-1);
  if (!first || !last || points.length < 3) {
    return <p className="py-8 text-center text-sm text-dim">{t('portfolio.historyEmpty')}</p>;
  }

  const values = points.map((p) => p.totalEquity);
  const all = values.concat(points.flatMap((p) => p.benchmarkEquity ?? []));
  const min = Math.min(...all);
  const max = Math.max(...all);
  const span = max - min || 1;
  const start = Date.parse(first.recordedAt);
  const duration = Date.parse(last.recordedAt) - start || 1;
  const toPath = (valueOf: (p: HistoryPoint) => number | undefined) =>
    points
      .flatMap((p) => {
        const value = valueOf(p);
        if (value === undefined) return [];
        const x = ((Date.parse(p.recordedAt) - start) / duration) * 1000;
        const y = 190 - ((value - min) / span) * 180;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .map((point, i) => `${i ? 'L' : 'M'}${point}`)
      .join('');
  const path = toPath((p) => p.totalEquity);
  const benchmarkPath = toPath((p) => p.benchmarkEquity);
  // Difference in return, in percentage points of the initial cash
  const lead =
    last.benchmarkEquity === undefined
      ? null
      : ((last.totalEquity - last.benchmarkEquity) / first.totalEquity) * 100;

  return (
    <figure className="m-0">
      <div className="text-right text-xs text-dim">
        {formatCurrency(min, currency, i18n.language)} –{' '}
        {formatCurrency(max, currency, i18n.language)}
      </div>
      <svg
        viewBox="0 0 1000 200"
        preserveAspectRatio="none"
        className="h-48 w-full text-acc"
        role="img"
        aria-label={t('portfolio.historyLabel')}
      >
        <path d={`${path}L1000,200L0,200Z`} fill="currentColor" opacity="0.12" />
        <path
          d={path}
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          vectorEffect="non-scaling-stroke"
        />
        {lead !== null && (
          <path
            d={benchmarkPath}
            fill="none"
            className="text-warn"
            stroke="currentColor"
            strokeWidth="2"
            strokeDasharray="6 5"
            vectorEffect="non-scaling-stroke"
          />
        )}
      </svg>
      <figcaption className="flex justify-between text-xs text-dim">
        <span>{formatDateTime(first.recordedAt, i18n.language)}</span>
        <span>{formatDateTime(last.recordedAt, i18n.language)}</span>
      </figcaption>
      {lead !== null && (
        <div className="mt-2 flex flex-wrap justify-between gap-2 text-xs">
          <span className="text-dim">
            <span className="text-acc">━</span> {t('portfolio.legendPortfolio')}{' '}
            <span className="ml-2 text-warn">┅</span> {t('portfolio.legendBenchmark')}
          </span>
          <b className={lead >= 0 ? 'text-up' : 'text-down'}>
            {t(lead >= 0 ? 'portfolio.aheadOfBenchmark' : 'portfolio.behindBenchmark', {
              points: Math.abs(lead).toLocaleString(i18n.language, { maximumFractionDigits: 1 }),
            })}
          </b>
        </div>
      )}
    </figure>
  );
}

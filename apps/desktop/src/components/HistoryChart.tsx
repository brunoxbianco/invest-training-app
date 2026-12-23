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
  const min = Math.min(...values);
  const span = Math.max(...values) - min || 1;
  const start = Date.parse(first.recordedAt);
  const duration = Date.parse(last.recordedAt) - start || 1;
  const path = points
    .map((p, i) => {
      const x = ((Date.parse(p.recordedAt) - start) / duration) * 1000;
      const y = 190 - ((p.totalEquity - min) / span) * 180;
      return `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join('');

  return (
    <figure className="m-0">
      <div className="text-right text-xs text-dim">
        {formatCurrency(min, currency, i18n.language)} –{' '}
        {formatCurrency(Math.max(...values), currency, i18n.language)}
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
      </svg>
      <figcaption className="flex justify-between text-xs text-dim">
        <span>{formatDateTime(first.recordedAt, i18n.language)}</span>
        <span>{formatDateTime(last.recordedAt, i18n.language)}</span>
      </figcaption>
    </figure>
  );
}

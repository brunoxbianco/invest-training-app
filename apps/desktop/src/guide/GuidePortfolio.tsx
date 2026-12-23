import { useTranslation } from 'react-i18next';
import { PortfolioPicker } from '../components/controls';
import { HistoryChart } from '../components/HistoryChart';
import { OrdersTable, PositionsTable, TradesTable } from '../components/tables';
import type { AppData } from '../hooks/useAppData';
import { sectorExposure } from '../lib/trading';
import { formatCurrency, formatPercent } from '../utils/format';
import { NextSteps } from './NextSteps';

export function GuidePortfolio({
  app,
  onOpen,
}: {
  app: AppData;
  onOpen: (symbol: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const base = app.portfolio?.baseCurrency ?? 'USD';
  const money = (v: number) => formatCurrency(v, base, i18n.language);
  const s = app.summary;
  const gain = (s?.totalReturnBase ?? 0) >= 0;
  const slices = s
    ? [
        ...sectorExposure(app.positions).map((e) => ({
          label:
            e.sector === 'other' ? t('guide.other') : t(`market.catalogCategories.${e.sector}`),
          value: e.value,
        })),
        { label: t('guide.cash'), value: s.cashBalance },
      ]
    : [];

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <PortfolioPicker app={app} />
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-4">
          <section className="card">
            {s && (
              <>
                <div className="text-dim">{t('guide.worth')}</div>
                <div className="text-4xl font-bold tabular-nums">{money(s.totalEquity)}</div>
                <div className={gain ? 'text-up' : 'text-down'}>
                  {t(gain ? 'guide.earned' : 'guide.lost', {
                    amount: money(Math.abs(s.totalReturnBase)),
                    percent: formatPercent(s.totalReturnPercent),
                  })}
                </div>
              </>
            )}
            <HistoryChart points={app.history} currency={base} />
          </section>
          <section className="card text-sm">
            <h3 className="mb-2 font-semibold">{t('guide.holdings')}</h3>
            <PositionsTable app={app} onOpen={onOpen} />
          </section>
          <details
            className="card text-sm"
            open={app.orders.some((o) => o.replay === 'needs_review') || undefined}
          >
            <summary className="font-semibold">{t('orders.title')}</summary>
            <h3 className="mb-1 mt-3 font-semibold">{t('orders.allOrders')}</h3>
            <OrdersTable app={app} />
            <h3 className="mb-1 mt-3 font-semibold">{t('orders.tradeHistory')}</h3>
            <TradesTable app={app} />
          </details>
        </div>
        <div className="space-y-4">
          <section className="card">
            <b>{t('guide.diversification')}</b>
            {slices.map((slice) => {
              const percent = s && s.totalEquity > 0 ? (slice.value / s.totalEquity) * 100 : 0;
              return (
                <div key={slice.label} className="mt-3">
                  <div className="flex justify-between text-sm">
                    <span>{slice.label}</span>
                    <span>{Math.round(percent)}%</span>
                  </div>
                  <div className="h-2 rounded-full bg-soft">
                    <div className="h-2 rounded-full bg-acc" style={{ width: `${percent}%` }} />
                  </div>
                </div>
              );
            })}
          </section>
          <NextSteps app={app} />
        </div>
      </div>
    </div>
  );
}

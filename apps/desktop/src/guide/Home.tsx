import { useTranslation } from 'react-i18next';
import { MarketStatusText } from '../components/controls';
import type { AppData } from '../hooks/useAppData';
import { formatCurrency } from '../utils/format';
import { NextSteps } from './NextSteps';

export function Home({ app }: { app: AppData }) {
  const { t, i18n } = useTranslation();
  const base = app.portfolio?.baseCurrency ?? 'USD';
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <h1 className="text-2xl font-bold">{t('guide.welcome')}</h1>
      <p>{t('guide.intro')}</p>
      <MarketStatusText status={app.marketStatus} />
      {app.summary && (
        <section className="card">
          <div className="text-dim">{t('guide.worth')}</div>
          <div className="text-3xl font-bold tabular-nums">
            {formatCurrency(app.summary.totalEquity, base, i18n.language)}
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <a href="#/market" className="btn-primary">
              {t('guide.goMarket')}
            </a>
            <a href="#/portfolio" className="btn-ghost">
              {t('guide.nav.portfolio')}
            </a>
          </div>
        </section>
      )}
      <NextSteps app={app} />
    </div>
  );
}

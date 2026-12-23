import { useTranslation } from 'react-i18next';
import { Briefcase, CandlestickChart, ListOrdered, Settings } from 'lucide-react';
import { apiClient } from '../api/client';
import {
  LanguageButton,
  MarketStatusText,
  ModeSwitch,
  OfflineBanner,
  PortfolioPicker,
} from '../components/controls';
import { OrdersTable, TradesTable } from '../components/tables';
import { CatchUpBanner } from '../components/CatchUpBanner';
import type { AppData } from '../hooks/useAppData';
import type { useHashRoute, View } from '../hooks/useHashRoute';
import { SettingsPage } from '../pages/SettingsPage';
import { formatCurrency } from '../utils/format';
import { ProMarket } from './ProMarket';
import { ProPortfolio } from './ProPortfolio';

const RAIL = [
  ['market', CandlestickChart, 'nav.market'],
  ['portfolio', Briefcase, 'nav.dashboard'],
  ['orders', ListOrdered, 'nav.orders'],
  ['settings', Settings, 'nav.settings'],
] as const;

export function ProShell({ app, route }: { app: AppData; route: ReturnType<typeof useHashRoute> }) {
  const { t, i18n } = useTranslation();
  // Views that exist only in the guide fall back to the terminal's main screen
  const view: View = route.view === 'home' || route.view === 'learn' ? 'market' : route.view;
  const open = (symbol: string) => route.go('market', symbol);

  return (
    <div className="flex h-full flex-col text-xs">
      <OfflineBanner app={app} />
      <CatchUpBanner app={app} />
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-surface px-3 py-1.5">
        <div className="flex items-center gap-4">
          <b className="whitespace-nowrap text-sm">{t('app.name')}</b>
          <MarketStatusText status={app.marketStatus} />
        </div>
        <div className="flex items-center gap-3">
          {app.summary && (
            <span className="tabular-nums">
              <span className="text-dim">{t('pro.equity')} </span>
              <b>
                {formatCurrency(
                  app.summary.totalEquity,
                  app.portfolio?.baseCurrency ?? 'USD',
                  i18n.language,
                )}
              </b>
            </span>
          )}
          <ModeSwitch app={app} />
          <LanguageButton app={app} />
        </div>
      </header>
      <div className="flex min-h-0 flex-1">
        <nav className="flex w-12 shrink-0 flex-col items-center gap-2 border-r border-line bg-surface pt-2">
          {RAIL.map(([id, Icon, label]) => (
            <a
              key={id}
              href={`#/${id}`}
              title={t(label)}
              aria-label={t(label)}
              aria-current={view === id ? 'page' : undefined}
              className="rounded-md p-2 text-dim hover:text-fg aria-[current=page]:bg-soft aria-[current=page]:text-acc"
            >
              <Icon className="h-4 w-4" />
            </a>
          ))}
        </nav>
        <main className="min-w-0 flex-1">
          {view === 'market' && <ProMarket app={app} symbol={route.symbol} onSelect={open} />}
          {view === 'portfolio' && <ProPortfolio app={app} onOpen={open} />}
          {view === 'orders' && (
            <div className="h-full space-y-4 overflow-y-auto p-3">
              <div className="flex flex-wrap justify-between gap-2">
                <PortfolioPicker app={app} />
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => void apiClient.triggerEngineTick().finally(app.refresh)}
                >
                  {t('orders.checkQueueNow')}
                </button>
              </div>
              <h2 className="text-sm font-semibold">{t('orders.allOrders')}</h2>
              <OrdersTable app={app} />
              <h2 className="text-sm font-semibold">{t('orders.tradeHistory')}</h2>
              <TradesTable app={app} />
            </div>
          )}
          {view === 'settings' && (
            <div className="h-full overflow-y-auto p-3 text-sm sm:p-6">
              <SettingsPage app={app} />
            </div>
          )}
        </main>
      </div>
    </div>
  );
}

import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Activity,
  Briefcase,
  CandlestickChart,
  Clock,
  Globe,
  ListOrdered,
  Settings,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type { MarketStatus, Portfolio } from '@invest/shared';
import { apiClient } from './api/client';

type NavTab = 'dashboard' | 'market' | 'orders' | 'settings';

function formatCountdown(targetUtcMs: number, nowMs: number): string {
  const diffSec = Math.max(0, Math.floor((targetUtcMs - nowMs) / 1000));
  const days = Math.floor(diffSec / 86400);
  const hours = Math.floor((diffSec % 86400) / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  if (days > 0) return `${days}d ${hours}h ${mins}m`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${mins}m`;
}

export function App() {
  const { t, i18n } = useTranslation();
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [apiOnline, setApiOnline] = useState<boolean>(false);
  const [marketStatus, setMarketStatus] = useState<MarketStatus | null>(null);
  const [portfolios, setPortfolios] = useState<Portfolio[]>([]);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    let active = true;

    async function loadInitialData() {
      try {
        const [status, settings, list] = await Promise.all([
          apiClient.getMarketStatus(),
          apiClient.getSettings(),
          apiClient.getPortfolios(),
        ]);
        if (!active) return;
        setMarketStatus(status);
        setPortfolios(list);
        setApiOnline(true);
        if (settings?.language && settings.language !== i18n.language) {
          void i18n.changeLanguage(settings.language);
        }
      } catch {
        if (!active) return;
        setApiOnline(false);
      }
    }

    void loadInitialData();
    const poll = setInterval(() => void loadInitialData(), 15_000);
    const clock = setInterval(() => setNowMs(Date.now()), 30_000);

    return () => {
      active = false;
      clearInterval(poll);
      clearInterval(clock);
    };
  }, [i18n]);

  async function toggleLanguage() {
    const nextLang = i18n.language === 'pl' ? 'en' : 'pl';
    await i18n.changeLanguage(nextLang);
    try {
      await apiClient.updateSettings({ language: nextLang });
    } catch {
      // Keep UI language switched even if API is currently offline
    }
  }

  const navItems: Array<{ id: NavTab; label: string; icon: typeof Briefcase }> = [
    { id: 'dashboard', label: t('nav.dashboard'), icon: Briefcase },
    { id: 'market', label: t('nav.market'), icon: CandlestickChart },
    { id: 'orders', label: t('nav.orders'), icon: ListOrdered },
    { id: 'settings', label: t('nav.settings'), icon: Settings },
  ];

  const statusColorClass =
    marketStatus?.state === 'OPEN'
      ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
      : marketStatus?.state === 'PRE_MARKET' || marketStatus?.state === 'AFTER_HOURS'
        ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
        : 'bg-slate-800 text-slate-300 border-slate-700';

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-slate-950 text-slate-100">
      {/* Sidebar */}
      <aside className="flex w-64 flex-col border-r border-slate-800/80 bg-slate-900/60">
        <div className="flex items-center gap-3 border-b border-slate-800/80 px-5 py-4">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400">
            <Activity className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-sm font-semibold tracking-tight text-slate-100">{t('app.name')}</h1>
            <p className="text-xs text-slate-400">{t('app.subtitle')}</p>
          </div>
        </div>

        <nav className="flex-1 space-y-1 p-3">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-medium transition ${
                  isActive
                    ? 'bg-emerald-500/15 text-emerald-300'
                    : 'text-slate-400 hover:bg-slate-800/70 hover:text-slate-200'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-800/80 p-4">
          <div className="flex items-center gap-2 text-xs">
            {apiOnline ? (
              <>
                <Wifi className="h-3.5 w-3.5 text-emerald-400" />
                <span className="text-emerald-400">{t('marketStatus.apiConnected')}</span>
              </>
            ) : (
              <>
                <WifiOff className="h-3.5 w-3.5 text-rose-400" />
                <span className="text-rose-400">{t('marketStatus.apiOffline')}</span>
              </>
            )}
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex flex-1 flex-col overflow-hidden">
        {/* Top Market Status Bar */}
        <header className="flex items-center justify-between border-b border-slate-800/80 bg-slate-900/40 px-6 py-3">
          <div className="flex items-center gap-3">
            <span className="text-xs font-medium uppercase tracking-wider text-slate-400">
              {t('marketStatus.exchange')}
            </span>
            {marketStatus && (
              <div
                className={`flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium ${statusColorClass}`}
              >
                <Clock className="h-3.5 w-3.5" />
                <span>{t(`marketStatus.${marketStatus.state}`)}</span>
                <span className="text-slate-400">|</span>
                <span>
                  {marketStatus.isRegularOpen
                    ? `${t('marketStatus.nextClose')} ${formatCountdown(marketStatus.nextCloseAt, nowMs)}`
                    : `${t('marketStatus.nextOpen')} ${formatCountdown(marketStatus.nextOpenAt, nowMs)}`}
                </span>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => void toggleLanguage()}
            className="flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-800/60 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-slate-800"
          >
            <Globe className="h-3.5 w-3.5 text-emerald-400" />
            <span>{i18n.language === 'pl' ? 'PL -> EN' : 'EN -> PL'}</span>
          </button>
        </header>

        {/* Content Area */}
        <main className="flex-1 overflow-y-auto p-6">
          {activeTab === 'dashboard' && (
            <div className="mx-auto max-w-5xl space-y-6">
              <div>
                <h2 className="text-2xl font-semibold tracking-tight">{t('dashboard.title')}</h2>
                <p className="mt-1 text-sm text-slate-400">{t('dashboard.subtitle')}</p>
              </div>

              <div className="space-y-3">
                <h3 className="text-sm font-medium uppercase tracking-wider text-slate-400">
                  {t('dashboard.portfoliosTitle')}
                </h3>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {portfolios.map((p) => (
                    <div
                      key={p.id}
                      className="rounded-xl border border-slate-800 bg-slate-900/70 p-5 shadow-sm"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-slate-100">{p.name}</span>
                        <span className="rounded bg-slate-800 px-2 py-0.5 text-xs font-medium text-emerald-400">
                          {p.baseCurrency}
                        </span>
                      </div>
                      <div className="mt-4">
                        <div className="text-xs text-slate-400">{t('dashboard.cashBalance')}</div>
                        <div className="mt-1 text-2xl font-bold tabular-nums text-slate-50">
                          {p.cashBalance.toLocaleString(i18n.language === 'pl' ? 'pl-PL' : 'en-US', {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}{' '}
                          {p.baseCurrency}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-xl border border-slate-800/80 bg-slate-900/40 p-4 text-sm text-slate-400">
                {t('dashboard.comingNext')}
              </div>
            </div>
          )}

          {activeTab === 'market' && (
            <div className="mx-auto max-w-3xl rounded-xl border border-slate-800 bg-slate-900/50 p-6">
              <h2 className="text-xl font-semibold">{t('placeholder.marketTitle')}</h2>
              <p className="mt-2 text-sm text-slate-400">{t('placeholder.marketDesc')}</p>
            </div>
          )}

          {activeTab === 'orders' && (
            <div className="mx-auto max-w-3xl rounded-xl border border-slate-800 bg-slate-900/50 p-6">
              <h2 className="text-xl font-semibold">{t('placeholder.ordersTitle')}</h2>
              <p className="mt-2 text-sm text-slate-400">{t('placeholder.ordersDesc')}</p>
            </div>
          )}

          {activeTab === 'settings' && (
            <div className="mx-auto max-w-3xl rounded-xl border border-slate-800 bg-slate-900/50 p-6">
              <h2 className="text-xl font-semibold">{t('placeholder.settingsTitle')}</h2>
              <p className="mt-2 text-sm text-slate-400">{t('placeholder.settingsDesc')}</p>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}

export default App;

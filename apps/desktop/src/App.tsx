import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Activity,
  Briefcase,
  CandlestickChart,
  Clock,
  Globe,
  ListOrdered,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type { MarketStatus, Portfolio, UserSettings } from '@invest/shared';
import { apiClient } from './api/client';
import { DashboardPage } from './pages/DashboardPage';
import { MarketPage } from './pages/MarketPage';
import { OrdersPage } from './pages/OrdersPage';
import { SettingsPage } from './pages/SettingsPage';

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
  const [settings, setSettings] = useState<UserSettings | null>(null);
  const [portfolios, setPortfolios] = useState<Portfolio[]>([]);
  const [selectedPortfolioId, setSelectedPortfolioId] = useState<string>('');
  const [selectedSymbol, setSelectedSymbol] = useState<string>('AAPL');
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(false);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const refreshPortfolios = useCallback(async (preferredId?: string) => {
    const list = await apiClient.getPortfolios();
    setPortfolios(list);
    setSelectedPortfolioId((prev) => {
      if (preferredId && list.some((p) => p.id === preferredId)) return preferredId;
      if (prev && list.some((p) => p.id === prev)) return prev;
      return list[0]?.id ?? '';
    });
  }, []);

  useEffect(() => {
    let active = true;

    async function loadInitialData() {
      try {
        const [status, userSettings, list] = await Promise.all([
          apiClient.getMarketStatus(),
          apiClient.getSettings(),
          apiClient.getPortfolios(),
        ]);
        if (!active) return;
        setMarketStatus(status);
        setSettings(userSettings);
        setPortfolios(list);
        setSelectedPortfolioId((prev) =>
          prev && list.some((p) => p.id === prev) ? prev : (list[0]?.id ?? ''),
        );
        setApiOnline(true);
        if (userSettings?.language && userSettings.language !== i18n.language) {
          void i18n.changeLanguage(userSettings.language);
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
      const updated = await apiClient.updateSettings({ language: nextLang });
      setSettings(updated);
    } catch {
      // Keep UI language switched even if API is currently offline
    }
  }

  const activePortfolio = portfolios.find((p) => p.id === selectedPortfolioId) ?? portfolios[0];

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
      {/* Sidebar (collapsible TradingView-style rail) */}
      <aside
        className={`flex shrink-0 flex-col border-r border-slate-800/80 bg-[#0f1420] transition-all duration-150 ${
          sidebarCollapsed ? 'w-16' : 'w-60'
        }`}
      >
        <div className="flex items-center justify-between border-b border-slate-800/80 px-3.5 py-3.5">
          <div className="flex items-center gap-2.5 overflow-hidden">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400">
              <Activity className="h-4 w-4" />
            </div>
            {!sidebarCollapsed && (
              <div className="truncate">
                <h1 className="text-sm font-semibold tracking-tight text-slate-100">
                  {t('app.name')}
                </h1>
                <p className="text-[11px] text-slate-400">{t('app.subtitle')}</p>
              </div>
            )}
          </div>
          {!sidebarCollapsed && (
            <button
              type="button"
              onClick={() => setSidebarCollapsed(true)}
              className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
              title={t('nav.collapseSidebar')}
            >
              <PanelLeftClose className="h-4 w-4" />
            </button>
          )}
        </div>

        <nav className="flex-1 space-y-1 p-2.5">
          {sidebarCollapsed && (
            <button
              type="button"
              onClick={() => setSidebarCollapsed(false)}
              className="mb-2 flex w-full items-center justify-center rounded-lg py-2 text-slate-400 hover:bg-slate-800/70 hover:text-slate-200"
              title={t('nav.expandSidebar')}
            >
              <PanelLeftOpen className="h-4 w-4" />
            </button>
          )}
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                title={sidebarCollapsed ? item.label : undefined}
                className={`flex w-full items-center rounded-lg py-2.5 text-sm font-medium transition ${
                  sidebarCollapsed ? 'justify-center px-2' : 'gap-3 px-3 text-left'
                } ${
                  isActive
                    ? 'bg-emerald-500/15 text-emerald-300'
                    : 'text-slate-400 hover:bg-slate-800/70 hover:text-slate-200'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-800/80 p-3.5">
          <div
            className={`flex items-center text-xs ${
              sidebarCollapsed ? 'justify-center' : 'gap-2'
            }`}
            title={apiOnline ? t('marketStatus.apiConnected') : t('marketStatus.apiOffline')}
          >
            {apiOnline ? (
              <>
                <Wifi className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                {!sidebarCollapsed && (
                  <span className="truncate text-emerald-400">{t('marketStatus.apiConnected')}</span>
                )}
              </>
            ) : (
              <>
                <WifiOff className="h-3.5 w-3.5 shrink-0 text-rose-400" />
                {!sidebarCollapsed && (
                  <span className="truncate text-rose-400">{t('marketStatus.apiOffline')}</span>
                )}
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
        <main
          className={
            activeTab === 'market'
              ? 'flex min-h-0 flex-1 overflow-hidden'
              : 'flex-1 overflow-y-auto p-6'
          }
        >
          {activeTab === 'dashboard' && (
            <DashboardPage
              portfolios={portfolios}
              selectedPortfolioId={selectedPortfolioId}
              onSelectPortfolio={setSelectedPortfolioId}
              onPortfoliosChanged={refreshPortfolios}
              onNavigateToMarket={(sym) => {
                if (sym) setSelectedSymbol(sym);
                setActiveTab('market');
              }}
            />
          )}

          {activeTab === 'market' && (
            <MarketPage
              initialSymbol={selectedSymbol}
              portfolio={activePortfolio}
              settings={settings}
              marketStatus={marketStatus}
              onPortfolioActivity={() => refreshPortfolios(selectedPortfolioId)}
            />
          )}

          {activeTab === 'orders' && <OrdersPage portfolio={activePortfolio} />}

          {activeTab === 'settings' && (
            <SettingsPage settings={settings} onSettingsUpdated={setSettings} />
          )}
        </main>
      </div>
    </div>
  );
}

export default App;

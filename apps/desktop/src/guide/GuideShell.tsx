import { useTranslation } from 'react-i18next';
import { Settings } from 'lucide-react';
import { LanguageButton, ModeSwitch, OfflineBanner } from '../components/controls';
import { CatchUpBanner } from '../components/CatchUpBanner';
import type { AppData } from '../hooks/useAppData';
import type { useHashRoute, View } from '../hooks/useHashRoute';
import { SettingsPage } from '../pages/SettingsPage';
import { GuideMarket } from './GuideMarket';
import { GuidePortfolio } from './GuidePortfolio';
import { Home } from './Home';
import { Learn } from './Learn';

const NAV = ['home', 'market', 'portfolio', 'learn'] as const;

export function GuideShell({
  app,
  route,
}: {
  app: AppData;
  route: ReturnType<typeof useHashRoute>;
}) {
  const { t } = useTranslation();
  // The guide keeps orders on the portfolio screen
  const view: View = route.view === 'orders' ? 'portfolio' : route.view;
  const open = (symbol: string) => route.go('market', symbol);

  return (
    <div className="flex h-full flex-col">
      <OfflineBanner app={app} />
      <CatchUpBanner app={app} />
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-surface px-4 py-3 md:px-7">
        <div className="flex flex-wrap items-center gap-4">
          <b className="text-lg">{t('app.name')}</b>
          <nav className="flex flex-wrap gap-1">
            {NAV.map((id) => (
              <a
                key={id}
                href={`#/${id}`}
                aria-current={view === id ? 'page' : undefined}
                className="rounded-full px-3 py-1.5 text-dim aria-[current=page]:bg-acc/10 aria-[current=page]:font-semibold aria-[current=page]:text-acc"
              >
                {t(`guide.nav.${id}`)}
              </a>
            ))}
          </nav>
        </div>
        <div className="flex items-center gap-3">
          <ModeSwitch app={app} />
          <LanguageButton app={app} />
          <a
            href="#/settings"
            title={t('nav.settings')}
            aria-label={t('nav.settings')}
            className="text-dim"
          >
            <Settings className="h-5 w-5" />
          </a>
        </div>
      </header>
      <main className="min-h-0 flex-1 overflow-y-auto p-4 md:px-7">
        <div className="mx-auto max-w-6xl">
          {view === 'home' && <Home app={app} />}
          {view === 'market' && <GuideMarket app={app} symbol={route.symbol} onSelect={open} />}
          {view === 'portfolio' && <GuidePortfolio app={app} onOpen={open} />}
          {view === 'learn' && <Learn />}
          {view === 'settings' && <SettingsPage app={app} />}
        </div>
      </main>
    </div>
  );
}

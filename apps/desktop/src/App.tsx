import { useLayoutEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { GuideShell } from './guide/GuideShell';
import { useAppData } from './hooks/useAppData';
import { useHashRoute } from './hooks/useHashRoute';
import { ProShell } from './pro/ProShell';

export default function App() {
  const { t } = useTranslation();
  const app = useAppData();
  const route = useHashRoute();
  const pro = app.settings?.uiMode === 'pro';

  // Layout effect: the theme must be in place before charts read its colours
  useLayoutEffect(() => {
    document.documentElement.dataset.ui = pro ? 'pro' : 'guide';
  }, [pro]);

  if (!app.settings) {
    return (
      <p className="p-8 text-center text-dim">
        {app.online === false ? t('marketStatus.apiOffline') : t('common.loading')}
      </p>
    );
  }
  return pro ? <ProShell app={app} route={route} /> : <GuideShell app={app} route={route} />;
}

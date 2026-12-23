import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Globe, Plus, Trash2 } from 'lucide-react';
import { SUPPORTED_CURRENCIES, type CurrencyCode, type MarketStatus } from '@invest/shared';
import { apiClient, ApiClientError } from '../api/client';
import type { AppData } from '../hooks/useAppData';

export function ModeSwitch({ app }: { app: AppData }) {
  const { t } = useTranslation();
  const current = app.settings?.uiMode ?? 'beginner';
  return (
    <div
      className="flex gap-0.5 rounded-lg border border-line p-0.5 text-xs"
      role="group"
      aria-label={t('mode.label')}
    >
      {(['beginner', 'pro'] as const).map((mode) => (
        <button
          key={mode}
          type="button"
          aria-pressed={current === mode}
          disabled={!app.settings}
          onClick={() => void app.updateSettings({ uiMode: mode })}
          className="rounded-md px-2.5 py-1 font-medium text-dim aria-pressed:bg-acc aria-pressed:text-acc-fg"
        >
          {t(`mode.${mode}`)}
        </button>
      ))}
    </div>
  );
}

export function LanguageButton({ app }: { app: AppData }) {
  const { i18n } = useTranslation();
  const next = i18n.language === 'pl' ? 'en' : 'pl';
  return (
    <button
      type="button"
      onClick={() => void app.updateSettings({ language: next })}
      className="btn-ghost flex items-center gap-1.5 whitespace-nowrap text-xs font-medium"
    >
      <Globe className="h-3.5 w-3.5" />
      {i18n.language.toUpperCase()} → {next.toUpperCase()}
    </button>
  );
}

export function MarketStatusText({ status }: { status: MarketStatus | null }) {
  const { t } = useTranslation();
  if (!status) return null;
  const target = status.isRegularOpen ? status.nextCloseAt : status.nextOpenAt;
  const minutes = Math.max(0, Math.floor((target - Date.now()) / 60_000));
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const countdown = `${days ? `${days}d ` : ''}${days || hours ? `${hours}h ` : ''}${minutes % 60}m`;
  return (
    <span className="text-xs text-dim">
      <span className={status.isRegularOpen ? 'text-up' : status.isExtendedOpen ? 'text-warn' : ''}>
        ● {t(`marketStatus.${status.state}`)}
      </span>{' '}
      · {t(status.isRegularOpen ? 'marketStatus.nextClose' : 'marketStatus.nextOpen')} {countdown}
    </span>
  );
}

export function OfflineBanner({ app }: { app: AppData }) {
  const { t } = useTranslation();
  if (app.online !== false) return null;
  return (
    <div role="alert" className="bg-down px-4 py-1.5 text-center text-xs font-medium text-white">
      {t('marketStatus.apiOffline')}
    </div>
  );
}

/** Portfolio selector with create and delete. */
export function PortfolioPicker({ app }: { app: AppData }) {
  const { t } = useTranslation();
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [currency, setCurrency] = useState<CurrencyCode>('PLN');
  const [cash, setCash] = useState('25000');
  const [error, setError] = useState<string | null>(null);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const created = await apiClient.createPortfolio({
        name: name.trim(),
        baseCurrency: currency,
        initialCash: Number(cash),
      });
      await app.reloadPortfolios(created.id);
      setCreating(false);
      setName('');
    } catch (err) {
      const code = err instanceof ApiClientError ? err.code : 'ERR_INTERNAL_ERROR';
      setError(t(`errors.${code}`));
    }
  }

  async function remove() {
    if (!app.portfolio || !window.confirm(t('dashboard.confirmDelete'))) return;
    await apiClient.deletePortfolio(app.portfolio.id);
    await app.reloadPortfolios();
  }

  return (
    <div className="flex items-center gap-2 text-sm">
      <select
        aria-label={t('nav.dashboard')}
        value={app.portfolio?.id ?? ''}
        onChange={(e) => app.selectPortfolio(e.target.value)}
        className="field w-auto"
      >
        {app.portfolios.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name} ({p.baseCurrency})
          </option>
        ))}
      </select>
      <button
        type="button"
        onClick={() => setCreating(true)}
        className="btn-ghost"
        title={t('dashboard.newPortfolio')}
        aria-label={t('dashboard.newPortfolio')}
      >
        <Plus className="h-4 w-4" />
      </button>
      {app.portfolios.length > 1 && (
        <button
          type="button"
          onClick={() => void remove()}
          className="btn-ghost text-down"
          title={t('dashboard.deletePortfolio')}
          aria-label={t('dashboard.deletePortfolio')}
        >
          <Trash2 className="h-4 w-4" />
        </button>
      )}

      {creating && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <form onSubmit={(e) => void create(e)} className="card w-full max-w-sm space-y-3 text-fg">
            <h3 className="text-lg font-semibold">{t('dashboard.createModalTitle')}</h3>
            <label className="block text-xs text-dim">
              {t('dashboard.portfolioName')}
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t('dashboard.portfolioNamePlaceholder')}
                className="field mt-1 text-sm"
                required
              />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-xs text-dim">
                {t('dashboard.baseCurrency')}
                <select
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
                  className="field mt-1 text-sm"
                >
                  {SUPPORTED_CURRENCIES.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
              <label className="block text-xs text-dim">
                {t('dashboard.initialCash')}
                <input
                  type="number"
                  min="1"
                  step="any"
                  value={cash}
                  onChange={(e) => setCash(e.target.value)}
                  className="field mt-1 text-sm"
                  required
                />
              </label>
            </div>
            {error && <p className="text-xs text-down">{error}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setCreating(false)} className="btn-ghost">
                {t('dashboard.cancel')}
              </button>
              <button type="submit" className="btn-primary">
                {t('dashboard.create')}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check } from 'lucide-react';
import type { UpdateSettingsInput, UserSettings } from '@invest/shared';
import type { AppData } from '../hooks/useAppData';

interface NumberSettingProps {
  value: number;
  max: number;
  step: string;
  className: string;
  onCommit: (value: number) => void;
}

/** Saves on blur or Enter, so half-typed values are never sent to the API. */
function NumberSetting({ value, max, step, className, onCommit }: NumberSettingProps) {
  return (
    <input
      key={value}
      type="number"
      min="0"
      max={max}
      step={step}
      defaultValue={value}
      onBlur={(e) => {
        const next = Math.min(max, Math.max(0, Number(e.target.value)));
        e.target.value = String(next);
        if (next !== value) onCommit(next);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
      }}
      className={className}
    />
  );
}

export function SettingsPage({ app }: { app: AppData }) {
  const { settings } = app;
  const { t } = useTranslation();
  const [local, setLocal] = useState<UserSettings | null>(settings);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');

  useEffect(() => {
    setLocal(settings);
  }, [settings]);

  if (!local) {
    return null;
  }

  async function patchSetting(patch: UpdateSettingsInput) {
    if (!local) return;
    setLocal({ ...local, ...patch });
    setSaveState('saving');
    try {
      await app.updateSettings(patch);
      setSaveState('saved');
      setTimeout(() => setSaveState('idle'), 1500);
    } catch {
      setSaveState('idle');
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex items-start justify-between">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">{t('settings.title')}</h2>
          <p className="mt-1 text-sm text-dim">{t('settings.subtitle')}</p>
        </div>

        {saveState !== 'idle' && (
          <div className="flex items-center gap-1.5 rounded-full bg-soft px-3 py-1 text-xs font-medium text-up">
            <Check className="h-3.5 w-3.5" />
            <span>{saveState === 'saving' ? t('settings.saving') : t('settings.saved')}</span>
          </div>
        )}
      </div>

      {/* Interface & Language */}
      <section className="space-y-4 rounded-xl border border-line bg-surface p-5">
        <h3 className="text-sm font-semibold uppercase tracking-wider text-dim">
          {t('settings.interfaceSection')}
        </h3>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
          <div>
            <div className="text-sm font-medium text-fg">{t('settings.languageLabel')}</div>
            <div className="text-xs text-dim">{t('settings.languageDesc')}</div>
          </div>
          <select
            value={local.language}
            onChange={(e) => void patchSetting({ language: e.target.value })}
            className="rounded-lg border border-line bg-bg px-3 py-1.5 text-sm text-fg"
          >
            <option value="pl">Polski (PL + EN hints)</option>
            <option value="en">English (100% EN)</option>
          </select>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4 border-t border-line pt-4">
          <div>
            <div className="text-sm font-medium text-fg">{t('settings.uiModeLabel')}</div>
            <div className="text-xs text-dim">{t('settings.uiModeDesc')}</div>
          </div>
          <select
            value={local.uiMode}
            onChange={(e) => void patchSetting({ uiMode: e.target.value as 'beginner' | 'pro' })}
            className="rounded-lg border border-line bg-bg px-3 py-1.5 text-sm text-fg"
          >
            <option value="beginner">{t('settings.uiBeginner')}</option>
            <option value="pro">{t('settings.uiPro')}</option>
          </select>
        </div>
      </section>

      {/* Market Hours & Anti-Stale-Price Guard */}
      <section className="space-y-4 rounded-xl border border-line bg-surface p-5">
        <h3 className="text-sm font-semibold uppercase tracking-wider text-dim">
          {t('settings.marketHoursSection')}
        </h3>

        <label className="flex cursor-pointer items-start justify-between gap-4">
          <div>
            <div className="text-sm font-medium text-fg">
              {t('settings.enforceMarketHoursLabel')}
            </div>
            <div className="text-xs text-dim">{t('settings.enforceMarketHoursDesc')}</div>
          </div>
          <input
            type="checkbox"
            checked={local.enforceMarketHours}
            onChange={(e) => void patchSetting({ enforceMarketHours: e.target.checked })}
            className="mt-1 h-4 w-4 accent-acc"
          />
        </label>

        <label className="flex cursor-pointer items-start justify-between gap-4 border-t border-line pt-4">
          <div>
            <div className="text-sm font-medium text-fg">
              {t('settings.allowExtendedHoursLabel')}
            </div>
            <div className="text-xs text-dim">{t('settings.allowExtendedHoursDesc')}</div>
          </div>
          <input
            type="checkbox"
            checked={local.allowExtendedHours}
            disabled={!local.enforceMarketHours}
            onChange={(e) => void patchSetting({ allowExtendedHours: e.target.checked })}
            className="mt-1 h-4 w-4 accent-acc disabled:opacity-40"
          />
        </label>
      </section>

      {/* Broker Realism */}
      <section className="space-y-4 rounded-xl border border-line bg-surface p-5">
        <h3 className="text-sm font-semibold uppercase tracking-wider text-dim">
          {t('settings.brokerSection')}
        </h3>

        <label className="flex cursor-pointer items-start justify-between gap-4">
          <div>
            <div className="text-sm font-medium text-fg">{t('settings.allowFractionalLabel')}</div>
            <div className="text-xs text-dim">{t('settings.allowFractionalDesc')}</div>
          </div>
          <input
            type="checkbox"
            checked={local.allowFractionalShares}
            onChange={(e) => void patchSetting({ allowFractionalShares: e.target.checked })}
            className="mt-1 h-4 w-4 accent-acc"
          />
        </label>

        <label className="flex cursor-pointer items-start justify-between gap-4 border-t border-line pt-4">
          <div>
            <div className="text-sm font-medium text-fg">
              {t('settings.enableCommissionsLabel')}
            </div>
            <div className="text-xs text-dim">{t('settings.enableCommissionsDesc')}</div>
          </div>
          <input
            type="checkbox"
            checked={local.enableCommissions}
            onChange={(e) => void patchSetting({ enableCommissions: e.target.checked })}
            className="mt-1 h-4 w-4 accent-acc"
          />
        </label>

        {local.enableCommissions && (
          <div className="grid grid-cols-2 gap-4 pt-1">
            <div>
              <label className="block text-xs text-dim">{t('settings.commissionFlatLabel')}</label>
              <NumberSetting
                value={local.commissionFlatBase}
                max={1000}
                step="0.5"
                onCommit={(value) => void patchSetting({ commissionFlatBase: value })}
                className="mt-1 w-full rounded-lg border border-line bg-bg px-3 py-1.5 text-sm text-fg"
              />
            </div>
            <div>
              <label className="block text-xs text-dim">
                {t('settings.commissionPercentLabel')}
              </label>
              <NumberSetting
                value={local.commissionPercent}
                max={10}
                step="0.05"
                onCommit={(value) => void patchSetting({ commissionPercent: value })}
                className="mt-1 w-full rounded-lg border border-line bg-bg px-3 py-1.5 text-sm text-fg"
              />
            </div>
          </div>
        )}

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4 border-t border-line pt-4">
          <div>
            <div className="text-sm font-medium text-fg">{t('settings.fxSpreadLabel')}</div>
            <div className="text-xs text-dim">{t('settings.fxSpreadDesc')}</div>
          </div>
          <NumberSetting
            value={local.fxSpreadPercent}
            max={5}
            step="0.05"
            onCommit={(value) => void patchSetting({ fxSpreadPercent: value })}
            className="w-24 rounded-lg border border-line bg-bg px-3 py-1.5 text-right text-sm text-fg"
          />
        </div>
      </section>
    </div>
  );
}

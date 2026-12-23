import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check } from 'lucide-react';
import type { UpdateSettingsInput, UserSettings } from '@invest/shared';
import { apiClient } from '../api/client';

interface SettingsPageProps {
  settings: UserSettings | null;
  onSettingsUpdated: (next: UserSettings) => void;
}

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

export function SettingsPage({ settings, onSettingsUpdated }: SettingsPageProps) {
  const { t, i18n } = useTranslation();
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
      const updated = await apiClient.updateSettings(patch);
      onSettingsUpdated(updated);
      if (patch.language && patch.language !== i18n.language) {
        await i18n.changeLanguage(patch.language);
      }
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
          <p className="mt-1 text-sm text-slate-400">{t('settings.subtitle')}</p>
        </div>

        {saveState !== 'idle' && (
          <div className="flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-medium text-emerald-400">
            <Check className="h-3.5 w-3.5" />
            <span>{saveState === 'saving' ? t('settings.saving') : t('settings.saved')}</span>
          </div>
        )}
      </div>

      {/* Interface & Language */}
      <section className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/60 p-5">
        <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-400">
          {t('settings.interfaceSection')}
        </h3>

        <div className="flex items-center justify-between gap-4">
          <div>
            <div className="text-sm font-medium text-slate-100">{t('settings.languageLabel')}</div>
            <div className="text-xs text-slate-400">{t('settings.languageDesc')}</div>
          </div>
          <select
            value={local.language}
            onChange={(e) => void patchSetting({ language: e.target.value })}
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-100"
          >
            <option value="pl">Polski (PL + EN hints)</option>
            <option value="en">English (100% EN)</option>
          </select>
        </div>

        <div className="flex items-center justify-between gap-4 border-t border-slate-800/80 pt-4">
          <div>
            <div className="text-sm font-medium text-slate-100">{t('settings.uiModeLabel')}</div>
            <div className="text-xs text-slate-400">{t('settings.uiModeDesc')}</div>
          </div>
          <select
            value={local.uiMode}
            onChange={(e) => void patchSetting({ uiMode: e.target.value as 'beginner' | 'pro' })}
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-100"
          >
            <option value="beginner">{t('settings.uiBeginner')}</option>
            <option value="pro">{t('settings.uiPro')}</option>
          </select>
        </div>
      </section>

      {/* Market Hours & Anti-Stale-Price Guard */}
      <section className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/60 p-5">
        <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-400">
          {t('settings.marketHoursSection')}
        </h3>

        <label className="flex cursor-pointer items-start justify-between gap-4">
          <div>
            <div className="text-sm font-medium text-slate-100">
              {t('settings.enforceMarketHoursLabel')}
            </div>
            <div className="text-xs text-slate-400">{t('settings.enforceMarketHoursDesc')}</div>
          </div>
          <input
            type="checkbox"
            checked={local.enforceMarketHours}
            onChange={(e) => void patchSetting({ enforceMarketHours: e.target.checked })}
            className="mt-1 h-4 w-4 accent-emerald-500"
          />
        </label>

        <label className="flex cursor-pointer items-start justify-between gap-4 border-t border-slate-800/80 pt-4">
          <div>
            <div className="text-sm font-medium text-slate-100">
              {t('settings.allowExtendedHoursLabel')}
            </div>
            <div className="text-xs text-slate-400">{t('settings.allowExtendedHoursDesc')}</div>
          </div>
          <input
            type="checkbox"
            checked={local.allowExtendedHours}
            disabled={!local.enforceMarketHours}
            onChange={(e) => void patchSetting({ allowExtendedHours: e.target.checked })}
            className="mt-1 h-4 w-4 accent-emerald-500 disabled:opacity-40"
          />
        </label>
      </section>

      {/* Broker Realism */}
      <section className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/60 p-5">
        <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-400">
          {t('settings.brokerSection')}
        </h3>

        <label className="flex cursor-pointer items-start justify-between gap-4">
          <div>
            <div className="text-sm font-medium text-slate-100">
              {t('settings.allowFractionalLabel')}
            </div>
            <div className="text-xs text-slate-400">{t('settings.allowFractionalDesc')}</div>
          </div>
          <input
            type="checkbox"
            checked={local.allowFractionalShares}
            onChange={(e) => void patchSetting({ allowFractionalShares: e.target.checked })}
            className="mt-1 h-4 w-4 accent-emerald-500"
          />
        </label>

        <label className="flex cursor-pointer items-start justify-between gap-4 border-t border-slate-800/80 pt-4">
          <div>
            <div className="text-sm font-medium text-slate-100">
              {t('settings.enableCommissionsLabel')}
            </div>
            <div className="text-xs text-slate-400">{t('settings.enableCommissionsDesc')}</div>
          </div>
          <input
            type="checkbox"
            checked={local.enableCommissions}
            onChange={(e) => void patchSetting({ enableCommissions: e.target.checked })}
            className="mt-1 h-4 w-4 accent-emerald-500"
          />
        </label>

        {local.enableCommissions && (
          <div className="grid grid-cols-2 gap-4 pt-1">
            <div>
              <label className="block text-xs text-slate-400">
                {t('settings.commissionFlatLabel')}
              </label>
              <NumberSetting
                value={local.commissionFlatBase}
                max={1000}
                step="0.5"
                onCommit={(value) => void patchSetting({ commissionFlatBase: value })}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400">
                {t('settings.commissionPercentLabel')}
              </label>
              <NumberSetting
                value={local.commissionPercent}
                max={10}
                step="0.05"
                onCommit={(value) => void patchSetting({ commissionPercent: value })}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-100"
              />
            </div>
          </div>
        )}

        <div className="flex items-center justify-between gap-4 border-t border-slate-800/80 pt-4">
          <div>
            <div className="text-sm font-medium text-slate-100">{t('settings.fxSpreadLabel')}</div>
            <div className="text-xs text-slate-400">{t('settings.fxSpreadDesc')}</div>
          </div>
          <NumberSetting
            value={local.fxSpreadPercent}
            max={5}
            step="0.05"
            onCommit={(value) => void patchSetting({ fxSpreadPercent: value })}
            className="w-24 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-right text-sm text-slate-100"
          />
        </div>
      </section>
    </div>
  );
}

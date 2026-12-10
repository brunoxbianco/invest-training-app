import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Plus, RefreshCw, Trash2, TrendingDown, TrendingUp } from 'lucide-react';
import { SUPPORTED_CURRENCIES, type CurrencyCode, type Portfolio } from '@invest/shared';
import {
  apiClient,
  ApiClientError,
  type EnrichedPosition,
  type PortfolioSummaryResponse,
} from '../api/client';
import { formatCurrency, formatPercent, formatSignedCurrency } from '../utils/format';

interface DashboardPageProps {
  portfolios: Portfolio[];
  selectedPortfolioId: string;
  onSelectPortfolio: (id: string) => void;
  onPortfoliosChanged: (nextSelectedId?: string) => Promise<void>;
  onNavigateToMarket: (symbol?: string) => void;
}

export function DashboardPage({
  portfolios,
  selectedPortfolioId,
  onSelectPortfolio,
  onPortfoliosChanged,
  onNavigateToMarket,
}: DashboardPageProps) {
  const { t, i18n } = useTranslation();
  const [summary, setSummary] = useState<PortfolioSummaryResponse | null>(null);
  const [positions, setPositions] = useState<EnrichedPosition[]>([]);
  const [loading, setLoading] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);

  // New portfolio form state
  const [newName, setNewName] = useState('');
  const [newCurrency, setNewCurrency] = useState<CurrencyCode>('PLN');
  const [newCash, setNewCash] = useState('25000');
  const [formError, setFormError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const loadPortfolioDetails = useCallback(async () => {
    if (!selectedPortfolioId) return;
    setLoading(true);
    try {
      const [sum, pos] = await Promise.all([
        apiClient.getPortfolioSummary(selectedPortfolioId),
        apiClient.getPortfolioPositions(selectedPortfolioId),
      ]);
      setSummary(sum);
      setPositions(pos);
    } catch {
      setSummary(null);
      setPositions([]);
    } finally {
      setLoading(false);
    }
  }, [selectedPortfolioId]);

  useEffect(() => {
    void loadPortfolioDetails();
  }, [loadPortfolioDetails]);

  async function handleCreatePortfolio(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    const cashValue = Number(newCash);
    if (!newName.trim() || !Number.isFinite(cashValue) || cashValue <= 0) {
      setFormError(t('errors.ERR_VALIDATION'));
      return;
    }

    setCreating(true);
    try {
      const created = await apiClient.createPortfolio({
        name: newName.trim(),
        baseCurrency: newCurrency,
        initialCash: cashValue,
      });
      setShowCreateModal(false);
      setNewName('');
      setNewCash('25000');
      await onPortfoliosChanged(created.id);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setFormError(t(`errors.${err.code}`));
      } else {
        setFormError(t('errors.ERR_INTERNAL_ERROR'));
      }
    } finally {
      setCreating(false);
    }
  }

  async function handleDeletePortfolio() {
    if (portfolios.length <= 1 || !selectedPortfolioId) return;
    if (!window.confirm(t('dashboard.confirmDelete'))) return;
    await apiClient.deletePortfolio(selectedPortfolioId);
    await onPortfoliosChanged();
  }

  const activePortfolio = portfolios.find((p) => p.id === selectedPortfolioId) ?? portfolios[0];
  const baseCurrency = activePortfolio?.baseCurrency ?? 'USD';
  const showFxColumn = baseCurrency !== 'USD';

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {/* Header & Portfolio Selector */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">{t('dashboard.title')}</h2>
          <p className="mt-1 text-sm text-slate-400">{t('dashboard.subtitle')}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedPortfolioId}
            onChange={(e) => onSelectPortfolio(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm font-medium text-slate-100 focus:border-emerald-500 focus:outline-none"
          >
            {portfolios.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.baseCurrency})
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => void loadPortfolioDetails()}
            className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-300 transition hover:bg-slate-800"
            title={t('dashboard.refresh')}
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>

          <button
            type="button"
            onClick={() => setShowCreateModal(true)}
            className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-sm font-medium text-white transition hover:bg-emerald-500"
          >
            <Plus className="h-4 w-4" />
            <span>{t('dashboard.newPortfolio')}</span>
          </button>

          {portfolios.length > 1 && (
            <button
              type="button"
              onClick={() => void handleDeletePortfolio()}
              className="flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-400 transition hover:bg-rose-500/20"
              title={t('dashboard.deletePortfolio')}
            >
              <Trash2 className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* KPI Cards */}
      {summary && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
            <div className="text-xs font-medium text-slate-400">{t('dashboard.totalEquity')}</div>
            <div className="mt-2 text-2xl font-bold tabular-nums text-slate-50">
              {formatCurrency(summary.totalEquity, baseCurrency, i18n.language)}
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
            <div className="text-xs font-medium text-slate-400">{t('dashboard.cashBalance')}</div>
            <div className="mt-2 text-2xl font-bold tabular-nums text-slate-50">
              {formatCurrency(summary.cashBalance, baseCurrency, i18n.language)}
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
            <div className="text-xs font-medium text-slate-400">
              {t('dashboard.positionsValue')}
            </div>
            <div className="mt-2 text-2xl font-bold tabular-nums text-slate-50">
              {formatCurrency(summary.positionsValue, baseCurrency, i18n.language)}
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
            <div className="text-xs font-medium text-slate-400">{t('dashboard.totalReturn')}</div>
            <div
              className={`mt-2 flex items-baseline gap-2 text-2xl font-bold tabular-nums ${
                summary.totalReturnBase >= 0 ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              <span>{formatSignedCurrency(summary.totalReturnBase, baseCurrency, i18n.language)}</span>
            </div>
            <div
              className={`mt-1 flex items-center gap-1 text-xs font-medium ${
                summary.totalReturnPercent >= 0 ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              {summary.totalReturnPercent >= 0 ? (
                <TrendingUp className="h-3.5 w-3.5" />
              ) : (
                <TrendingDown className="h-3.5 w-3.5" />
              )}
              <span>{formatPercent(summary.totalReturnPercent)}</span>
            </div>
          </div>
        </div>
      )}

      {/* Open Positions Table */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/60">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <h3 className="text-sm font-semibold text-slate-200">{t('dashboard.openPositions')}</h3>
          <span className="text-xs text-slate-400">{positions.length}</span>
        </div>

        {positions.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
            <p className="text-base font-medium text-slate-200">{t('dashboard.noPositionsTitle')}</p>
            <p className="mt-1 max-w-md text-sm text-slate-400">{t('dashboard.noPositionsDesc')}</p>
            <button
              type="button"
              onClick={() => onNavigateToMarket()}
              className="mt-4 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-emerald-500"
            >
              {t('dashboard.goToMarket')}
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-800 text-xs uppercase text-slate-400">
                <tr>
                  <th className="px-5 py-3">{t('dashboard.colSymbol')}</th>
                  <th className="px-4 py-3 text-right">{t('dashboard.colQty')}</th>
                  <th className="px-4 py-3 text-right">{t('dashboard.colAvgEntry')}</th>
                  <th className="px-4 py-3 text-right">{t('dashboard.colCurrentPrice')}</th>
                  <th className="px-4 py-3 text-right">{t('dashboard.colMarketValue')}</th>
                  {showFxColumn && (
                    <>
                      <th className="px-4 py-3 text-right">{t('dashboard.colStockPnl')}</th>
                      <th className="px-4 py-3 text-right">{t('dashboard.colFxPnl')}</th>
                    </>
                  )}
                  <th className="px-5 py-3 text-right">{t('dashboard.colTotalPnl')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {positions.map((pos) => (
                  <tr
                    key={pos.id}
                    onClick={() => onNavigateToMarket(pos.symbol)}
                    className="cursor-pointer transition hover:bg-slate-800/40"
                  >
                    <td className="px-5 py-3.5 font-semibold text-slate-100">{pos.symbol}</td>
                    <td className="px-4 py-3.5 text-right tabular-nums text-slate-300">
                      {pos.quantity}
                    </td>
                    <td className="px-4 py-3.5 text-right tabular-nums text-slate-300">
                      {formatCurrency(pos.avgEntryPrice, pos.instrumentCurrency, i18n.language)}
                    </td>
                    <td className="px-4 py-3.5 text-right tabular-nums text-slate-200">
                      {formatCurrency(pos.currentPrice, pos.instrumentCurrency, i18n.language)}
                    </td>
                    <td className="px-4 py-3.5 text-right tabular-nums font-medium text-slate-100">
                      {formatCurrency(pos.marketValueBase, baseCurrency, i18n.language)}
                    </td>
                    {showFxColumn && (
                      <>
                        <td
                          className={`px-4 py-3.5 text-right tabular-nums ${
                            pos.stockPnlBase >= 0 ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          {formatSignedCurrency(pos.stockPnlBase, baseCurrency, i18n.language)}
                        </td>
                        <td
                          className={`px-4 py-3.5 text-right tabular-nums ${
                            pos.fxPnlBase >= 0 ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          {formatSignedCurrency(pos.fxPnlBase, baseCurrency, i18n.language)}
                        </td>
                      </>
                    )}
                    <td
                      className={`px-5 py-3.5 text-right tabular-nums font-semibold ${
                        pos.netPnlBase >= 0 ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      <div>{formatSignedCurrency(pos.netPnlBase, baseCurrency, i18n.language)}</div>
                      <div className="text-xs font-normal">{formatPercent(pos.netPnlPercent)}</div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create Portfolio Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <form
            onSubmit={(e) => void handleCreatePortfolio(e)}
            className="w-full max-w-md space-y-4 rounded-xl border border-slate-700 bg-slate-900 p-6 shadow-2xl"
          >
            <h3 className="text-lg font-semibold text-slate-100">
              {t('dashboard.createModalTitle')}
            </h3>

            <div>
              <label className="block text-xs font-medium text-slate-400">
                {t('dashboard.portfolioName')}
              </label>
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder={t('dashboard.portfolioNamePlaceholder')}
                className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
                required
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-400">
                  {t('dashboard.baseCurrency')}
                </label>
                <select
                  value={newCurrency}
                  onChange={(e) => setNewCurrency(e.target.value as CurrencyCode)}
                  className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
                >
                  {SUPPORTED_CURRENCIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-400">
                  {t('dashboard.initialCash')}
                </label>
                <input
                  type="number"
                  min="1"
                  step="any"
                  value={newCash}
                  onChange={(e) => setNewCash(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
                  required
                />
              </div>
            </div>

            {formError && (
              <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-400">
                {formError}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="rounded-lg border border-slate-700 px-4 py-2 text-sm text-slate-300 hover:bg-slate-800"
              >
                {t('dashboard.cancel')}
              </button>
              <button
                type="submit"
                disabled={creating}
                className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-500 disabled:opacity-50"
              >
                {t('dashboard.create')}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

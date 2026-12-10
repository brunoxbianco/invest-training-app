import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RefreshCw, XCircle } from 'lucide-react';
import type { Order, Portfolio, Trade } from '@invest/shared';
import { apiClient } from '../api/client';
import { formatCurrency, formatDateTime, formatSignedCurrency } from '../utils/format';

interface OrdersPageProps {
  portfolio: Portfolio | undefined;
}

export function OrdersPage({ portfolio }: OrdersPageProps) {
  const { t, i18n } = useTranslation();
  const [orders, setOrders] = useState<Order[]>([]);
  const [trades, setTrades] = useState<Trade[]>([]);
  const [loading, setLoading] = useState(false);

  const loadData = useCallback(async () => {
    if (!portfolio) return;
    setLoading(true);
    try {
      const [ord, trd] = await Promise.all([
        apiClient.getPortfolioOrders(portfolio.id),
        apiClient.getPortfolioTrades(portfolio.id),
      ]);
      setOrders(ord);
      setTrades(trd);
    } finally {
      setLoading(false);
    }
  }, [portfolio]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  async function handleCancel(orderId: string) {
    await apiClient.cancelOrder(orderId);
    await loadData();
  }

  async function handleCheckQueue() {
    setLoading(true);
    try {
      await apiClient.triggerEngineTick();
      await loadData();
    } finally {
      setLoading(false);
    }
  }

  const baseCurrency = portfolio?.baseCurrency ?? 'USD';

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">{t('orders.title')}</h2>
          <p className="mt-1 text-sm text-slate-400">{t('orders.subtitle')}</p>
        </div>

        <button
          type="button"
          onClick={() => void handleCheckQueue()}
          className="flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-sm font-medium text-slate-200 transition hover:bg-slate-800"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          <span>{t('orders.checkQueueNow')}</span>
        </button>
      </div>

      {/* Orders Table */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/60">
        <div className="border-b border-slate-800 px-5 py-4">
          <h3 className="text-sm font-semibold text-slate-200">
            {t('orders.allOrders')} ({orders.length})
          </h3>
        </div>
        {orders.length === 0 ? (
          <div className="px-5 py-8 text-center text-sm text-slate-400">{t('orders.noOrders')}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-800 text-xs uppercase text-slate-400">
                <tr>
                  <th className="px-5 py-3">{t('orders.colDate')}</th>
                  <th className="px-4 py-3">{t('orders.colSymbol')}</th>
                  <th className="px-4 py-3">{t('orders.colSide')}</th>
                  <th className="px-4 py-3">{t('orders.colType')}</th>
                  <th className="px-4 py-3 text-right">{t('orders.colQty')}</th>
                  <th className="px-4 py-3 text-right">{t('orders.colLimit')}</th>
                  <th className="px-4 py-3">{t('orders.colStatus')}</th>
                  <th className="px-5 py-3 text-right">{t('orders.colAction')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {orders.map((order) => {
                  const canCancel = order.status === 'PENDING' || order.status === 'OPEN';
                  return (
                    <tr key={order.id} className="hover:bg-slate-800/30">
                      <td className="px-5 py-3 text-xs text-slate-400">
                        {formatDateTime(order.createdAt, i18n.language)}
                      </td>
                      <td className="px-4 py-3 font-semibold text-slate-100">{order.symbol}</td>
                      <td
                        className={`px-4 py-3 font-medium ${
                          order.side === 'BUY' ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {order.side}
                      </td>
                      <td className="px-4 py-3 text-slate-300">{order.type}</td>
                      <td className="px-4 py-3 text-right tabular-nums text-slate-200">
                        {order.quantity}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-slate-300">
                        {order.limitPrice
                          ? formatCurrency(order.limitPrice, order.instrumentCurrency, i18n.language)
                          : order.stopPrice
                            ? formatCurrency(
                                order.stopPrice,
                                order.instrumentCurrency,
                                i18n.language,
                              )
                            : '-'}
                      </td>
                      <td className="px-4 py-3">
                        <span className="rounded-full bg-slate-800 px-2.5 py-0.5 text-xs font-medium text-slate-200">
                          {t(`orders.status.${order.status}`)}
                        </span>
                      </td>
                      <td className="px-5 py-3 text-right">
                        {canCancel && (
                          <button
                            type="button"
                            onClick={() => void handleCancel(order.id)}
                            className="inline-flex items-center gap-1 rounded border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-xs font-medium text-rose-400 hover:bg-rose-500/20"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            <span>{t('orders.cancelOrder')}</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Trade History Table */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/60">
        <div className="border-b border-slate-800 px-5 py-4">
          <h3 className="text-sm font-semibold text-slate-200">
            {t('orders.tradeHistory')} ({trades.length})
          </h3>
        </div>
        {trades.length === 0 ? (
          <div className="px-5 py-8 text-center text-sm text-slate-400">{t('orders.noTrades')}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-800 text-xs uppercase text-slate-400">
                <tr>
                  <th className="px-5 py-3">{t('orders.colDate')}</th>
                  <th className="px-4 py-3">{t('orders.colSymbol')}</th>
                  <th className="px-4 py-3">{t('orders.colSide')}</th>
                  <th className="px-4 py-3 text-right">{t('orders.colQty')}</th>
                  <th className="px-4 py-3 text-right">{t('orders.colExecPrice')}</th>
                  <th className="px-4 py-3 text-right">{t('orders.colFxRate')}</th>
                  <th className="px-4 py-3 text-right">{t('orders.colFees')}</th>
                  <th className="px-4 py-3 text-right">{t('orders.colRealizedPnl')}</th>
                  <th className="px-5 py-3">{t('orders.colSource')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {trades.map((tr) => (
                  <tr key={tr.id} className="hover:bg-slate-800/30">
                    <td className="px-5 py-3 text-xs text-slate-400">
                      {formatDateTime(tr.executedAt, i18n.language)}
                    </td>
                    <td className="px-4 py-3 font-semibold text-slate-100">{tr.symbol}</td>
                    <td
                      className={`px-4 py-3 font-medium ${
                        tr.side === 'BUY' ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {tr.side}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-slate-200">
                      {tr.quantity}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-slate-200">
                      {formatCurrency(tr.executionPrice, tr.instrumentCurrency, i18n.language)}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-slate-400">
                      {tr.fxRateToBase.toFixed(4)}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-slate-400">
                      {formatCurrency(tr.fxFeeBase + tr.commissionBase, baseCurrency, i18n.language)}
                    </td>
                    <td
                      className={`px-4 py-3 text-right tabular-nums font-medium ${
                        tr.realizedPnlBase == null
                          ? 'text-slate-500'
                          : tr.realizedPnlBase >= 0
                            ? 'text-emerald-400'
                            : 'text-rose-400'
                      }`}
                    >
                      {tr.realizedPnlBase == null
                        ? '-'
                        : formatSignedCurrency(tr.realizedPnlBase, baseCurrency, i18n.language)}
                    </td>
                    <td className="px-5 py-3 text-xs text-slate-400">
                      <span className="rounded bg-slate-800 px-1.5 py-0.5 text-slate-300">
                        {tr.dataSource}
                      </span>{' '}
                      <span>{formatDateTime(tr.quoteTimestamp, i18n.language)}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

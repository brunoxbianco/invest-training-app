import { useTranslation } from 'react-i18next';
import { apiClient } from '../api/client';
import type { AppData } from '../hooks/useAppData';
import {
  formatCurrency,
  formatDateTime,
  formatPercent,
  formatQuantity,
  formatSignedCurrency,
} from '../utils/format';

const tone = (value: number) => (value >= 0 ? 'text-up' : 'text-down');

function Table({ head, children }: { head: string[]; children: React.ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full whitespace-nowrap text-right tabular-nums [&_td]:border-b [&_td]:border-line [&_td]:px-3 [&_td]:py-2 [&_td:first-child]:text-left [&_th]:border-b [&_th]:border-line [&_th]:px-3 [&_th]:py-2 [&_th]:text-xs [&_th]:font-normal [&_th]:text-dim [&_th:first-child]:text-left">
        <thead>
          <tr>
            {head.map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

const Empty = ({ text }: { text: string }) => (
  <p className="px-3 py-6 text-center text-sm text-dim">{text}</p>
);

export function PositionsTable({
  app,
  onOpen,
}: {
  app: AppData;
  onOpen: (symbol: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const base = app.portfolio?.baseCurrency ?? 'USD';
  const fx = base !== 'USD';
  if (app.positions.length === 0) return <Empty text={t('dashboard.noPositionsTitle')} />;

  return (
    <Table
      head={[
        t('dashboard.colSymbol'),
        t('dashboard.colQty'),
        t('dashboard.colAvgEntry'),
        t('dashboard.colCurrentPrice'),
        t('dashboard.colMarketValue'),
        ...(fx ? [t('dashboard.colStockPnl'), t('dashboard.colFxPnl')] : []),
        t('dashboard.colTotalPnl'),
        '%',
      ]}
    >
      {app.positions.map((p) => (
        <tr key={p.id} className="hover:bg-soft">
          <td>
            <button type="button" onClick={() => onOpen(p.symbol)} className="font-semibold">
              {p.symbol}
            </button>
          </td>
          <td>{formatQuantity(p.quantity, i18n.language)}</td>
          <td>{formatCurrency(p.avgEntryPrice, p.instrumentCurrency, i18n.language)}</td>
          <td>{formatCurrency(p.currentPrice, p.instrumentCurrency, i18n.language)}</td>
          <td>{formatCurrency(p.marketValueBase, base, i18n.language)}</td>
          {fx && (
            <>
              <td className={tone(p.stockPnlBase)}>
                {formatSignedCurrency(p.stockPnlBase, base, i18n.language)}
              </td>
              <td className={tone(p.fxPnlBase)}>
                {formatSignedCurrency(p.fxPnlBase, base, i18n.language)}
              </td>
            </>
          )}
          <td className={`font-semibold ${tone(p.netPnlBase)}`}>
            {formatSignedCurrency(p.netPnlBase, base, i18n.language)}
          </td>
          <td className={tone(p.netPnlPercent)}>{formatPercent(p.netPnlPercent)}</td>
        </tr>
      ))}
    </Table>
  );
}

export function OrdersTable({ app, activeOnly = false }: { app: AppData; activeOnly?: boolean }) {
  const { t, i18n } = useTranslation();
  const isActive = (status: string) => status === 'PENDING' || status === 'OPEN';
  const list = activeOnly ? app.orders.filter((o) => isActive(o.status)) : app.orders;
  if (list.length === 0) return <Empty text={t('orders.noOrders')} />;

  return (
    <Table
      head={[
        t('orders.colDate'),
        t('orders.colSymbol'),
        t('orders.colSide'),
        t('orders.colType'),
        t('orders.colQty'),
        t('orders.colLimit'),
        t('orders.colStatus'),
        t('orders.colAction'),
      ]}
    >
      {list.map((o) => (
        <tr key={o.id}>
          <td className="text-xs text-dim">{formatDateTime(o.createdAt, i18n.language)}</td>
          <td className="font-semibold">{o.symbol}</td>
          <td className={o.side === 'BUY' ? 'text-up' : 'text-down'}>{o.side}</td>
          <td>
            {o.type} · {o.timeInForce}
          </td>
          <td>{formatQuantity(o.quantity, i18n.language)}</td>
          <td>
            {[o.stopPrice, o.limitPrice]
              .filter((price): price is number => price != null)
              .map((price) => formatCurrency(price, o.instrumentCurrency, i18n.language))
              .join(' → ') || '-'}
          </td>
          <td>
            {o.replay === 'catching_up' ? (
              <span className="text-warn">{t('catchUp.checking')}</span>
            ) : o.replay === 'needs_review' ? (
              <span className="text-warn" title={t(`catchUp.issue.${o.replayIssue}`)}>
                {t('catchUp.needsReview')}
                <span className="block text-xs text-dim">
                  {t(`catchUp.issue.${o.replayIssue}`)}
                </span>
              </span>
            ) : (
              t(`orders.status.${o.status}`)
            )}
          </td>
          <td>
            {o.replay === 'needs_review' && (
              <>
                <button
                  type="button"
                  onClick={() => void apiClient.retryCheck(o.id).finally(app.refresh)}
                  className="mr-3 text-xs font-medium text-acc hover:underline"
                >
                  {t('catchUp.retry')}
                </button>
                <button
                  type="button"
                  onClick={() => void apiClient.skipGap(o.id).finally(app.refresh)}
                  className="mr-3 text-xs font-medium text-acc hover:underline"
                  title={t('catchUp.fromNowHint')}
                >
                  {t('catchUp.fromNow')}
                </button>
              </>
            )}
            {isActive(o.status) && o.replay !== 'catching_up' && (
              <button
                type="button"
                onClick={() => void apiClient.cancelOrder(o.id).finally(app.refresh)}
                className="text-xs font-medium text-down hover:underline"
              >
                {t('orders.cancelOrder')}
              </button>
            )}
          </td>
        </tr>
      ))}
    </Table>
  );
}

export function TradesTable({ app }: { app: AppData }) {
  const { t, i18n } = useTranslation();
  const base = app.portfolio?.baseCurrency ?? 'USD';
  if (app.trades.length === 0) return <Empty text={t('orders.noTrades')} />;

  return (
    <Table
      head={[
        t('orders.colDate'),
        t('orders.colSymbol'),
        t('orders.colSide'),
        t('orders.colQty'),
        t('orders.colExecPrice'),
        t('orders.colFxRate'),
        t('orders.colFees'),
        t('orders.colRealizedPnl'),
        t('orders.colSource'),
      ]}
    >
      {app.trades.map((tr) => (
        <tr key={tr.id}>
          <td className="text-xs text-dim">{formatDateTime(tr.executedAt, i18n.language)}</td>
          <td className="font-semibold">{tr.symbol}</td>
          <td className={tr.side === 'BUY' ? 'text-up' : 'text-down'}>{tr.side}</td>
          <td>{formatQuantity(tr.quantity, i18n.language)}</td>
          <td>{formatCurrency(tr.executionPrice, tr.instrumentCurrency, i18n.language)}</td>
          <td>{tr.fxRateToBase.toFixed(4)}</td>
          <td>{formatCurrency(tr.fxFeeBase + tr.commissionBase, base, i18n.language)}</td>
          <td className={tr.realizedPnlBase == null ? 'text-dim' : tone(tr.realizedPnlBase)}>
            {tr.realizedPnlBase == null
              ? '-'
              : formatSignedCurrency(tr.realizedPnlBase, base, i18n.language)}
          </td>
          <td className="text-xs text-dim">
            {tr.dataSource === 'yahoo_replay' ? t('catchUp.source') : tr.dataSource} ·{' '}
            {formatDateTime(tr.quoteTimestamp, i18n.language)}
          </td>
        </tr>
      ))}
    </Table>
  );
}

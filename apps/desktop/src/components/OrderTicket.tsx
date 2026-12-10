import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import {
  calculateOrderExecutionAmounts,
  type FxRate,
  type MarketStatus,
  type OrderSide,
  type OrderType,
  type Portfolio,
  type Quote,
  type TimeInForce,
  type UserSettings,
} from '@invest/shared';
import { apiClient, ApiClientError } from '../api/client';
import { formatCurrency } from '../utils/format';
import { InfoTooltip } from './InfoTooltip';

interface OrderTicketProps {
  symbol: string;
  quote: Quote | null;
  fxRate: FxRate | null;
  portfolio: Portfolio | undefined;
  ownedShares: number;
  settings: UserSettings | null;
  marketStatus: MarketStatus | null;
  onOrderSubmitted: () => Promise<void>;
}

export function OrderTicket({
  symbol,
  quote,
  fxRate,
  portfolio,
  ownedShares,
  settings,
  marketStatus,
  onOrderSubmitted,
}: OrderTicketProps) {
  const { t, i18n } = useTranslation();
  const [side, setSide] = useState<OrderSide>('BUY');
  const [orderType, setOrderType] = useState<OrderType>('MARKET');
  const [quantity, setQuantity] = useState<string>('1');
  const [limitPrice, setLimitPrice] = useState<string>('');
  const [stopPrice, setStopPrice] = useState<string>('');
  const [timeInForce, setTimeInForce] = useState<TimeInForce>('DAY');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{
    kind: 'success' | 'info' | 'error';
    message: string;
  } | null>(null);

  useEffect(() => {
    setFeedback(null);
    if (quote) {
      setLimitPrice(quote.price.toFixed(2));
      setStopPrice((quote.price * 0.95).toFixed(2));
    }
  }, [symbol, quote?.symbol]);

  const baseCurrency = portfolio?.baseCurrency ?? 'USD';
  const parsedQty = Number(quantity);
  const effectivePrice =
    orderType === 'LIMIT' || orderType === 'STOP_LIMIT'
      ? Number(limitPrice) || quote?.price || 0
      : orderType === 'STOP'
        ? Number(stopPrice) || quote?.price || 0
        : (quote?.price ?? 0);

  const midFx = baseCurrency === 'USD' ? 1 : (fxRate?.rate ?? 1);

  const estimate =
    Number.isFinite(parsedQty) && parsedQty > 0 && effectivePrice > 0
      ? calculateOrderExecutionAmounts({
          side,
          quantity: parsedQty,
          executionPrice: effectivePrice,
          instrumentCurrency: 'USD',
          baseCurrency,
          midFxRate: midFx,
          fxSpreadPercent: settings?.fxSpreadPercent ?? 0,
          enableCommissions: settings?.enableCommissions ?? false,
          commissionFlatBase: settings?.commissionFlatBase ?? 0,
          commissionPercent: settings?.commissionPercent ?? 0,
        })
      : null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!portfolio) return;
    setFeedback(null);

    const qtyNum = Number(quantity);
    if (!Number.isFinite(qtyNum) || qtyNum <= 0) {
      setFeedback({ kind: 'error', message: t('errors.ERR_INVALID_ORDER_QUANTITY') });
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiClient.placeOrder({
        portfolioId: portfolio.id,
        symbol,
        side,
        type: orderType,
        quantity: qtyNum,
        limitPrice:
          orderType === 'LIMIT' || orderType === 'STOP_LIMIT' ? Number(limitPrice) : null,
        stopPrice: orderType === 'STOP' || orderType === 'STOP_LIMIT' ? Number(stopPrice) : null,
        timeInForce,
      });

      if (res.filled && res.trade) {
        setFeedback({
          kind: 'success',
          message: t('market.orderFilledMsg', {
            side: res.trade.side,
            qty: res.trade.quantity,
            symbol: res.trade.symbol,
            price: res.trade.executionPrice.toFixed(2),
          }),
        });
      } else if (res.guardReason) {
        setFeedback({
          kind: 'info',
          message: t(`errors.${res.guardReason}`),
        });
      } else {
        setFeedback({
          kind: 'info',
          message: t('market.orderQueuedMsg', { status: t(`orders.status.${res.order.status}`) }),
        });
      }

      await onOrderSubmitted();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setFeedback({ kind: 'error', message: t(`errors.${err.code}`) });
      } else {
        setFeedback({ kind: 'error', message: t('errors.ERR_INTERNAL_ERROR') });
      }
    } finally {
      setSubmitting(false);
    }
  }

  const isMarketClosedGuarded =
    settings?.enforceMarketHours &&
    marketStatus &&
    !marketStatus.isRegularOpen &&
    !(settings.allowExtendedHours && marketStatus.isExtendedOpen);

  return (
    <form
      onSubmit={(e) => void handleSubmit(e)}
      className="flex flex-col gap-4 rounded-xl border border-slate-800 bg-slate-900/70 p-5"
    >
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-slate-100">
          {t('market.orderTicket')} - {symbol}
        </h3>
        {portfolio && (
          <span className="text-xs text-slate-400">
            {portfolio.name} ({baseCurrency})
          </span>
        )}
      </div>

      {/* BUY / SELL Tabs */}
      <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-slate-950 p-1">
        <button
          type="button"
          onClick={() => setSide('BUY')}
          className={`rounded-md py-2 text-xs font-semibold transition ${
            side === 'BUY'
              ? 'bg-emerald-600 text-white'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          {t('market.buy')}
        </button>
        <button
          type="button"
          onClick={() => setSide('SELL')}
          className={`rounded-md py-2 text-xs font-semibold transition ${
            side === 'SELL' ? 'bg-rose-600 text-white' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          {t('market.sell')} ({ownedShares})
        </button>
      </div>

      {/* Order Type & Time in Force with Hover Info Tooltips */}
      <div className="grid grid-cols-2 gap-3">
        <div>
          <div className="flex items-center justify-between">
            <label className="text-xs text-slate-400">{t('market.orderType')}</label>
            <InfoTooltip
              title={`${orderType}`}
              content={t(`market.hints.${orderType}`)}
              align="left"
            />
          </div>
          <select
            value={orderType}
            onChange={(e) => setOrderType(e.target.value as OrderType)}
            className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
          >
            <option value="MARKET">MARKET</option>
            <option value="LIMIT">LIMIT</option>
            <option value="STOP">STOP (Stop-Loss)</option>
            <option value="STOP_LIMIT">STOP_LIMIT</option>
          </select>
        </div>

        <div>
          <div className="flex items-center justify-between">
            <label className="text-xs text-slate-400">{t('market.timeInForce')}</label>
            <InfoTooltip
              title={`${timeInForce}`}
              content={t(`market.tifHints.${timeInForce}`)}
              align="right"
            />
          </div>
          <select
            value={timeInForce}
            onChange={(e) => setTimeInForce(e.target.value as TimeInForce)}
            className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
          >
            <option value="DAY">DAY</option>
            <option value="GTC">GTC</option>
          </select>
        </div>
      </div>

      {/* Quantity */}
      <div>
        <div className="flex items-center justify-between">
          <label className="text-xs text-slate-400">{t('market.quantity')}</label>
          {side === 'SELL' && ownedShares > 0 && (
            <button
              type="button"
              onClick={() => setQuantity(String(ownedShares))}
              className="text-xs text-emerald-400 hover:underline"
            >
              Max ({ownedShares})
            </button>
          )}
        </div>
        <input
          type="number"
          min="0.0001"
          step={settings?.allowFractionalShares ? 'any' : '1'}
          value={quantity}
          onChange={(e) => setQuantity(e.target.value)}
          className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm tabular-nums text-slate-100 focus:border-emerald-500 focus:outline-none"
          required
        />
      </div>

      {/* Limit / Stop Prices */}
      {(orderType === 'LIMIT' || orderType === 'STOP_LIMIT') && (
        <div>
          <div className="flex items-center justify-between">
            <label className="text-xs text-slate-400">{t('market.limitPrice')} (USD)</label>
            <InfoTooltip
              title={t('market.limitPrice')}
              content={t('market.hints.LIMIT')}
              align="right"
            />
          </div>
          <input
            type="number"
            min="0.01"
            step="0.01"
            value={limitPrice}
            onChange={(e) => setLimitPrice(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm tabular-nums text-slate-100 focus:border-emerald-500 focus:outline-none"
            required
          />
        </div>
      )}

      {(orderType === 'STOP' || orderType === 'STOP_LIMIT') && (
        <div>
          <div className="flex items-center justify-between">
            <label className="text-xs text-slate-400">{t('market.stopPrice')} (USD)</label>
            <InfoTooltip
              title={t('market.stopPrice')}
              content={t('market.hints.STOP')}
              align="right"
            />
          </div>
          <input
            type="number"
            min="0.01"
            step="0.01"
            value={stopPrice}
            onChange={(e) => setStopPrice(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm tabular-nums text-slate-100 focus:border-emerald-500 focus:outline-none"
            required
          />
        </div>
      )}

      {/* Cost & FX Preview */}
      {estimate && (
        <div className="space-y-1.5 rounded-lg border border-slate-800 bg-slate-950/70 p-3 text-xs">
          <div className="flex justify-between text-slate-400">
            <span>{t('market.estSubtotal')}</span>
            <span className="tabular-nums text-slate-200">
              {formatCurrency(estimate.notionalInstrument, 'USD', i18n.language)}
            </span>
          </div>
          {baseCurrency !== 'USD' && (
            <div className="flex justify-between text-slate-400">
              <span>{t('market.fxRateLabel')}</span>
              <span className="tabular-nums text-slate-300">
                1 USD = {estimate.effectiveFxRate.toFixed(4)} {baseCurrency}
              </span>
            </div>
          )}
          {(estimate.fxFeeBase > 0 || estimate.commissionBase > 0) && (
            <div className="flex justify-between text-slate-400">
              <span>{t('market.estFees')}</span>
              <span className="tabular-nums text-amber-300">
                {formatCurrency(
                  estimate.fxFeeBase + estimate.commissionBase,
                  baseCurrency,
                  i18n.language,
                )}
              </span>
            </div>
          )}
          <div className="flex justify-between border-t border-slate-800 pt-1.5 font-semibold text-slate-100">
            <span>{t('market.estTotal')}</span>
            <span className="tabular-nums">
              {formatCurrency(Math.abs(estimate.cashDeltaBase), baseCurrency, i18n.language)}
            </span>
          </div>
        </div>
      )}

      {/* Market Closed Warning */}
      {isMarketClosedGuarded && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-2.5 text-xs text-amber-300">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{t('market.closedQueueHint')}</span>
        </div>
      )}

      {/* Submit */}
      <button
        type="submit"
        disabled={submitting || !portfolio}
        className={`w-full rounded-lg py-2.5 text-sm font-semibold text-white transition disabled:opacity-50 ${
          side === 'BUY'
            ? 'bg-emerald-600 hover:bg-emerald-500'
            : 'bg-rose-600 hover:bg-rose-500'
        }`}
      >
        {submitting
          ? t('market.submitting')
          : side === 'BUY'
            ? t('market.submitBuy', { symbol })
            : t('market.submitSell', { symbol })}
      </button>

      {/* Feedback */}
      {feedback && (
        <div
          className={`flex items-start gap-2 rounded-lg border p-2.5 text-xs ${
            feedback.kind === 'success'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
              : feedback.kind === 'info'
                ? 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                : 'border-rose-500/30 bg-rose-500/10 text-rose-300'
          }`}
        >
          {feedback.kind === 'success' ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          ) : (
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}
    </form>
  );
}

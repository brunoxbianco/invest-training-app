import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { OrderSide, OrderType, Quote, TimeInForce } from '@invest/shared';
import { FeedbackNote } from '../components/FeedbackNote';
import { InfoTooltip } from '../components/InfoTooltip';
import type { AppData } from '../hooks/useAppData';
import { useOrderSubmit } from '../hooks/useOrderSubmit';
import { estimateOrder, quantityForAmount } from '../lib/trading';
import { formatCurrency, formatQuantity } from '../utils/format';

const TYPES: OrderType[] = ['MARKET', 'LIMIT', 'STOP', 'STOP_LIMIT'];

interface ProTicketProps {
  app: AppData;
  symbol: string;
  quote: Quote | null;
  fxRate: number | null;
}

export function ProTicket({ app, symbol, quote, fxRate }: ProTicketProps) {
  const { t, i18n } = useTranslation();
  const [side, setSide] = useState<OrderSide>('BUY');
  const [type, setType] = useState<OrderType>('MARKET');
  const [quantity, setQuantity] = useState('1');
  const [limit, setLimit] = useState('');
  const [stop, setStop] = useState('');
  const [tif, setTif] = useState<TimeInForce>('DAY');
  const { submit, submitting, feedback } = useOrderSubmit(app.refresh);
  const { portfolio, settings } = app;

  // Suggest prices once per symbol and side: a buy stop sits above the market, a sell stop below
  const hasQuote = quote !== null;
  useEffect(() => {
    if (!quote) return;
    setLimit(quote.price.toFixed(2));
    setStop((quote.price * (side === 'BUY' ? 1.05 : 0.95)).toFixed(2));
    // `quote` itself is left out: every tick would overwrite what the user typed
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symbol, side, hasQuote]);

  if (!portfolio || !settings) return null;

  const base = portfolio.baseCurrency;
  const hasLimit = type === 'LIMIT' || type === 'STOP_LIMIT';
  const hasStop = type === 'STOP' || type === 'STOP_LIMIT';
  const price = (hasLimit ? Number(limit) : type === 'STOP' ? Number(stop) : quote?.price) || 0;
  const owned = app.positions.find((p) => p.symbol === symbol)?.quantity ?? 0;
  const parsed = Number(quantity);
  const estimate =
    parsed > 0 && price > 0 && fxRate
      ? estimateOrder({
          side,
          quantity: parsed,
          price,
          baseCurrency: base,
          fxRate,
          fees: settings,
        })
      : null;

  function applyPercent(percent: number) {
    if (!portfolio || !settings) return;
    if (side === 'SELL') {
      const share = owned * percent;
      setQuantity(String(settings.allowFractionalShares ? +share.toFixed(8) : Math.floor(share)));
    } else if (price && fxRate) {
      setQuantity(
        String(
          quantityForAmount({
            amount: portfolio.cashBalance * percent,
            price,
            baseCurrency: base,
            fxRate,
            fees: settings,
            fractional: settings.allowFractionalShares,
          }),
        ),
      );
    }
  }

  const marketClosed =
    settings.enforceMarketHours &&
    app.marketStatus &&
    !app.marketStatus.isRegularOpen &&
    !(settings.allowExtendedHours && app.marketStatus.isExtendedOpen);

  const priceField = (label: string, value: string, onChange: (v: string) => void) => (
    <label className="block text-xs text-dim">
      {label} (USD)
      <input
        type="number"
        min="0.01"
        step="0.01"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="field mt-1 text-sm tabular-nums"
        required
      />
    </label>
  );

  return (
    <form
      className="flex flex-col gap-3 p-3"
      onSubmit={(e) => {
        e.preventDefault();
        void submit({
          portfolioId: portfolio.id,
          symbol,
          side,
          type,
          quantity: parsed,
          limitPrice: hasLimit ? Number(limit) : null,
          stopPrice: hasStop ? Number(stop) : null,
          timeInForce: tif,
        });
      }}
    >
      <div className="grid grid-cols-2 gap-1">
        {(['BUY', 'SELL'] as const).map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={side === s}
            onClick={() => setSide(s)}
            className={`rounded py-2.5 font-semibold ${
              side !== s
                ? 'bg-soft text-dim'
                : s === 'BUY'
                  ? 'bg-up text-acc-fg'
                  : 'bg-down text-white'
            }`}
          >
            {t(s === 'BUY' ? 'market.buy' : 'market.sell')}
          </button>
        ))}
      </div>

      <div className="flex items-center justify-between">
        <div className="flex flex-wrap gap-0.5">
          {TYPES.map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={type === value}
              onClick={() => setType(value)}
              className="chip"
            >
              {value.replace('_', '-')}
            </button>
          ))}
        </div>
        <InfoTooltip title={type} content={t(`market.hints.${type}`)} />
      </div>

      <label className="block text-xs text-dim">
        {t('market.quantity')}
        <input
          type="number"
          min="0.00000001"
          step={settings.allowFractionalShares ? 'any' : '1'}
          value={quantity}
          onChange={(e) => setQuantity(e.target.value)}
          className="field mt-1 text-sm tabular-nums"
          required
        />
      </label>
      <div className="flex gap-1 text-xs">
        {[0.1, 0.25, 0.5, 1].map((p) => (
          <button
            key={p}
            type="button"
            onClick={() => applyPercent(p)}
            className="chip border border-line"
          >
            {p === 1 ? 'Max' : `${p * 100}%`}
          </button>
        ))}
      </div>

      {hasStop && priceField(t('market.stopPrice'), stop, setStop)}
      {hasLimit && priceField(t('market.limitPrice'), limit, setLimit)}

      <label className="block text-xs text-dim">
        <span className="flex items-center justify-between">
          {t('market.timeInForce')}
          <InfoTooltip title={tif} content={t(`market.tifHints.${tif}`)} />
        </span>
        <select
          value={tif}
          onChange={(e) => setTif(e.target.value as TimeInForce)}
          className="field mt-1 text-sm"
        >
          <option>DAY</option>
          <option>GTC</option>
        </select>
      </label>

      <dl className="m-0 space-y-1 tabular-nums [&>div]:flex [&>div]:justify-between [&_dd]:m-0 [&_dt]:text-dim">
        <div>
          <dt>{t('pro.cash')}</dt>
          <dd>{formatCurrency(portfolio.cashBalance, base, i18n.language)}</dd>
        </div>
        <div>
          <dt>{t('pro.owned')}</dt>
          <dd>{formatQuantity(owned, i18n.language)}</dd>
        </div>
        {estimate && base !== 'USD' && (
          <div>
            <dt>{t('market.fxRateLabel')}</dt>
            <dd>{estimate.effectiveFxRate.toFixed(4)}</dd>
          </div>
        )}
        {estimate && (
          <>
            <div>
              <dt>{t('market.estFees')}</dt>
              <dd>
                {formatCurrency(estimate.fxFeeBase + estimate.commissionBase, base, i18n.language)}
              </dd>
            </div>
            <div className="border-t border-line pt-1 font-semibold">
              <dt>{t('market.estTotal')}</dt>
              <dd>{formatCurrency(Math.abs(estimate.cashDeltaBase), base, i18n.language)}</dd>
            </div>
          </>
        )}
      </dl>

      {marketClosed && <p className="text-xs text-warn">{t('market.closedQueueHint')}</p>}

      <button
        type="submit"
        disabled={app.catchingUp || submitting}
        className={`rounded py-2.5 font-semibold disabled:opacity-50 ${
          side === 'BUY' ? 'bg-up text-acc-fg' : 'bg-down text-white'
        }`}
      >
        {submitting
          ? t('market.submitting')
          : t(side === 'BUY' ? 'market.submitBuy' : 'market.submitSell', { symbol })}
      </button>
      <FeedbackNote feedback={feedback} />
    </form>
  );
}

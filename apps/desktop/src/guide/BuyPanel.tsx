import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { OrderSide, Quote } from '@invest/shared';
import { FeedbackNote } from '../components/FeedbackNote';
import type { AppData } from '../hooks/useAppData';
import { useOrderSubmit } from '../hooks/useOrderSubmit';
import { estimateOrder, quantityForAmount, sectorExposure, sectorOf } from '../lib/trading';
import { formatCurrency, formatQuantity } from '../utils/format';

type Timing = 'now' | 'limit' | 'stop';

/** Above this share of the portfolio in one sector the guide warns about concentration. */
const SECTOR_WARNING_PERCENT = 35;

interface BuyPanelProps {
  app: AppData;
  symbol: string;
  name: string;
  quote: Quote | null;
  fxRate: number | null;
}

function Step({ n, label }: { n: number; label: string }) {
  return (
    <div className="flex items-center gap-2 font-semibold">
      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-acc text-xs text-acc-fg">
        {n}
      </span>
      {label}
    </div>
  );
}

export function BuyPanel({ app, symbol, name, quote, fxRate }: BuyPanelProps) {
  const { t, i18n } = useTranslation();
  const [side, setSide] = useState<OrderSide>('BUY');
  const [value, setValue] = useState('500');
  const [timing, setTiming] = useState<Timing>('now');
  const [target, setTarget] = useState('');
  const { submit, submitting, feedback } = useOrderSubmit(app.refresh);
  const { portfolio, settings } = app;
  if (!portfolio || !settings) return null;

  const base = portfolio.baseCurrency;
  const money = (v: number) => formatCurrency(v, base, i18n.language);
  const owned = app.positions.find((p) => p.symbol === symbol)?.quantity ?? 0;
  const price = timing === 'now' ? (quote?.price ?? 0) : Number(target);

  // Buying is entered as money, selling as a number of shares
  const quantity =
    side === 'SELL'
      ? Number(value) || 0
      : fxRate
        ? quantityForAmount({
            amount: Number(value),
            price,
            baseCurrency: base,
            fxRate,
            fees: settings,
            fractional: settings.allowFractionalShares,
          })
        : 0;
  const estimate =
    quantity > 0 && price > 0 && fxRate
      ? estimateOrder({ side, quantity, price, baseCurrency: base, fxRate, fees: settings })
      : null;
  const fees = estimate ? estimate.fxFeeBase + estimate.commissionBase : 0;
  const total = estimate ? Math.abs(estimate.cashDeltaBase) : 0;

  const sector = sectorOf(symbol);
  const equity = app.summary?.totalEquity ?? 0;
  const held = sectorExposure(app.positions).find((e) => e.sector === sector)?.value ?? 0;
  const share = equity > 0 ? Math.round(((held + total) / equity) * 100) : 0;
  const concentrated =
    side === 'BUY' &&
    total > 0 &&
    sector !== 'etfs' &&
    sector !== 'other' &&
    share > SECTOR_WARNING_PERCENT;

  const options: Timing[] = side === 'BUY' ? ['now', 'limit'] : ['now', 'limit', 'stop'];

  function chooseSide(next: OrderSide) {
    setSide(next);
    setTiming('now');
    setValue(next === 'BUY' ? '500' : String(owned));
  }

  function chooseTiming(next: Timing) {
    setTiming(next);
    if (next !== 'now' && quote) {
      const factor = next === 'stop' || side === 'BUY' ? 0.95 : 1.05;
      setTarget((quote.price * factor).toFixed(2));
    }
  }

  return (
    <form
      className="card flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        void submit({
          portfolioId: portfolio.id,
          symbol,
          side,
          type: timing === 'now' ? 'MARKET' : timing === 'limit' ? 'LIMIT' : 'STOP',
          quantity,
          limitPrice: timing === 'limit' ? price : null,
          stopPrice: timing === 'stop' ? price : null,
          // A waiting order stays until cancelled, as the labels promise
          timeInForce: timing === 'now' ? 'DAY' : 'GTC',
        });
      }}
    >
      <h2 className="text-xl font-bold">
        {t(side === 'BUY' ? 'guide.buyTitle' : 'guide.sellTitle', { name })}
      </h2>
      {owned > 0 && (
        <div className="flex gap-1 self-start rounded-lg bg-soft p-1 text-sm">
          {(['BUY', 'SELL'] as const).map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={side === s}
              onClick={() => chooseSide(s)}
              className="rounded-md px-3 py-1 aria-pressed:bg-surface aria-pressed:font-semibold"
            >
              {t(s === 'BUY' ? 'guide.buy' : 'guide.sell')}
            </button>
          ))}
        </div>
      )}

      <Step n={1} label={t(side === 'BUY' ? 'guide.howMuch' : 'guide.howMany')} />
      <label className="field flex items-center gap-2 text-2xl">
        <input
          type="number"
          min="0"
          max={side === 'SELL' ? owned : undefined}
          step="any"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          aria-label={t(side === 'BUY' ? 'guide.howMuch' : 'guide.howMany')}
          className="w-full min-w-0 bg-transparent tabular-nums outline-none"
          required
        />
        <span className="text-dim">{side === 'BUY' ? base : t('guide.shares')}</span>
      </label>
      <p className="m-0 text-sm text-dim">
        {side === 'BUY'
          ? t('guide.approxShares', {
              count: formatQuantity(quantity, i18n.language),
              cash: money(portfolio.cashBalance),
            })
          : t('guide.youOwn', { count: formatQuantity(owned, i18n.language) })}
      </p>

      <Step n={2} label={t('guide.when')} />
      {options.map((option) => (
        <label
          key={option}
          className={`flex cursor-pointer items-start justify-between gap-2 rounded-lg border-2 p-3 ${
            timing === option ? 'border-acc' : 'border-line'
          }`}
        >
          <span>
            <b>{t(`guide.timing.${side}.${option}`)}</b>
            <span className="block text-sm text-dim">
              {t(`guide.timing.${side}.${option}Desc`)}
            </span>
          </span>
          <input
            type="radio"
            name="timing"
            checked={timing === option}
            onChange={() => chooseTiming(option)}
          />
        </label>
      ))}
      {timing !== 'now' && (
        <label className="block text-sm text-dim">
          {t('guide.targetPrice')}
          <input
            type="number"
            min="0.01"
            step="0.01"
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            className="field mt-1 tabular-nums"
            required
          />
        </label>
      )}

      <Step n={3} label={t('guide.check')} />
      <p className="m-0 text-sm">
        {t(side === 'BUY' ? 'guide.cost' : 'guide.proceeds', {
          total: money(total),
          fees: money(fees),
        })}
      </p>
      {concentrated && (
        <p className="m-0 rounded-xl border border-tip-line bg-tip p-3 text-sm">
          {t('guide.concentration', {
            sector: t(`market.catalogCategories.${sector}`),
            percent: share,
          })}
        </p>
      )}
      {settings.enforceMarketHours && app.marketStatus && !app.marketStatus.isRegularOpen && (
        <p className="m-0 text-sm text-warn">{t('market.closedQueueHint')}</p>
      )}

      <button
        type="submit"
        disabled={submitting || quantity <= 0 || app.catchingUp}
        className="btn-primary"
      >
        {submitting
          ? t('market.submitting')
          : side === 'BUY'
            ? t('guide.submitBuy', { total: money(total) })
            : t('guide.submitSell', { count: formatQuantity(quantity, i18n.language) })}
      </button>
      <FeedbackNote feedback={feedback} />
      <p className="m-0 text-center text-xs text-dim">{t('guide.virtual')}</p>
    </form>
  );
}

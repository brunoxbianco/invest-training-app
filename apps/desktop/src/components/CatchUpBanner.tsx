import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { CatchUpItem } from '@invest/shared';
import type { AppData } from '../hooks/useAppData';
import { formatCurrency, formatDateTime, formatQuantity } from '../utils/format';

const SEEN_KEY = 'invest.seenCatchUp';
const keyOf = (item: CatchUpItem) => `${item.orderId}:${item.outcome}:${item.at}`;

function readSeen(): string[] {
  try {
    return JSON.parse(localStorage.getItem(SEEN_KEY) ?? '[]') as string[];
  } catch {
    return [];
  }
}

/** Tells the user about orders from the time the app was not running. */
export function CatchUpBanner({ app }: { app: AppData }) {
  const { t, i18n } = useTranslation();
  const [seen, setSeen] = useState(readSeen);
  const toDecide = app.orders.filter((o) => o.replay === 'needs_review').length;
  const results = app.catchUp.items.filter(
    (item) => item.outcome !== 'NEEDS_REVIEW' && !seen.includes(keyOf(item)),
  );

  function dismiss() {
    const next = [...seen, ...results.map(keyOf)].slice(-200);
    localStorage.setItem(SEEN_KEY, JSON.stringify(next));
    setSeen(next);
  }

  if (!app.catchUp.running && toDecide === 0 && results.length === 0) return null;

  return (
    <div role="status" className="border-b border-tip-line bg-tip px-4 py-2 text-sm">
      {app.catchUp.running && <p className="m-0 font-medium">{t('catchUp.running')}</p>}
      {toDecide > 0 && (
        <p className="m-0">
          {t('catchUp.toDecide', { number: toDecide })}{' '}
          <a href="#/orders" className="font-semibold underline">
            {t('catchUp.show')}
          </a>
        </p>
      )}
      {results.length > 0 && (
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <b>{t('catchUp.results')}</b>
            <ul className="m-0 max-h-32 overflow-y-auto pl-4">
              {results.map((item) => (
                <li key={keyOf(item)} className="list-disc">
                  {t(`catchUp.outcome.${item.outcome}`, {
                    order: `${t(item.side === 'BUY' ? 'catchUp.buy' : 'catchUp.sell')} ${formatQuantity(item.quantity, i18n.language)} ${item.symbol}`,
                    price:
                      item.price === null ? '' : formatCurrency(item.price, 'USD', i18n.language),
                    at: item.at ? formatDateTime(item.at, i18n.language) : '',
                  })}
                </li>
              ))}
            </ul>
          </div>
          <button type="button" onClick={dismiss} className="btn-ghost">
            OK
          </button>
        </div>
      )}
    </div>
  );
}

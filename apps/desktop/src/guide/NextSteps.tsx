import { useTranslation } from 'react-i18next';
import type { AppData } from '../hooks/useAppData';
import { sectorOf } from '../lib/trading';
import { useLessons } from './lessons';

export function NextSteps({ app }: { app: AppData }) {
  const { t } = useTranslation();
  const { read } = useLessons();
  const steps = [
    ['firstBuy', app.trades.some((tr) => tr.side === 'BUY'), '#/market'],
    ['etf', app.trades.some((tr) => sectorOf(tr.symbol) === 'etfs'), '#/market/VOO'],
    ['limit', app.orders.some((o) => o.type === 'LIMIT'), '#/market'],
    ['lesson', read.length > 0, '#/learn'],
  ] as const;

  return (
    <section className="card border-tip-line bg-tip">
      <b>{t('guide.nextSteps')}</b>
      <ul className="m-0 mt-2 list-none space-y-1 p-0">
        {steps.map(([id, done, href]) => (
          <li key={id}>
            {done ? '✅' : '⬜'}{' '}
            <a href={href} className={done ? 'text-dim' : 'underline'}>
              {t(`guide.steps.${id}`)}
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

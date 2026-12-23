import { useTranslation } from 'react-i18next';
import { PortfolioPicker } from '../components/controls';
import { HistoryChart } from '../components/HistoryChart';
import { PositionsTable } from '../components/tables';
import type { AppData } from '../hooks/useAppData';
import { formatCurrency, formatPercent, formatSignedCurrency } from '../utils/format';

export function ProPortfolio({ app, onOpen }: { app: AppData; onOpen: (symbol: string) => void }) {
  const { t, i18n } = useTranslation();
  const base = app.portfolio?.baseCurrency ?? 'USD';
  const s = app.summary;
  const money = (v: number) => formatCurrency(v, base, i18n.language);
  const tiles = s
    ? [
        [t('dashboard.totalEquity'), money(s.totalEquity), ''],
        [t('dashboard.cashBalance'), money(s.cashBalance), ''],
        [t('dashboard.positionsValue'), money(s.positionsValue), ''],
        [
          t('dashboard.totalReturn'),
          `${formatSignedCurrency(s.totalReturnBase, base, i18n.language)} (${formatPercent(s.totalReturnPercent)})`,
          s.totalReturnBase >= 0 ? 'text-up' : 'text-down',
        ],
      ]
    : [];

  return (
    <div className="h-full overflow-y-auto">
      <div className="flex justify-end border-b border-line bg-surface px-3 py-2">
        <PortfolioPicker app={app} />
      </div>
      <div className="grid grid-cols-2 border-b border-line bg-surface lg:grid-cols-4">
        {tiles.map(([label, value, tone]) => (
          <div key={label} className="border-r border-line px-4 py-3">
            <div className="text-dim">{label}</div>
            <div className={`text-lg tabular-nums ${tone}`}>{value}</div>
          </div>
        ))}
      </div>
      <div className="border-b border-line bg-surface p-4">
        <HistoryChart points={app.history} currency={base} />
      </div>
      <h2 className="px-3 pt-4 text-sm font-semibold">{t('dashboard.openPositions')}</h2>
      <PositionsTable app={app} onOpen={onOpen} />
    </div>
  );
}

// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '../i18n';
import { apiClient } from '../api/client';
import type { AppData } from '../hooks/useAppData';
import { BuyPanel } from './BuyPanel';

const app = {
  portfolio: { id: 'p1', baseCurrency: 'USD', cashBalance: 1000 },
  settings: {
    allowFractionalShares: true,
    enableCommissions: false,
    enableSpreadSimulation: false,
    commissionFlatBase: 0,
    commissionPercent: 0,
    fxSpreadPercent: 0,
    enforceMarketHours: false,
  },
  positions: [],
  summary: { totalEquity: 1000 },
  marketStatus: null,
  refresh: vi.fn(async () => undefined),
} as unknown as AppData;

const renderPanel = () =>
  render(
    <BuyPanel app={app} symbol="KO" name="Coca-Cola" fxRate={1} quote={{ price: 100 } as never} />,
  );

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('BuyPanel', () => {
  it('turns the amount of money into a market order for shares', () => {
    const place = vi.spyOn(apiClient, 'placeOrder').mockReturnValue(new Promise(() => {}));
    renderPanel();
    fireEvent.submit(screen.getByRole('spinbutton').closest('form') as HTMLFormElement);
    expect(place).toHaveBeenCalledWith(
      expect.objectContaining({ symbol: 'KO', side: 'BUY', type: 'MARKET', quantity: 5 }),
    );
  });

  it('sends a waiting order with a target price that stays until cancelled', () => {
    const place = vi.spyOn(apiClient, 'placeOrder').mockReturnValue(new Promise(() => {}));
    renderPanel();
    fireEvent.click(screen.getAllByRole('radio')[1] as HTMLElement);
    fireEvent.submit(screen.getAllByRole('spinbutton')[0]?.closest('form') as HTMLFormElement);
    expect(place).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'LIMIT', limitPrice: 95, timeInForce: 'GTC' }),
    );
  });
});

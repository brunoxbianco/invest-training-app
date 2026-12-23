import { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type {
  CatchUpStatus,
  MarketStatus,
  Order,
  Portfolio,
  Trade,
  UpdateSettingsInput,
  UserSettings,
} from '@invest/shared';
import {
  apiClient,
  type EnrichedPosition,
  type HistoryPoint,
  type PortfolioSummaryResponse,
  type WatchlistItem,
} from '../api/client';
import { usePolling } from './usePolling';

interface PortfolioData {
  portfolioId: string;
  summary: PortfolioSummaryResponse;
  positions: EnrichedPosition[];
  orders: Order[];
  trades: Trade[];
  history: HistoryPoint[];
}

/** Everything both interfaces share: settings, portfolios, watchlist and the active portfolio. */
export function useAppData() {
  const { i18n } = useTranslation();
  const [online, setOnline] = useState<boolean | null>(null);
  const [marketStatus, setMarketStatus] = useState<MarketStatus | null>(null);
  const [settings, setSettings] = useState<UserSettings | null>(null);
  const [portfolios, setPortfolios] = useState<Portfolio[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [watchlist, setWatchlist] = useState<WatchlistItem[]>([]);
  const [data, setData] = useState<PortfolioData | null>(null);
  const [catchUp, setCatchUp] = useState<CatchUpStatus>({ running: false, reportId: 0, items: [] });

  const portfolio = portfolios.find((p) => p.id === selectedId) ?? portfolios[0];
  const portfolioId = portfolio?.id ?? '';
  const currentId = useRef(portfolioId);
  currentId.current = portfolioId;

  const loadGlobal = useCallback(async () => {
    try {
      const [status, nextSettings, list, pinned] = await Promise.all([
        apiClient.getMarketStatus(),
        apiClient.getSettings(),
        apiClient.getPortfolios(),
        apiClient.getWatchlist(),
      ]);
      setMarketStatus(status);
      setSettings(nextSettings);
      setPortfolios(list);
      setWatchlist(pinned);
      setOnline(true);
      if (nextSettings.language !== i18n.language) {
        void i18n.changeLanguage(nextSettings.language);
      }
    } catch {
      setOnline(false);
    }
  }, [i18n]);

  const loadPortfolio = useCallback(async (id: string) => {
    if (!id) return;
    void apiClient.getCatchUp().then(setCatchUp, () => undefined);
    try {
      const [summary, positions, orders, trades, history] = await Promise.all([
        apiClient.getPortfolioSummary(id),
        apiClient.getPortfolioPositions(id),
        apiClient.getPortfolioOrders(id),
        apiClient.getPortfolioTrades(id),
        apiClient.getPortfolioHistory(id),
      ]);
      // A slow answer for a portfolio that is no longer selected is dropped
      if (id !== currentId.current) return;
      setData({ portfolioId: id, summary, positions, orders, trades, history });
    } catch {
      // The offline banner comes from loadGlobal; keep the last known numbers
    }
  }, []);

  usePolling(() => void loadGlobal(), 15_000, 'global');
  // Watched closely while orders are locked
  const locked = catchUp.running || (data?.orders.some((o) => o.replay === 'catching_up') ?? false);
  usePolling(() => void loadPortfolio(portfolioId), locked ? 2_000 : 15_000, portfolioId);

  const refresh = useCallback(async () => {
    await Promise.all([loadGlobal(), loadPortfolio(portfolioId)]);
  }, [loadGlobal, loadPortfolio, portfolioId]);

  const updateSettings = useCallback(
    async (patch: UpdateSettingsInput) => {
      // Apply at once so switching interface or language feels instant
      setSettings((prev) => (prev ? { ...prev, ...patch } : prev));
      if (patch.language) await i18n.changeLanguage(patch.language);
      setSettings(await apiClient.updateSettings(patch));
    },
    [i18n],
  );

  const toggleWatchlist = useCallback(
    async (symbol: string) => {
      if (watchlist.some((w) => w.symbol === symbol)) await apiClient.removeWatchlist(symbol);
      else await apiClient.addWatchlist(symbol);
      setWatchlist(await apiClient.getWatchlist());
    },
    [watchlist],
  );

  // Numbers of a previously selected portfolio must never show under the new one
  const active = data?.portfolioId === portfolioId ? data : null;

  return {
    online,
    marketStatus,
    settings,
    updateSettings,
    portfolios,
    portfolio,
    selectPortfolio: setSelectedId,
    reloadPortfolios: async (nextId?: string) => {
      setPortfolios(await apiClient.getPortfolios());
      if (nextId) setSelectedId(nextId);
    },
    watchlist,
    toggleWatchlist,
    summary: active?.summary ?? null,
    positions: active?.positions ?? [],
    orders: active?.orders ?? [],
    trades: active?.trades ?? [],
    history: active?.history ?? [],
    catchUp,
    /** Orders of this portfolio are being checked, so it takes no new ones */
    catchingUp: active?.orders.some((o) => o.replay === 'catching_up') ?? false,
    refresh,
  };
}

export type AppData = ReturnType<typeof useAppData>;

import { describe, expect, it, vi } from 'vitest';
import type { Quote } from '@invest/shared';
import { CompositeMarketDataService } from './composite-market-data.service.js';
import type { FinnhubProvider } from './finnhub.provider.js';
import type { YahooFinanceProvider } from './yahoo.provider.js';

function makeQuote(overrides: Partial<Quote>): Quote {
  return {
    symbol: 'AAPL',
    price: 200,
    currency: 'USD',
    previousClose: 198,
    change: 2,
    changePercent: 1.01,
    quoteTimestamp: Date.now(),
    receivedAt: Date.now(),
    source: 'finnhub_rest',
    isLive: true,
    ...overrides,
  };
}

describe('CompositeMarketDataService', () => {
  it('prefers fresh Finnhub WebSocket tick over REST and Yahoo', async () => {
    const wsQuote = makeQuote({ price: 205.5, source: 'finnhub_ws', isLive: true });
    const mockFinnhub = {
      isEnabled: () => true,
      subscribe: vi.fn(),
      getLiveStreamQuote: vi.fn(() => wsQuote),
      fetchRestQuote: vi.fn(),
      close: vi.fn(),
    } as unknown as FinnhubProvider;

    const mockYahoo = {
      fetchQuote: vi.fn(),
    } as unknown as YahooFinanceProvider;

    const service = new CompositeMarketDataService({
      finnhubProvider: mockFinnhub,
      yahooProvider: mockYahoo,
    });

    const quote = await service.getQuote('aapl');
    expect(quote?.price).toBe(205.5);
    expect(quote?.source).toBe('finnhub_ws');
    expect(mockFinnhub.fetchRestQuote).not.toHaveBeenCalled();
    expect(mockYahoo.fetchQuote).not.toHaveBeenCalled();
  });

  it('falls back to Yahoo Finance when Finnhub is disabled and preserves quoteTimestamp', async () => {
    const exactTimestamp = 1765290600000;
    const yahooQuote = makeQuote({
      price: 189.25,
      source: 'yahoo',
      isLive: false,
      quoteTimestamp: exactTimestamp,
    });

    const mockFinnhub = {
      isEnabled: () => false,
      subscribe: vi.fn(),
      getLiveStreamQuote: vi.fn(() => null),
      fetchRestQuote: vi.fn(),
      close: vi.fn(),
    } as unknown as FinnhubProvider;

    const mockYahoo = {
      fetchQuote: vi.fn(async () => yahooQuote),
    } as unknown as YahooFinanceProvider;

    const service = new CompositeMarketDataService({
      finnhubProvider: mockFinnhub,
      yahooProvider: mockYahoo,
    });

    const quote = await service.getQuote('AAPL');
    expect(quote?.source).toBe('yahoo');
    expect(quote?.quoteTimestamp).toBe(exactTimestamp);
  });

  it('returns identity FX rate 1 for same-currency pairs without external calls', async () => {
    const mockYahoo = {
      fetchFxRate: vi.fn(),
    } as unknown as YahooFinanceProvider;

    const service = new CompositeMarketDataService({ yahooProvider: mockYahoo });
    const rate = await service.getFxRate('USD', 'USD');

    expect(rate?.rate).toBe(1);
    expect(rate?.source).toBe('identity');
    expect(mockYahoo.fetchFxRate).not.toHaveBeenCalled();
  });
});

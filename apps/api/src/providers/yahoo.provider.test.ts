import { afterEach, describe, expect, it, vi } from 'vitest';
import { YahooFinanceProvider } from './yahoo.provider.js';

const FROM = Date.parse('2026-12-04T14:30:00Z');
const TO = FROM + 3_600_000;

const respond = (result: unknown, status = 200) =>
  vi
    .spyOn(globalThis, 'fetch')
    .mockImplementation(
      async () => new Response(JSON.stringify({ chart: { result } }), { status }),
    );

afterEach(() => vi.restoreAllMocks());

describe('YahooFinanceProvider.fetchBars', () => {
  it('drops bars outside the period and incomplete rows, and reports splits', async () => {
    const seconds = FROM / 1000;
    const spy = respond([
      {
        // the last one is the current price Yahoo sometimes appends
        timestamp: [seconds, seconds + 60, seconds + 1_000_000],
        indicators: {
          quote: [
            {
              open: [10, null, 12],
              high: [11, null, 12],
              low: [9, null, 12],
              close: [10, null, 12],
              volume: [5, null, 0],
            },
          ],
        },
        events: { splits: { a: { date: seconds } } },
      },
    ]);

    const data = await new YahooFinanceProvider().fetchBars('BRK.B', '1m', FROM, TO);

    expect(data.bars.map((b) => b.time)).toEqual([seconds]);
    expect(data.splits).toEqual([FROM]);
    expect(String(spy.mock.calls[0]?.[0])).toContain('/BRK-B?');
  });

  it('asks for 1-minute bars in pieces of at most a week', async () => {
    const spy = respond([{}]);
    await new YahooFinanceProvider().fetchBars('AAPL', '1m', FROM, FROM + 20 * 86_400_000);
    expect(spy).toHaveBeenCalledTimes(3);
  });

  it('throws when the history cannot be loaded, instead of looking empty', async () => {
    respond(null, 429);
    await expect(new YahooFinanceProvider().fetchBars('AAPL', '1m', FROM, TO)).rejects.toThrow();
  });
});

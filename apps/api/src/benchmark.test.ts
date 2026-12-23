import { describe, expect, it } from 'vitest';
import { withBenchmark } from './benchmark.js';

const at = (iso: string, close: number) => ({
  time: Date.parse(iso) / 1000,
  open: close,
  high: close,
  low: close,
  close,
  volume: 0,
});

const points = [
  { recordedAt: '2026-03-02T15:00:00.000Z', totalEquity: 10_000 },
  { recordedAt: '2026-03-03T15:00:00.000Z', totalEquity: 10_100 },
];

describe('withBenchmark', () => {
  it('scales the initial cash by the benchmark price change', () => {
    const prices = [at('2026-03-02T14:30:00Z', 500), at('2026-03-03T14:30:00Z', 510)];
    expect(withBenchmark(points, prices, null).map((p) => p.benchmarkEquity)).toEqual([
      10_000, 10_200,
    ]);
  });

  it('includes the exchange rate change for a portfolio in another currency', () => {
    const prices = [at('2026-03-02T14:30:00Z', 500), at('2026-03-03T14:30:00Z', 500)];
    const fx = [at('2026-03-02T00:00:00Z', 4), at('2026-03-03T00:00:00Z', 4.4)];
    expect(withBenchmark(points, prices, fx)[1]?.benchmarkEquity).toBeCloseTo(11_000);
  });

  it('leaves the history alone without prices', () => {
    expect(withBenchmark(points, [], null)).toEqual(points);
  });
});

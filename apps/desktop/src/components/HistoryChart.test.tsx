// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import '../i18n';
import { HistoryChart } from './HistoryChart';

const point = (day: number, totalEquity: number, benchmarkEquity?: number) => ({
  recordedAt: `2026-03-0${day}T15:00:00.000Z`,
  totalEquity,
  benchmarkEquity,
});

afterEach(cleanup);

describe('HistoryChart', () => {
  it('waits for enough points before drawing', () => {
    render(<HistoryChart points={[point(1, 100)]} currency="USD" />);
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('says how far the portfolio is ahead of the benchmark', () => {
    render(
      <HistoryChart
        points={[point(1, 1000, 1000), point(2, 1020, 1005), point(3, 1050, 1030)]}
        currency="USD"
      />,
    );
    expect(screen.getByText('o 2 pp lepiej niż S&P 500')).toBeTruthy();
  });

  it('shows only the portfolio without benchmark data', () => {
    render(
      <HistoryChart points={[point(1, 1000), point(2, 1020), point(3, 1050)]} currency="USD" />,
    );
    expect(screen.queryByText(/S&P 500/)).toBeNull();
  });
});

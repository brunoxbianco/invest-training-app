import { useEffect, useRef } from 'react';
import {
  ColorType,
  CrosshairMode,
  LineStyle,
  createChart,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type UTCTimestamp,
} from 'lightweight-charts';
import type { Candle, Order, Quote } from '@invest/shared';
import { rsi, sma } from '../lib/trading';

export type ChartMode = 'candles' | 'area';

interface PriceChartProps {
  /** Changes only when symbol or timeframe changes - triggers fitContent() */
  chartKey: string;
  candles: Candle[];
  liveQuote?: Quote | null;
  mode: ChartMode;
  activeOrders?: Order[];
  showSma?: boolean;
  /** RSI(14) takes the place of the volume bars */
  showRsi?: boolean;
  showVolume?: boolean;
  resetZoomSignal?: number;
}

interface Series {
  main: ISeriesApi<'Candlestick'> | ISeriesApi<'Area'>;
  volume: ISeriesApi<'Histogram'> | null;
  sma: ISeriesApi<'Line'> | null;
  rsi: ISeriesApi<'Line'> | null;
}

function themeColors(element: Element) {
  const style = getComputedStyle(element);
  const read = (name: string) => style.getPropertyValue(`--ui-${name}`).trim();
  return {
    surface: read('surface'),
    line: read('line'),
    dim: read('dim'),
    up: read('up'),
    down: read('down'),
    warn: read('warn'),
    acc: read('acc'),
  };
}

export function PriceChart({
  chartKey,
  candles,
  liveQuote,
  mode,
  activeOrders = [],
  showSma = false,
  showRsi = false,
  showVolume = true,
  resetZoomSignal = 0,
}: PriceChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<Series | null>(null);
  const priceLinesRef = useRef<IPriceLine[]>([]);
  const lastCandleRef = useRef<Candle | null>(null);
  const fittedKeyRef = useRef('');

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const colors = themeColors(container);
    const chart = createChart(container, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: colors.surface },
        textColor: colors.dim,
      },
      grid: { vertLines: { color: colors.line }, horzLines: { color: colors.line } },
      crosshair: { mode: CrosshairMode.Normal },
      rightPriceScale: { borderColor: colors.line, scaleMargins: { top: 0.08, bottom: 0.22 } },
      timeScale: { borderColor: colors.line, timeVisible: true, secondsVisible: false },
    });
    chartRef.current = chart;
    return () => {
      chart.remove();
      chartRef.current = null;
    };
  }, []);

  // Rebuild the series and load the data whenever the dataset or what is shown changes
  useEffect(() => {
    const chart = chartRef.current;
    const container = containerRef.current;
    if (!chart || !container) return;
    const colors = themeColors(container);
    const sorted = [...candles].sort((a, b) => a.time - b.time);
    const closes = sorted.map((c) => c.close);
    const at = (i: number) => (sorted[i] as Candle).time as UTCTimestamp;

    const main =
      mode === 'candles'
        ? chart.addCandlestickSeries({
            upColor: colors.up,
            downColor: colors.down,
            borderVisible: false,
            wickUpColor: colors.up,
            wickDownColor: colors.down,
          })
        : chart.addAreaSeries({
            lineColor: colors.up,
            topColor: `${colors.up}40`,
            bottomColor: `${colors.up}05`,
            lineWidth: 2,
          });
    if (mode === 'candles') {
      (main as ISeriesApi<'Candlestick'>).setData(
        sorted.map((c) => ({ ...c, time: c.time as UTCTimestamp })),
      );
    } else {
      (main as ISeriesApi<'Area'>).setData(
        sorted.map((c) => ({ time: c.time as UTCTimestamp, value: c.close })),
      );
    }

    const series: Series = { main, volume: null, sma: null, rsi: null };

    if (showRsi) {
      series.rsi = chart.addLineSeries({
        priceScaleId: 'rsi',
        color: colors.acc,
        lineWidth: 1,
        title: 'RSI 14',
      });
      series.rsi.priceScale().applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } });
      series.rsi.setData(rsi(closes).map((value, i) => ({ time: at(i + 14), value })));
    } else if (showVolume) {
      series.volume = chart.addHistogramSeries({
        priceFormat: { type: 'volume' },
        priceScaleId: '',
      });
      series.volume.priceScale().applyOptions({ scaleMargins: { top: 0.84, bottom: 0 } });
      series.volume.setData(
        sorted.map((c) => ({
          time: c.time as UTCTimestamp,
          value: c.volume,
          color: `${c.close >= c.open ? colors.up : colors.down}45`,
        })),
      );
    }

    if (showSma) {
      series.sma = chart.addLineSeries({ color: colors.warn, lineWidth: 1, title: 'SMA 20' });
      series.sma.setData(sma(closes, 20).map((value, i) => ({ time: at(i + 19), value })));
    }

    seriesRef.current = series;
    lastCandleRef.current = sorted.at(-1) ?? null;

    // Refreshed candles keep the zoom; only another symbol or range refits
    // Waits two frames: autoSize measures the container only after the first one
    let frame = 0;
    if (fittedKeyRef.current !== chartKey && sorted.length > 0) {
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => {
          chart.timeScale().fitContent();
          fittedKeyRef.current = chartKey;
        });
      });
    }

    return () => {
      cancelAnimationFrame(frame);
      seriesRef.current = null;
      priceLinesRef.current = [];
      // The chart itself may already be gone when the component unmounts
      if (chartRef.current !== chart) return;
      for (const s of [series.main, series.volume, series.sma, series.rsi]) {
        if (s) chart.removeSeries(s);
      }
    };
  }, [candles, mode, chartKey, showSma, showRsi, showVolume]);

  // Move the latest bar on live ticks without touching zoom or pan
  useEffect(() => {
    const series = seriesRef.current;
    const last = lastCandleRef.current;
    if (!series || !last || !liveQuote || !Number.isFinite(liveQuote.price)) return;

    const updated: Candle = {
      ...last,
      close: liveQuote.price,
      high: Math.max(last.high, liveQuote.price),
      low: Math.min(last.low, liveQuote.price),
    };
    lastCandleRef.current = updated;
    const time = updated.time as UTCTimestamp;
    if (mode === 'candles') {
      (series.main as ISeriesApi<'Candlestick'>).update({ ...updated, time });
    } else {
      (series.main as ISeriesApi<'Area'>).update({ time, value: updated.close });
    }
  }, [liveQuote, candles, mode]);

  // Dashed lines for the prices of active orders
  useEffect(() => {
    const series = seriesRef.current;
    const container = containerRef.current;
    if (!series || !container) return;
    const colors = themeColors(container);
    for (const order of activeOrders) {
      const price = order.limitPrice ?? order.stopPrice;
      if (!price) continue;
      priceLinesRef.current.push(
        series.main.createPriceLine({
          price,
          color: order.side === 'BUY' ? colors.up : colors.down,
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          title: `${order.side} ${order.type} (${order.quantity})`,
        }),
      );
    }
    return () => {
      if (seriesRef.current === series) {
        for (const line of priceLinesRef.current) series.main.removePriceLine(line);
      }
      priceLinesRef.current = [];
    };
  }, [activeOrders, candles, mode, showSma, showRsi]);

  useEffect(() => {
    if (resetZoomSignal > 0) chartRef.current?.timeScale().fitContent();
  }, [resetZoomSignal]);

  return <div ref={containerRef} className="h-full w-full overflow-hidden" />;
}

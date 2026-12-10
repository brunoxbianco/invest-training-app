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

export type ChartMode = 'candles' | 'area';

interface PriceChartProps {
  /** Changes only when symbol or timeframe changes - triggers fitContent() */
  chartKey: string;
  candles: Candle[];
  liveQuote?: Quote | null;
  mode: ChartMode;
  activeOrders?: Order[];
  resetZoomSignal?: number;
}

export function PriceChart({
  chartKey,
  candles,
  liveQuote,
  mode,
  activeOrders = [],
  resetZoomSignal = 0,
}: PriceChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const mainSeriesRef = useRef<ISeriesApi<'Candlestick'> | ISeriesApi<'Area'> | null>(null);
  const volumeSeriesRef = useRef<ISeriesApi<'Histogram'> | null>(null);
  const priceLinesRef = useRef<IPriceLine[]>([]);
  const lastCandleRef = useRef<Candle | null>(null);
  const lastFittedKeyRef = useRef<string>('');
  const currentModeRef = useRef<ChartMode>(mode);

  // 1. Initialize chart instance ONCE and keep it responsive in both width and height
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const chart = createChart(container, {
      layout: {
        background: { type: ColorType.Solid, color: '#0d1117' },
        textColor: '#94a3b8',
      },
      grid: {
        vertLines: { color: '#1b2230' },
        horzLines: { color: '#1b2230' },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: '#475569', labelBackgroundColor: '#1e293b' },
        horzLine: { color: '#475569', labelBackgroundColor: '#1e293b' },
      },
      rightPriceScale: {
        borderColor: '#242c3c',
        scaleMargins: {
          top: 0.08,
          bottom: 0.22,
        },
      },
      timeScale: {
        borderColor: '#242c3c',
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 6,
      },
      width: Math.max(300, container.clientWidth),
      height: Math.max(320, container.clientHeight),
    });

    const volumeSeries = chart.addHistogramSeries({
      priceFormat: { type: 'volume' },
      priceScaleId: '',
    });
    volumeSeries.priceScale().applyOptions({
      scaleMargins: {
        top: 0.84,
        bottom: 0,
      },
    });

    chartRef.current = chart;
    volumeSeriesRef.current = volumeSeries;

    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect && rect.width > 0 && rect.height > 0) {
        chart.applyOptions({
          width: Math.floor(rect.width),
          height: Math.floor(rect.height),
        });
      }
    });
    observer.observe(container);

    return () => {
      observer.disconnect();
      priceLinesRef.current = [];
      mainSeriesRef.current = null;
      volumeSeriesRef.current = null;
      chart.remove();
      chartRef.current = null;
    };
  }, []);

  // 2. Recreate ONLY the main series when switching between 'candles' and 'area'
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;

    if (mainSeriesRef.current) {
      chart.removeSeries(mainSeriesRef.current);
      mainSeriesRef.current = null;
      priceLinesRef.current = [];
    }

    currentModeRef.current = mode;

    if (mode === 'candles') {
      mainSeriesRef.current = chart.addCandlestickSeries({
        upColor: '#089981',
        downColor: '#f23645',
        borderVisible: false,
        wickUpColor: '#089981',
        wickDownColor: '#f23645',
      });
    } else {
      mainSeriesRef.current = chart.addAreaSeries({
        lineColor: '#10b981',
        topColor: 'rgba(16, 185, 129, 0.30)',
        bottomColor: 'rgba(16, 185, 129, 0.01)',
        lineWidth: 2,
      });
    }
  }, [mode]);

  // 3. Load candle dataset and call fitContent() ONLY when chartKey (symbol/timeframe) changes
  useEffect(() => {
    const chart = chartRef.current;
    const mainSeries = mainSeriesRef.current;
    const volumeSeries = volumeSeriesRef.current;
    if (!chart || !mainSeries || !volumeSeries) return;

    const sorted = [...candles].sort((a, b) => a.time - b.time);
    lastCandleRef.current = sorted.length > 0 ? (sorted[sorted.length - 1] ?? null) : null;

    if (currentModeRef.current === 'candles') {
      (mainSeries as ISeriesApi<'Candlestick'>).setData(
        sorted.map((c) => ({
          time: c.time as UTCTimestamp,
          open: c.open,
          high: c.high,
          low: c.low,
          close: c.close,
        })),
      );
    } else {
      (mainSeries as ISeriesApi<'Area'>).setData(
        sorted.map((c) => ({
          time: c.time as UTCTimestamp,
          value: c.close,
        })),
      );
    }

    volumeSeries.setData(
      sorted.map((c) => ({
        time: c.time as UTCTimestamp,
        value: c.volume,
        color: c.close >= c.open ? 'rgba(8, 153, 129, 0.28)' : 'rgba(242, 54, 69, 0.28)',
      })),
    );

    if (lastFittedKeyRef.current !== chartKey && sorted.length > 0) {
      chart.timeScale().fitContent();
      lastFittedKeyRef.current = chartKey;
    }
  }, [candles, mode, chartKey]);

  // 4. Update the latest bar in-place on live quote ticks WITHOUT resetting zoom or pan
  useEffect(() => {
    const mainSeries = mainSeriesRef.current;
    const last = lastCandleRef.current;
    if (!mainSeries || !last || !liveQuote || !Number.isFinite(liveQuote.price)) {
      return;
    }

    const updated: Candle = {
      ...last,
      close: liveQuote.price,
      high: Math.max(last.high, liveQuote.price),
      low: Math.min(last.low, liveQuote.price),
    };
    lastCandleRef.current = updated;

    if (currentModeRef.current === 'candles') {
      (mainSeries as ISeriesApi<'Candlestick'>).update({
        time: updated.time as UTCTimestamp,
        open: updated.open,
        high: updated.high,
        low: updated.low,
        close: updated.close,
      });
    } else {
      (mainSeries as ISeriesApi<'Area'>).update({
        time: updated.time as UTCTimestamp,
        value: updated.close,
      });
    }
  }, [liveQuote?.price, liveQuote?.quoteTimestamp]);

  // 5. Update active order price lines in-place WITHOUT touching zoom/pan
  useEffect(() => {
    const mainSeries = mainSeriesRef.current;
    if (!mainSeries) return;

    for (const line of priceLinesRef.current) {
      mainSeries.removePriceLine(line);
    }
    priceLinesRef.current = [];

    for (const order of activeOrders) {
      const price = order.limitPrice ?? order.stopPrice;
      if (price && price > 0) {
        const line = mainSeries.createPriceLine({
          price,
          color: order.side === 'BUY' ? '#34d399' : '#fb7185',
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: `${order.side} ${order.type} (${order.quantity})`,
        });
        priceLinesRef.current.push(line);
      }
    }
  }, [activeOrders, mode]);

  // 6. Manual Reset Zoom button support
  useEffect(() => {
    if (resetZoomSignal > 0 && chartRef.current) {
      chartRef.current.timeScale().fitContent();
    }
  }, [resetZoomSignal]);

  return <div ref={containerRef} className="h-full w-full overflow-hidden" />;
}

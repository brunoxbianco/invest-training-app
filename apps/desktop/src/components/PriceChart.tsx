import { useEffect, useRef } from 'react';
import {
  ColorType,
  CrosshairMode,
  LineStyle,
  createChart,
  type IChartApi,
  type UTCTimestamp,
} from 'lightweight-charts';
import type { Candle, Order } from '@invest/shared';

export type ChartMode = 'candles' | 'area';

interface PriceChartProps {
  candles: Candle[];
  mode: ChartMode;
  activeOrders?: Order[];
}

export function PriceChart({ candles, mode, activeOrders = [] }: PriceChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const chart = createChart(container, {
      layout: {
        background: { type: ColorType.Solid, color: '#0f172a' },
        textColor: '#94a3b8',
      },
      grid: {
        vertLines: { color: '#1e293b' },
        horzLines: { color: '#1e293b' },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
      },
      rightPriceScale: {
        borderColor: '#334155',
      },
      timeScale: {
        borderColor: '#334155',
        timeVisible: true,
        secondsVisible: false,
      },
      width: container.clientWidth,
      height: 380,
    });

    chartRef.current = chart;

    const sortedCandles = [...candles].sort((a, b) => a.time - b.time);

    if (mode === 'candles') {
      const candleSeries = chart.addCandlestickSeries({
        upColor: '#10b981',
        downColor: '#f43f5e',
        borderVisible: false,
        wickUpColor: '#10b981',
        wickDownColor: '#f43f5e',
      });

      candleSeries.setData(
        sortedCandles.map((c) => ({
          time: c.time as UTCTimestamp,
          open: c.open,
          high: c.high,
          low: c.low,
          close: c.close,
        })),
      );

      for (const order of activeOrders) {
        const price = order.limitPrice ?? order.stopPrice;
        if (price && price > 0) {
          candleSeries.createPriceLine({
            price,
            color: order.side === 'BUY' ? '#34d399' : '#fb7185',
            lineWidth: 1,
            lineStyle: LineStyle.Dashed,
            axisLabelVisible: true,
            title: `${order.side} ${order.type} (${order.quantity})`,
          });
        }
      }
    } else {
      const areaSeries = chart.addAreaSeries({
        lineColor: '#10b981',
        topColor: 'rgba(16, 185, 129, 0.35)',
        bottomColor: 'rgba(16, 185, 129, 0.02)',
        lineWidth: 2,
      });

      areaSeries.setData(
        sortedCandles.map((c) => ({
          time: c.time as UTCTimestamp,
          value: c.close,
        })),
      );

      for (const order of activeOrders) {
        const price = order.limitPrice ?? order.stopPrice;
        if (price && price > 0) {
          areaSeries.createPriceLine({
            price,
            color: order.side === 'BUY' ? '#34d399' : '#fb7185',
            lineWidth: 1,
            lineStyle: LineStyle.Dashed,
            axisLabelVisible: true,
            title: `${order.side} ${order.type}`,
          });
        }
      }
    }

    // Volume histogram at bottom 20%
    const volumeSeries = chart.addHistogramSeries({
      priceFormat: { type: 'volume' },
      priceScaleId: '',
    });
    volumeSeries.priceScale().applyOptions({
      scaleMargins: {
        top: 0.82,
        bottom: 0,
      },
    });
    volumeSeries.setData(
      sortedCandles.map((c) => ({
        time: c.time as UTCTimestamp,
        value: c.volume,
        color: c.close >= c.open ? 'rgba(16, 185, 129, 0.28)' : 'rgba(244, 63, 94, 0.28)',
      })),
    );

    chart.timeScale().fitContent();

    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect && rect.width > 0) {
        chart.applyOptions({ width: Math.floor(rect.width) });
      }
    });
    observer.observe(container);

    return () => {
      observer.disconnect();
      chart.remove();
      chartRef.current = null;
    };
  }, [candles, mode, activeOrders]);

  return <div ref={containerRef} className="w-full overflow-hidden rounded-lg" />;
}

import type { Candle, OrderSide, OrderType } from '@invest/shared';

export interface BarOrder {
  side: OrderSide;
  type: OrderType;
  limitPrice: number | null;
  stopPrice: number | null;
  /** A STOP_LIMIT whose stop was already touched */
  armed: boolean;
}

export interface BarResult {
  /** Set when the order fills inside this bar */
  price: number | null;
  /** The fill happened at the opening print, before anything else inside the bar */
  atOpen: boolean;
  /** The stop of a STOP_LIMIT was touched in this bar */
  armed: boolean;
}

/**
 * What a waiting order would have done during one historical bar. Only the open, high,
 * low and close are known, not the path between them, so nothing that depends on an
 * unknown path counts as a fill.
 */
export function evaluateBar(order: BarOrder, bar: Candle): BarResult {
  const { open, high, low, close } = bar;
  const buy = order.side === 'BUY';
  const none: BarResult = { price: null, atOpen: false, armed: order.armed };

  // "Reached" means the price moved to the level in the direction that order type waits for
  const limitMet = (price: number, limit: number) => (buy ? price <= limit : price >= limit);
  const stopMet = (price: number, stop: number) => (buy ? price >= stop : price <= stop);
  const bestForLimit = buy ? low : high;
  const worstForStop = buy ? high : low;

  const asLimit = (armed: boolean): BarResult => {
    const limit = order.limitPrice;
    if (limit == null) return { ...none, armed };
    if (limitMet(open, limit)) return { price: open, atOpen: true, armed };
    if (limitMet(bestForLimit, limit)) return { price: limit, atOpen: false, armed };
    return { ...none, armed };
  };

  switch (order.type) {
    case 'MARKET':
      return { price: open, atOpen: true, armed: false };
    case 'LIMIT':
      return asLimit(false);
    case 'STOP': {
      const stop = order.stopPrice;
      if (stop == null) return none;
      if (stopMet(open, stop)) return { price: open, atOpen: true, armed: false };
      return stopMet(worstForStop, stop) ? { price: stop, atOpen: false, armed: false } : none;
    }
    case 'STOP_LIMIT': {
      if (order.armed) return asLimit(true);
      const stop = order.stopPrice;
      const limit = order.limitPrice;
      if (stop == null || limit == null) return none;
      if (stopMet(open, stop)) return asLimit(true);
      if (!stopMet(worstForStop, stop)) return none;
      // The price passed through the stop, so a limit that allows the stop price filled there
      if (limitMet(stop, limit)) return { price: stop, atOpen: false, armed: true };
      // Otherwise only the close proves the limit was available after the stop
      return limitMet(close, limit)
        ? { price: limit, atOpen: false, armed: true }
        : { price: null, atOpen: false, armed: true };
    }
  }
}

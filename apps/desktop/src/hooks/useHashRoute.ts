import { useCallback, useEffect, useState } from 'react';

export type View = 'home' | 'market' | 'portfolio' | 'orders' | 'learn' | 'settings';

const VIEWS: View[] = ['home', 'market', 'portfolio', 'orders', 'learn', 'settings'];

function read(): { view: View; symbol: string | null } {
  const [, view, symbol] = window.location.hash.split('/');
  return {
    view: VIEWS.includes(view as View) ? (view as View) : 'market',
    symbol: symbol ? decodeURIComponent(symbol).toUpperCase() : null,
  };
}

/** Views live in the URL (#/market/AAPL), so reload and the back button work. */
export function useHashRoute() {
  const [route, setRoute] = useState(read);
  const [lastSymbol, setLastSymbol] = useState(route.symbol ?? 'AAPL');

  useEffect(() => {
    const onChange = () => setRoute(read());
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);

  useEffect(() => {
    if (route.symbol) setLastSymbol(route.symbol);
  }, [route.symbol]);

  const go = useCallback((view: View, symbol?: string) => {
    window.location.hash = symbol ? `/${view}/${encodeURIComponent(symbol)}` : `/${view}`;
  }, []);

  return { view: route.view, symbol: route.symbol ?? lastSymbol, go };
}

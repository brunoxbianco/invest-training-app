import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { InstrumentSummary } from '@invest/shared';
import { apiClient } from '../api/client';

/** Instrument search; the "/" key focuses it. */
export function SymbolSearch({ onSelect }: { onSelect: (symbol: string) => void }) {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<InstrumentSummary[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement).closest('input, textarea, select');
      if (e.key === '/' && !typing) {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    setResults([]);
    const trimmed = query.trim();
    if (!trimmed) return;
    let current = true;
    const handle = setTimeout(() => {
      void apiClient.searchSymbols(trimmed).then(
        (found) => current && setResults(found),
        () => undefined,
      );
    }, 300);
    return () => {
      current = false;
      clearTimeout(handle);
    };
  }, [query]);

  function pick(symbol: string) {
    setQuery('');
    inputRef.current?.blur();
    onSelect(symbol);
  }

  return (
    <div className="relative min-w-0 flex-1 text-sm">
      <input
        ref={inputRef}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setQuery('');
          if (e.key === 'Enter' && results[0]) pick(results[0].symbol);
        }}
        placeholder={t('market.searchShort')}
        aria-label={t('market.searchShort')}
        className="field"
      />
      {results.length > 0 && (
        <div className="absolute left-0 right-0 top-full z-40 mt-1 max-h-72 min-w-64 overflow-y-auto rounded-lg border border-line bg-surface shadow-2xl">
          {results.map((item) => (
            <button
              key={item.symbol}
              type="button"
              onClick={() => pick(item.symbol)}
              className="flex w-full justify-between gap-3 px-3 py-2 text-left hover:bg-soft"
            >
              <span className="truncate">
                <b>{item.symbol}</b> <span className="text-dim">{item.name}</span>
              </span>
              <span className="text-xs text-dim">{item.assetType}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

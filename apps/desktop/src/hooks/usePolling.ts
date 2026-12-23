import { useEffect, useRef } from 'react';

/** Runs `task` now and then every `ms`; the latest closure is always used. */
export function usePolling(task: () => void, ms: number, key: string) {
  const saved = useRef(task);
  saved.current = task;

  useEffect(() => {
    saved.current();
    const timer = setInterval(() => saved.current(), ms);
    return () => clearInterval(timer);
  }, [ms, key]);
}

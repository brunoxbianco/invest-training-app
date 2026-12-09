# Invest Training App

Aplikacja do nauki inwestowania oparta o realistyczny symulator **paper tradingu** na rynku amerykańskim (akcje i ETF-y US), działająca lokalnie jako natywna aplikacja desktopowa (Windows / Tauri v2) z architekturą przygotowaną pod przyszłą aplikację mobilną i konta w chmurze.

## Architektura monorepo

- `packages/shared` — współdzielone typy domenowe, kody błędów (i18n-ready), kalendarz giełdy US (NYSE/NASDAQ, święta, DST) oraz matematyka portfela i FX.
- `apps/api` — lokalny backend Fastify (TypeScript) + Drizzle ORM + SQLite (gotowy pod migrację do PostgreSQL i Auth), silnik realizacji zleceń z ochroną przed nieaktualnymi cenami (Anti-Stale-Price Guard) oraz warstwa danych rynkowych (Finnhub + Yahoo Finance).
- `apps/desktop` — natywna aplikacja desktopowa Tauri v2 + React + TypeScript + Tailwind CSS + TradingView Lightweight Charts + wielojęzyczność (`PL` / `EN`).

## Wymagania

- Node.js `>= 20`
- pnpm `>= 10`
- Rust / Cargo (dla aplikacji desktopowej Tauri v2)

## Uruchomienie (wkrótce po zakończeniu Fazy 0)

```bash
pnpm install
pnpm dev
```

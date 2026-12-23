# Invest Training App

An app for learning how to invest, based on a realistic **paper trading** simulator for U.S. stocks and ETFs. It runs locally in the browser; a native window (Tauri v2) is optional. The interface has two looks, **Guide** for beginners and **Pro**, switched in the header.

## Monorepo Architecture

- `packages/shared` - shared domain types, error codes (i18n-ready), the U.S. stock market calendar (NYSE/NASDAQ, holidays, DST), and portfolio and FX math.
- `apps/api` - local Fastify backend (TypeScript) + Drizzle ORM + SQLite (ready for migration to PostgreSQL and Auth), an order execution engine with protection against outdated prices (Anti-Stale-Price Guard), and a market data layer (Finnhub + Yahoo Finance).
- `apps/desktop` - the web UI (also usable as a Tauri v2 window): React, TypeScript, Tailwind CSS, TradingView Lightweight Charts, and multilingual support (`PL` / `EN`).

## Requirements

- Node.js `>= 20`
- pnpm `>= 10`
- Rust / Cargo (only for the optional native window)

## Launch (browser)

```bash
pnpm install
cp .env.example .env   # then set FINNHUB_API_KEY (optional)
pnpm dev               # API on http://127.0.0.1:3001, UI on http://127.0.0.1:1420
```

Orders do not need the app to be running: after a break (app closed, computer asleep, network down) the API replays the missed sessions on historical bars and fills waiting orders at the prices of that time. See `docs/OFFLINE-ORDERS.md`.

Other commands: `pnpm test`, `pnpm typecheck`, `pnpm build`, `pnpm lint`, `pnpm format`, `pnpm clean`.

The database schema lives in `apps/api/src/db/schema.ts`. After changing it, run `pnpm --filter @invest/api db:generate` and commit the new file in `apps/api/drizzle/`; the API applies it on start.

The native window (optional) runs with `pnpm --filter @invest/desktop tauri:dev`.

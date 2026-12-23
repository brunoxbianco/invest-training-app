# Invest Training App

An app for learning how to invest, based on a realistic **paper trading** simulator for the U.S. market (U.S. stocks and ETFs), running locally as a native desktop application (Windows / Tauri v2) with an architecture designed to support a future mobile app and cloud-based accounts.

## Monorepo Architecture

- `packages/shared` - shared domain types, error codes (i18n-ready), the U.S. stock market calendar (NYSE/NASDAQ, holidays, DST), and portfolio and FX math.
- `apps/api` - local Fastify backend (TypeScript) + Drizzle ORM + SQLite (ready for migration to PostgreSQL and Auth), an order execution engine with protection against outdated prices (Anti-Stale-Price Guard), and a market data layer (Finnhub + Yahoo Finance).
- `apps/desktop` - a native desktop app built with Tauri v2, React, TypeScript, Tailwind CSS, TradingView Lightweight Charts, and multilingual support (`PL` / `EN`).

## Requirements

- Node.js `>= 20`
- pnpm `>= 10`
- Rust / Cargo (for the Tauri v2 desktop application)

## Launch (browser)

```bash
pnpm install
cp .env.example .env   # then set FINNHUB_API_KEY (optional)
pnpm dev               # API on http://127.0.0.1:3001, UI on http://127.0.0.1:1420
```

Other commands: `pnpm test`, `pnpm typecheck`, `pnpm build`, `pnpm clean`.

The native window (optional) runs with `pnpm --filter @invest/desktop tauri:dev`.

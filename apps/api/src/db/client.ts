import fs from 'node:fs';
import path from 'node:path';
import { createClient, type Client } from '@libsql/client';
import { drizzle, type LibSQLDatabase } from 'drizzle-orm/libsql';
import { eq } from 'drizzle-orm';
import * as schema from './schema.js';

export const LOCAL_DEFAULT_USER_ID = 'local-default-user';

export type AppDb = LibSQLDatabase<typeof schema>;

export interface DatabaseContext {
  client: Client;
  db: AppDb;
  close: () => void;
}

const BOOTSTRAP_STATEMENTS = [
  `PRAGMA foreign_keys = ON;`,
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL,
    experience_level TEXT NOT NULL DEFAULT 'beginner',
    created_at TEXT NOT NULL
  );`,
  `CREATE TABLE IF NOT EXISTS user_settings (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    language TEXT NOT NULL DEFAULT 'pl',
    enforce_market_hours INTEGER NOT NULL DEFAULT 1,
    allow_extended_hours INTEGER NOT NULL DEFAULT 0,
    enable_commissions INTEGER NOT NULL DEFAULT 0,
    commission_flat_base REAL NOT NULL DEFAULT 0,
    commission_percent REAL NOT NULL DEFAULT 0,
    enable_spread_simulation INTEGER NOT NULL DEFAULT 0,
    fx_spread_percent REAL NOT NULL DEFAULT 0,
    allow_fractional_shares INTEGER NOT NULL DEFAULT 1,
    ui_mode TEXT NOT NULL DEFAULT 'beginner'
  );`,
  `CREATE TABLE IF NOT EXISTS portfolios (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    base_currency TEXT NOT NULL DEFAULT 'PLN',
    initial_cash REAL NOT NULL,
    cash_balance REAL NOT NULL,
    created_at TEXT NOT NULL
  );`,
  `CREATE TABLE IF NOT EXISTS orders (
    id TEXT PRIMARY KEY,
    portfolio_id TEXT NOT NULL REFERENCES portfolios(id) ON DELETE CASCADE,
    symbol TEXT NOT NULL,
    instrument_currency TEXT NOT NULL DEFAULT 'USD',
    side TEXT NOT NULL,
    type TEXT NOT NULL,
    quantity REAL NOT NULL,
    limit_price REAL,
    stop_price REAL,
    time_in_force TEXT NOT NULL DEFAULT 'DAY',
    status TEXT NOT NULL,
    rejection_code TEXT,
    created_at TEXT NOT NULL,
    filled_at TEXT,
    stop_triggered_at TEXT
  );`,
  `CREATE TABLE IF NOT EXISTS positions (
    id TEXT PRIMARY KEY,
    portfolio_id TEXT NOT NULL REFERENCES portfolios(id) ON DELETE CASCADE,
    symbol TEXT NOT NULL,
    instrument_currency TEXT NOT NULL DEFAULT 'USD',
    quantity REAL NOT NULL,
    avg_entry_price REAL NOT NULL,
    avg_entry_fx_rate REAL NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL
  );`,
  `CREATE UNIQUE INDEX IF NOT EXISTS positions_portfolio_symbol_idx
    ON positions(portfolio_id, symbol);`,
  `CREATE TABLE IF NOT EXISTS trades (
    id TEXT PRIMARY KEY,
    portfolio_id TEXT NOT NULL REFERENCES portfolios(id) ON DELETE CASCADE,
    order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    symbol TEXT NOT NULL,
    instrument_currency TEXT NOT NULL DEFAULT 'USD',
    side TEXT NOT NULL,
    quantity REAL NOT NULL,
    execution_price REAL NOT NULL,
    fx_rate_to_base REAL NOT NULL,
    fx_fee_base REAL NOT NULL DEFAULT 0,
    commission_base REAL NOT NULL DEFAULT 0,
    realized_pnl_base REAL,
    data_source TEXT NOT NULL,
    quote_timestamp INTEGER NOT NULL,
    notes TEXT,
    executed_at TEXT NOT NULL
  );`,
  `CREATE TABLE IF NOT EXISTS watchlist_items (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    symbol TEXT NOT NULL,
    created_at TEXT NOT NULL
  );`,
  `CREATE UNIQUE INDEX IF NOT EXISTS watchlist_user_symbol_idx
    ON watchlist_items(user_id, symbol);`,
  `CREATE TABLE IF NOT EXISTS portfolio_snapshots (
    id TEXT PRIMARY KEY,
    portfolio_id TEXT NOT NULL REFERENCES portfolios(id) ON DELETE CASCADE,
    total_equity REAL NOT NULL,
    cash_balance REAL NOT NULL,
    positions_value REAL NOT NULL,
    recorded_at TEXT NOT NULL
  );`,
];

export async function initDatabase(databasePath: string): Promise<DatabaseContext> {
  let url: string;
  if (databasePath === ':memory:') {
    url = ':memory:';
  } else {
    const dir = path.dirname(databasePath);
    fs.mkdirSync(dir, { recursive: true });
    url = `file:${databasePath.replace(/\\/g, '/')}`;
  }

  const client = createClient({ url });
  for (const sql of BOOTSTRAP_STATEMENTS) {
    await client.execute(sql);
  }

  await addColumnIfMissing(client, 'orders', 'stop_triggered_at', 'TEXT');

  const db = drizzle(client, { schema });
  await ensureDefaultLocalUser(db);

  return {
    client,
    db,
    close: () => client.close(),
  };
}

/** Upgrades databases created before a column was added to the bootstrap statements. */
async function addColumnIfMissing(
  client: Client,
  table: string,
  column: string,
  definition: string,
): Promise<void> {
  const info = await client.execute(`PRAGMA table_info(${table});`);
  if (!info.rows.some((row) => row.name === column)) {
    await client.execute(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition};`);
  }
}

async function ensureDefaultLocalUser(db: AppDb): Promise<void> {
  const existing = await db
    .select()
    .from(schema.users)
    .where(eq(schema.users.id, LOCAL_DEFAULT_USER_ID))
    .limit(1);

  if (existing.length === 0) {
    const now = new Date().toISOString();
    await db.insert(schema.users).values({
      id: LOCAL_DEFAULT_USER_ID,
      email: 'local@invest-training.app',
      displayName: 'Local Investor',
      experienceLevel: 'beginner',
      createdAt: now,
    });

    await db.insert(schema.userSettings).values({
      userId: LOCAL_DEFAULT_USER_ID,
      language: 'pl',
      enforceMarketHours: true,
      allowExtendedHours: false,
      enableCommissions: false,
      commissionFlatBase: 0,
      commissionPercent: 0,
      enableSpreadSimulation: false,
      fxSpreadPercent: 0,
      allowFractionalShares: true,
      uiMode: 'beginner',
    });

    await db.insert(schema.portfolios).values({
      id: 'default-portfolio',
      userId: LOCAL_DEFAULT_USER_ID,
      name: 'Main Portfolio (US)',
      baseCurrency: 'USD',
      initialCash: 10_000,
      cashBalance: 10_000,
      createdAt: now,
    });
  }
}

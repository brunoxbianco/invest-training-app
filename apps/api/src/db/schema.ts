import { integer, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

export const users = sqliteTable('users', {
  id: text('id').primaryKey(),
  email: text('email').notNull().unique(),
  displayName: text('display_name').notNull(),
  experienceLevel: text('experience_level').notNull().default('beginner'),
  createdAt: text('created_at').notNull(),
});

export const userSettings = sqliteTable('user_settings', {
  userId: text('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  language: text('language').notNull().default('pl'),
  enforceMarketHours: integer('enforce_market_hours', { mode: 'boolean' }).notNull().default(true),
  allowExtendedHours: integer('allow_extended_hours', { mode: 'boolean' }).notNull().default(false),
  enableCommissions: integer('enable_commissions', { mode: 'boolean' }).notNull().default(false),
  commissionFlatBase: real('commission_flat_base').notNull().default(0),
  commissionPercent: real('commission_percent').notNull().default(0),
  enableSpreadSimulation: integer('enable_spread_simulation', { mode: 'boolean' })
    .notNull()
    .default(false),
  fxSpreadPercent: real('fx_spread_percent').notNull().default(0),
  allowFractionalShares: integer('allow_fractional_shares', { mode: 'boolean' })
    .notNull()
    .default(true),
  uiMode: text('ui_mode').notNull().default('beginner'),
});

export const portfolios = sqliteTable('portfolios', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  baseCurrency: text('base_currency').notNull().default('PLN'),
  initialCash: real('initial_cash').notNull(),
  cashBalance: real('cash_balance').notNull(),
  createdAt: text('created_at').notNull(),
});

export const orders = sqliteTable('orders', {
  id: text('id').primaryKey(),
  portfolioId: text('portfolio_id')
    .notNull()
    .references(() => portfolios.id, { onDelete: 'cascade' }),
  symbol: text('symbol').notNull(),
  instrumentCurrency: text('instrument_currency').notNull().default('USD'),
  side: text('side').notNull(),
  type: text('type').notNull(),
  quantity: real('quantity').notNull(),
  limitPrice: real('limit_price'),
  stopPrice: real('stop_price'),
  timeInForce: text('time_in_force').notNull().default('DAY'),
  status: text('status').notNull(),
  rejectionCode: text('rejection_code'),
  createdAt: text('created_at').notNull(),
  filledAt: text('filled_at'),
  stopTriggeredAt: text('stop_triggered_at'),
  /** UTC ms up to which the order is known to have been checked against the market */
  checkedUntil: integer('checked_until'),
  replayIssue: text('replay_issue'),
});

export const positions = sqliteTable(
  'positions',
  {
    id: text('id').primaryKey(),
    portfolioId: text('portfolio_id')
      .notNull()
      .references(() => portfolios.id, { onDelete: 'cascade' }),
    symbol: text('symbol').notNull(),
    instrumentCurrency: text('instrument_currency').notNull().default('USD'),
    quantity: real('quantity').notNull(),
    avgEntryPrice: real('avg_entry_price').notNull(),
    avgEntryFxRate: real('avg_entry_fx_rate').notNull().default(1),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [uniqueIndex('positions_portfolio_symbol_idx').on(table.portfolioId, table.symbol)],
);

export const trades = sqliteTable('trades', {
  id: text('id').primaryKey(),
  portfolioId: text('portfolio_id')
    .notNull()
    .references(() => portfolios.id, { onDelete: 'cascade' }),
  orderId: text('order_id')
    .notNull()
    .references(() => orders.id, { onDelete: 'cascade' }),
  symbol: text('symbol').notNull(),
  instrumentCurrency: text('instrument_currency').notNull().default('USD'),
  side: text('side').notNull(),
  quantity: real('quantity').notNull(),
  executionPrice: real('execution_price').notNull(),
  fxRateToBase: real('fx_rate_to_base').notNull(),
  fxFeeBase: real('fx_fee_base').notNull().default(0),
  commissionBase: real('commission_base').notNull().default(0),
  realizedPnlBase: real('realized_pnl_base'),
  dataSource: text('data_source').notNull(),
  quoteTimestamp: integer('quote_timestamp').notNull(),
  notes: text('notes'),
  executedAt: text('executed_at').notNull(),
});

export const watchlistItems = sqliteTable(
  'watchlist_items',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    symbol: text('symbol').notNull(),
    createdAt: text('created_at').notNull(),
  },
  (table) => [uniqueIndex('watchlist_user_symbol_idx').on(table.userId, table.symbol)],
);

export const portfolioSnapshots = sqliteTable('portfolio_snapshots', {
  id: text('id').primaryKey(),
  portfolioId: text('portfolio_id')
    .notNull()
    .references(() => portfolios.id, { onDelete: 'cascade' }),
  totalEquity: real('total_equity').notNull(),
  cashBalance: real('cash_balance').notNull(),
  positionsValue: real('positions_value').notNull(),
  recordedAt: text('recorded_at').notNull(),
});

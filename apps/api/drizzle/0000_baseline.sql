-- IF NOT EXISTS: databases created before migrations already have these tables.
CREATE TABLE IF NOT EXISTS `orders` (
	`id` text PRIMARY KEY NOT NULL,
	`portfolio_id` text NOT NULL,
	`symbol` text NOT NULL,
	`instrument_currency` text DEFAULT 'USD' NOT NULL,
	`side` text NOT NULL,
	`type` text NOT NULL,
	`quantity` real NOT NULL,
	`limit_price` real,
	`stop_price` real,
	`time_in_force` text DEFAULT 'DAY' NOT NULL,
	`status` text NOT NULL,
	`rejection_code` text,
	`created_at` text NOT NULL,
	`filled_at` text,
	`stop_triggered_at` text,
	FOREIGN KEY (`portfolio_id`) REFERENCES `portfolios`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `portfolio_snapshots` (
	`id` text PRIMARY KEY NOT NULL,
	`portfolio_id` text NOT NULL,
	`total_equity` real NOT NULL,
	`cash_balance` real NOT NULL,
	`positions_value` real NOT NULL,
	`recorded_at` text NOT NULL,
	FOREIGN KEY (`portfolio_id`) REFERENCES `portfolios`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `portfolios` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`base_currency` text DEFAULT 'PLN' NOT NULL,
	`initial_cash` real NOT NULL,
	`cash_balance` real NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `positions` (
	`id` text PRIMARY KEY NOT NULL,
	`portfolio_id` text NOT NULL,
	`symbol` text NOT NULL,
	`instrument_currency` text DEFAULT 'USD' NOT NULL,
	`quantity` real NOT NULL,
	`avg_entry_price` real NOT NULL,
	`avg_entry_fx_rate` real DEFAULT 1 NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`portfolio_id`) REFERENCES `portfolios`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `positions_portfolio_symbol_idx` ON `positions` (`portfolio_id`,`symbol`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `trades` (
	`id` text PRIMARY KEY NOT NULL,
	`portfolio_id` text NOT NULL,
	`order_id` text NOT NULL,
	`symbol` text NOT NULL,
	`instrument_currency` text DEFAULT 'USD' NOT NULL,
	`side` text NOT NULL,
	`quantity` real NOT NULL,
	`execution_price` real NOT NULL,
	`fx_rate_to_base` real NOT NULL,
	`fx_fee_base` real DEFAULT 0 NOT NULL,
	`commission_base` real DEFAULT 0 NOT NULL,
	`realized_pnl_base` real,
	`data_source` text NOT NULL,
	`quote_timestamp` integer NOT NULL,
	`notes` text,
	`executed_at` text NOT NULL,
	FOREIGN KEY (`portfolio_id`) REFERENCES `portfolios`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `user_settings` (
	`user_id` text PRIMARY KEY NOT NULL,
	`language` text DEFAULT 'pl' NOT NULL,
	`enforce_market_hours` integer DEFAULT true NOT NULL,
	`allow_extended_hours` integer DEFAULT false NOT NULL,
	`enable_commissions` integer DEFAULT false NOT NULL,
	`commission_flat_base` real DEFAULT 0 NOT NULL,
	`commission_percent` real DEFAULT 0 NOT NULL,
	`enable_spread_simulation` integer DEFAULT false NOT NULL,
	`fx_spread_percent` real DEFAULT 0 NOT NULL,
	`allow_fractional_shares` integer DEFAULT true NOT NULL,
	`ui_mode` text DEFAULT 'beginner' NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `users` (
	`id` text PRIMARY KEY NOT NULL,
	`email` text NOT NULL,
	`display_name` text NOT NULL,
	`experience_level` text DEFAULT 'beginner' NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `users_email_unique` ON `users` (`email`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `watchlist_items` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`symbol` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `watchlist_user_symbol_idx` ON `watchlist_items` (`user_id`,`symbol`);
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient, type Client } from '@libsql/client';
import { drizzle, type LibSQLDatabase } from 'drizzle-orm/libsql';
import { eq } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/libsql/migrator';
import * as schema from './schema.js';

export const LOCAL_DEFAULT_USER_ID = 'local-default-user';

export type AppDb = LibSQLDatabase<typeof schema>;

export interface DatabaseContext {
  client: Client;
  db: AppDb;
  close: () => void;
}

/** Generated with `pnpm --filter @invest/api db:generate`; works from both src/ and dist/. */
const MIGRATIONS_FOLDER = fileURLToPath(new URL('../../drizzle', import.meta.url));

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
  await client.execute('PRAGMA foreign_keys = ON;');
  const db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
  // Databases older than migrations may lack this column; new ones get it from the baseline
  await addColumnIfMissing(client, 'orders', 'stop_triggered_at', 'TEXT');

  await ensureDefaultLocalUser(db);

  return {
    client,
    db,
    close: () => client.close(),
  };
}

/** Upgrades databases created before a column was added, back when there were no migrations. */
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

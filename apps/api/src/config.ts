import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../../..');

// Load .env from repo root if present, then allow apps/api/.env to override
dotenv.config({ path: path.join(repoRoot, '.env') });
dotenv.config({ path: path.resolve(__dirname, '../.env'), override: true });

export interface AppConfig {
  port: number;
  host: string;
  databasePath: string;
  finnhubApiKey: string;
  maxQuoteAgeMs: number;
}

export function loadConfig(): AppConfig {
  const rawDbPath = process.env.DATABASE_PATH ?? './data/invest-training.db';
  const databasePath =
    rawDbPath === ':memory:'
      ? ':memory:'
      : path.isAbsolute(rawDbPath)
        ? rawDbPath
        : path.resolve(__dirname, '..', rawDbPath);

  return {
    port: Number(process.env.API_PORT ?? 3001),
    host: process.env.API_HOST ?? '127.0.0.1',
    databasePath,
    finnhubApiKey: process.env.FINNHUB_API_KEY ?? '',
    maxQuoteAgeMs: Number(process.env.MAX_QUOTE_AGE_MS ?? 60_000),
  };
}

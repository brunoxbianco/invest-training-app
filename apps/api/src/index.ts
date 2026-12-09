import { loadConfig } from './config.js';
import { buildApp } from './app.js';

async function main() {
  const config = loadConfig();
  const { app } = await buildApp({
    databasePath: config.databasePath,
    finnhubApiKey: config.finnhubApiKey,
    maxQuoteAgeMs: config.maxQuoteAgeMs,
    startOrderEngineLoop: true,
    logger: true,
  });

  try {
    await app.listen({ port: config.port, host: config.host });
    app.log.info(
      `Invest Training API listening at http://${config.host}:${config.port} (DB: ${config.databasePath})`,
    );
  } catch (err) {
    app.log.error(err);
    process.exit(1);
  }
}

void main();

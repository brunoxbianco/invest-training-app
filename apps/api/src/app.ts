import crypto from 'node:crypto';
import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import { and, eq } from 'drizzle-orm';
import {
  APP_ERROR_CODES,
  CreatePortfolioSchema,
  UpdateSettingsSchema,
  getUsMarketStatus,
} from '@invest/shared';
import { initDatabase, LOCAL_DEFAULT_USER_ID, type DatabaseContext } from './db/client.js';
import { portfolios, userSettings } from './db/schema.js';

export interface BuildAppOptions {
  databasePath: string;
  logger?: boolean;
}

export interface BuiltApp {
  app: FastifyInstance;
  dbContext: DatabaseContext;
}

export async function buildApp(options: BuildAppOptions): Promise<BuiltApp> {
  const dbContext = await initDatabase(options.databasePath);
  const { db } = dbContext;

  const app = Fastify({
    logger: options.logger ?? false,
  });

  await app.register(cors, {
    origin: true,
  });

  app.addHook('onClose', async () => {
    dbContext.close();
  });

  // --- Health & Market Status ---

  app.get('/health', async () => {
    return {
      status: 'ok',
      timestamp: new Date().toISOString(),
      market: getUsMarketStatus(),
    };
  });

  app.get('/api/market/status', async () => {
    return getUsMarketStatus();
  });

  // --- Settings (scoped to current user; local default user in v1.0) ---

  app.get('/api/settings', async () => {
    const [settings] = await db
      .select()
      .from(userSettings)
      .where(eq(userSettings.userId, LOCAL_DEFAULT_USER_ID))
      .limit(1);

    return settings;
  });

  app.patch('/api/settings', async (request, reply) => {
    const parsed = UpdateSettingsSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        code: APP_ERROR_CODES.VALIDATION,
        details: parsed.error.flatten(),
      });
    }

    await db
      .update(userSettings)
      .set(parsed.data)
      .where(eq(userSettings.userId, LOCAL_DEFAULT_USER_ID));

    const [updated] = await db
      .select()
      .from(userSettings)
      .where(eq(userSettings.userId, LOCAL_DEFAULT_USER_ID))
      .limit(1);

    return updated;
  });

  // --- Portfolios (multi-currency, user-scoped) ---

  app.get('/api/portfolios', async () => {
    return db
      .select()
      .from(portfolios)
      .where(eq(portfolios.userId, LOCAL_DEFAULT_USER_ID));
  });

  app.post('/api/portfolios', async (request, reply) => {
    const parsed = CreatePortfolioSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        code: APP_ERROR_CODES.VALIDATION,
        details: parsed.error.flatten(),
      });
    }

    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const record = {
      id,
      userId: LOCAL_DEFAULT_USER_ID,
      name: parsed.data.name,
      baseCurrency: parsed.data.baseCurrency,
      initialCash: parsed.data.initialCash,
      cashBalance: parsed.data.initialCash,
      createdAt: now,
    };

    await db.insert(portfolios).values(record);
    return reply.status(201).send(record);
  });

  app.delete<{ Params: { id: string } }>('/api/portfolios/:id', async (request, reply) => {
    const { id } = request.params;
    const existing = await db
      .select()
      .from(portfolios)
      .where(and(eq(portfolios.id, id), eq(portfolios.userId, LOCAL_DEFAULT_USER_ID)))
      .limit(1);

    if (existing.length === 0) {
      return reply.status(404).send({ code: APP_ERROR_CODES.PORTFOLIO_NOT_FOUND });
    }

    await db
      .delete(portfolios)
      .where(and(eq(portfolios.id, id), eq(portfolios.userId, LOCAL_DEFAULT_USER_ID)));

    return reply.status(204).send();
  });

  return { app, dbContext };
}

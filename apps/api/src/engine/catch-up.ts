import { and, eq, inArray, isNull } from 'drizzle-orm';
import {
  getDayOrderExpiryMs,
  getUsSessionsBetween,
  type CatchUpItem,
  type CatchUpStatus,
  type CurrencyCode,
  type OrderSide,
  type OrderType,
  type ReplayIssue,
} from '@invest/shared';
import type { AppDb } from '../db/client.js';
import { orders, portfolios, userSettings } from '../db/schema.js';
import type {
  BarInterval,
  HistoricalBars,
  MarketDataProvider,
} from '../providers/market-data.interface.js';
import { fillOrder } from './fill.js';
import { evaluateBar, type BarResult } from './replay-rules.js';

type OrderRow = typeof orders.$inferSelect;
type SettingsRow = typeof userSettings.$inferSelect;

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

/** Trading time without a check after which the history has to be looked at. */
export const GAP_GRACE_MS = 5 * MINUTE;
/** The newest bars may not be published yet. */
const PUBLISH_DELAY_MS = 3 * MINUTE;
/** The oldest 1-hour bars Yahoo keeps. */
const MAX_HISTORY_MS = 728 * DAY;
const FX_MAX_AGE_MS = 60 * MINUTE;

export interface CatchUpOptions {
  db: AppDb;
  marketData: MarketDataProvider;
  now: () => number;
  /** The engine's queue: nothing else writes orders, cash or positions meanwhile */
  runExclusive: <T>(task: () => Promise<T>) => Promise<T>;
  getSettings: () => Promise<SettingsRow>;
  retryDelaysMs?: number[];
}

/** Finest bars Yahoo still keeps for a period starting this long ago. */
export function barIntervalFor(ageMs: number): [BarInterval, number] {
  if (ageMs <= 28 * DAY) return ['1m', MINUTE];
  if (ageMs <= 58 * DAY) return ['5m', 5 * MINUTE];
  return ['1h', 60 * MINUTE];
}

/** Every regular session that had time to publish data must be present in the bars. */
export function coversSessions(times: number[], fromMs: number, toMs: number): boolean {
  return getUsSessionsBetween(fromMs, toMs - PUBLISH_DELAY_MS)
    .filter((s) => s.closeAt - s.openAt >= 60 * MINUTE)
    .every((s) => times.some((t) => t >= s.openAt - 60 * MINUTE && t < s.closeAt));
}

const checkedUntil = (order: OrderRow) => order.checkedUntil ?? Date.parse(order.createdAt);

const expiryOf = (order: OrderRow) =>
  order.timeInForce === 'DAY' ? getDayOrderExpiryMs(Date.parse(order.createdAt)) : Infinity;

/**
 * Replays the time during which nobody watched the market (app closed, computer asleep,
 * network down) and fills waiting orders as they would have filled then.
 */
export class CatchUpService {
  private readonly running = new Map<string, Promise<void>>();
  private items: CatchUpItem[] = [];
  private reportId = 0;
  private stopped = false;
  private readonly retryDelaysMs: number[];

  constructor(private readonly options: CatchUpOptions) {
    this.retryDelaysMs = options.retryDelaysMs ?? [5_000, 30_000, 120_000];
  }

  /** Providers without history (test doubles) leave orders to the live matcher. */
  private get enabled() {
    return Boolean(this.options.marketData.getBars);
  }

  public isRunning(portfolioId?: string): boolean {
    return portfolioId ? this.running.has(portfolioId) : this.running.size > 0;
  }

  public status(): CatchUpStatus {
    return { running: this.isRunning(), reportId: this.reportId, items: this.items };
  }

  public async whenIdle(): Promise<void> {
    while (this.running.size > 0) await Promise.all(this.running.values());
  }

  public stop(): void {
    this.stopped = true;
  }

  private async activeOrders(portfolioId: string): Promise<OrderRow[]> {
    return this.options.db
      .select()
      .from(orders)
      .where(
        and(
          eq(orders.portfolioId, portfolioId),
          inArray(orders.status, ['PENDING', 'OPEN']),
          isNull(orders.replayIssue),
        ),
      );
  }

  private hasGap(order: OrderRow, settings: SettingsRow): boolean {
    const extended = !settings.enforceMarketHours || settings.allowExtendedHours;
    const until = Math.min(this.options.now(), expiryOf(order));
    let unchecked = 0;
    // Long periods are cut short: a few weeks are more than enough to exceed the grace time
    const from = checkedUntil(order);
    for (const s of getUsSessionsBetween(from, Math.min(until, from + 30 * DAY), extended)) {
      unchecked += s.closeAt - s.openAt;
    }
    return unchecked > GAP_GRACE_MS;
  }

  /**
   * Starts a replay when the portfolio has unchecked time. While it returns true, nothing
   * in the portfolio may be traded, placed or cancelled.
   */
  public async ensureChecked(portfolioId: string): Promise<boolean> {
    if (!this.enabled) return false;
    if (this.running.has(portfolioId)) return true;
    const settings = await this.options.getSettings();
    const active = await this.activeOrders(portfolioId);
    if (!active.some((order) => this.hasGap(order, settings))) return false;
    if (!this.running.has(portfolioId)) {
      const run = this.run(portfolioId)
        .catch((err) => console.error('Catch-up failed', err))
        .finally(() => this.running.delete(portfolioId));
      this.running.set(portfolioId, run);
    }
    return true;
  }

  private async run(portfolioId: string): Promise<void> {
    for (let attempt = 0; !this.stopped; attempt++) {
      try {
        await this.replay(portfolioId);
        return;
      } catch (err) {
        console.error(`Catch-up attempt ${attempt + 1} failed`, err);
        const delay = this.retryDelaysMs[attempt];
        if (delay === undefined) break;
        await new Promise((resolve) => setTimeout(resolve, delay).unref());
      }
    }
    if (this.stopped) return;
    // Nothing stays locked: the user decides what happens to orders that could not be checked
    await this.options.runExclusive(async () => {
      const settings = await this.options.getSettings();
      for (const order of await this.activeOrders(portfolioId)) {
        if (this.hasGap(order, settings)) await this.askUser(order, 'DATA_UNAVAILABLE');
      }
    });
  }

  private async askUser(order: OrderRow, issue: ReplayIssue): Promise<void> {
    await this.options.db.update(orders).set({ replayIssue: issue }).where(eq(orders.id, order.id));
    this.report(order, 'NEEDS_REVIEW', null, null);
  }

  private report(
    order: OrderRow,
    outcome: CatchUpItem['outcome'],
    price: number | null,
    atMs: number | null,
  ): void {
    this.reportId += 1;
    this.items = [
      ...this.items.filter((i) => i.orderId !== order.id),
      {
        orderId: order.id,
        portfolioId: order.portfolioId,
        symbol: order.symbol,
        side: order.side as OrderSide,
        quantity: order.quantity,
        outcome,
        price,
        at: atMs === null ? null : new Date(atMs).toISOString(),
      },
    ].slice(-50);
  }

  private async replay(portfolioId: string): Promise<void> {
    const { db, marketData, now } = this.options;
    const [portfolio] = await db.select().from(portfolios).where(eq(portfolios.id, portfolioId));
    const settings = await this.options.getSettings();
    let waiting = await this.activeOrders(portfolioId);
    if (!portfolio || waiting.length === 0) return;

    const to = now();
    for (const order of waiting.filter((o) => to - checkedUntil(o) > MAX_HISTORY_MS)) {
      await this.askUser(order, 'TOO_OLD');
    }
    waiting = waiting.filter((o) => to - checkedUntil(o) <= MAX_HISTORY_MS);
    if (waiting.length === 0) return;

    // All data is loaded before anything is written, and outside the engine's queue
    const from = Math.min(...waiting.map(checkedUntil));
    const [interval, intervalMs] = barIntervalFor(to - from);
    const load = (symbol: string, start: number): Promise<HistoricalBars> =>
      marketData.getBars!(symbol, interval, start, to);

    const history = new Map<string, HistoricalBars>();
    for (const symbol of new Set(waiting.map((o) => o.symbol))) {
      const orderStart = Math.min(...waiting.filter((o) => o.symbol === symbol).map(checkedUntil));
      // A day of margin: a period of a few seconds is not a valid request
      const data = await load(symbol, orderStart - DAY);
      // Orders that expired during the gap need data only until their expiry
      const needed = Math.max(
        ...waiting.filter((o) => o.symbol === symbol).map((o) => Math.min(to, expiryOf(o))),
      );
      if (
        !coversSessions(
          data.bars.map((b) => b.time * 1000),
          orderStart,
          needed,
        )
      ) {
        throw new Error(`Incomplete history for ${symbol}`);
      }
      history.set(symbol, data);
    }

    const base = portfolio.baseCurrency as CurrencyCode;
    const fxBars = new Map<string, HistoricalBars>();
    for (const currency of new Set(waiting.map((o) => o.instrumentCurrency))) {
      if (currency !== base) {
        fxBars.set(currency, await load(`${currency}${base}=X`, from - FX_MAX_AGE_MS));
      }
    }
    const fxAt = (currency: string, atMs: number) => {
      if (currency === base) return 1;
      const bar = fxBars
        .get(currency)
        ?.bars.filter((b) => b.time * 1000 <= atMs)
        .at(-1);
      if (!bar || atMs - bar.time * 1000 > FX_MAX_AGE_MS) {
        throw new Error(`No ${currency}/${base} rate at ${new Date(atMs).toISOString()}`);
      }
      return bar.open;
    };

    const extended = !settings.enforceMarketHours || settings.allowExtendedHours;
    const sessions = getUsSessionsBetween(from, to, extended);
    const inSession = (t: number) =>
      !settings.enforceMarketHours || sessions.some((s) => t >= s.openAt && t < s.closeAt);

    await this.options.runExclusive(() =>
      this.apply(portfolioId, waiting, { history, fxAt, inSession, intervalMs, to, settings }),
    );
  }

  private async apply(
    portfolioId: string,
    candidates: OrderRow[],
    data: {
      history: Map<string, HistoricalBars>;
      fxAt: (currency: string, atMs: number) => number;
      inSession: (atMs: number) => boolean;
      intervalMs: number;
      to: number;
      settings: SettingsRow;
    },
  ): Promise<void> {
    const { db } = this.options;
    const { history, fxAt, inSession, intervalMs, to, settings } = data;

    // Re-read: only orders that are still waiting take part
    const wanted = new Set(candidates.map((o) => o.id));
    const open = new Map(
      (await this.activeOrders(portfolioId)).filter((o) => wanted.has(o.id)).map((o) => [o.id, o]),
    );

    for (const order of [...open.values()]) {
      const split = history.get(order.symbol)?.splits.some((at) => at > checkedUntil(order));
      if (split) {
        await this.askUser(order, 'SPLIT');
        open.delete(order.id);
      }
    }

    const times = [...new Set([...history.values()].flatMap((h) => h.bars.map((b) => b.time)))]
      .sort((a, b) => a - b)
      .map((seconds) => seconds * 1000);
    const barsBySymbol = new Map(
      [...history].map(([symbol, h]) => [symbol, new Map(h.bars.map((b) => [b.time * 1000, b]))]),
    );

    for (const time of times) {
      // Only finished bars count; the current one belongs to the live matcher
      if (open.size === 0 || time + intervalMs > to || !inSession(time)) continue;

      const hits: { order: OrderRow; result: BarResult }[] = [];
      for (const order of open.values()) {
        const bar = barsBySymbol.get(order.symbol)?.get(time);
        if (!bar || time < checkedUntil(order) || time >= expiryOf(order)) continue;
        if (order.stopTriggeredAt && time <= Date.parse(order.stopTriggeredAt)) continue;

        const result = evaluateBar(
          {
            side: order.side as OrderSide,
            type: order.type as OrderType,
            limitPrice: order.limitPrice,
            stopPrice: order.stopPrice,
            armed: Boolean(order.stopTriggeredAt),
          },
          bar,
        );
        if (result.price !== null) hits.push({ order, result });
        else if (result.armed && !order.stopTriggeredAt) {
          const stopTriggeredAt = new Date(time).toISOString();
          await db.update(orders).set({ stopTriggeredAt }).where(eq(orders.id, order.id));
          order.stopTriggeredAt = stopTriggeredAt;
        }
      }

      // Opening prints come first; otherwise the order placed earlier goes first
      hits.sort(
        (a, b) =>
          Number(b.result.atOpen) - Number(a.result.atOpen) ||
          a.order.createdAt.localeCompare(b.order.createdAt),
      );
      for (const { order, result } of hits) {
        const [portfolio] = await db
          .select()
          .from(portfolios)
          .where(eq(portfolios.id, portfolioId));
        if (!portfolio) return;
        const price = result.price as number;
        const { rejection } = await fillOrder(db, order, portfolio, settings, {
          price,
          fxRate: fxAt(order.instrumentCurrency, time),
          atMs: time,
          source: 'yahoo_replay',
          quoteTimestamp: time,
        });
        this.report(order, rejection ? 'REJECTED' : 'FILLED', price, time);
        open.delete(order.id);
      }
    }

    for (const order of open.values()) {
      const expiry = expiryOf(order);
      if (expiry <= to) {
        await db
          .update(orders)
          .set({ status: 'EXPIRED', checkedUntil: expiry })
          .where(eq(orders.id, order.id));
        this.report(order, 'EXPIRED', null, expiry);
      } else {
        await db.update(orders).set({ checkedUntil: to }).where(eq(orders.id, order.id));
      }
    }
  }
}

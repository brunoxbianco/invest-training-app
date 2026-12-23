import { z } from 'zod';
import { SUPPORTED_CURRENCIES, type CurrencyCode, type QuoteSource } from './market.js';

export const ORDER_SIDES = ['BUY', 'SELL'] as const;
export type OrderSide = (typeof ORDER_SIDES)[number];

export const ORDER_TYPES = ['MARKET', 'LIMIT', 'STOP', 'STOP_LIMIT'] as const;
export type OrderType = (typeof ORDER_TYPES)[number];

export const TIME_IN_FORCE_OPTIONS = ['DAY', 'GTC'] as const;
export type TimeInForce = (typeof TIME_IN_FORCE_OPTIONS)[number];

export const ORDER_STATUSES = [
  'PENDING',
  'OPEN',
  'FILLED',
  'CANCELLED',
  'EXPIRED',
  'REJECTED',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const EXPERIENCE_LEVELS = ['beginner', 'intermediate'] as const;
export type ExperienceLevel = (typeof EXPERIENCE_LEVELS)[number];

export const UI_MODES = ['beginner', 'pro'] as const;
export type UiMode = (typeof UI_MODES)[number];

export interface UserSettings {
  userId: string;
  language: string;
  enforceMarketHours: boolean;
  allowExtendedHours: boolean;
  enableCommissions: boolean;
  commissionFlatBase: number;
  commissionPercent: number;
  enableSpreadSimulation: boolean;
  fxSpreadPercent: number;
  allowFractionalShares: boolean;
  uiMode: UiMode;
}

export interface Portfolio {
  id: string;
  userId: string;
  name: string;
  baseCurrency: CurrencyCode;
  initialCash: number;
  cashBalance: number;
  createdAt: string;
}

export interface Order {
  id: string;
  portfolioId: string;
  symbol: string;
  instrumentCurrency: CurrencyCode;
  side: OrderSide;
  type: OrderType;
  quantity: number;
  limitPrice: number | null;
  stopPrice: number | null;
  timeInForce: TimeInForce;
  status: OrderStatus;
  rejectionCode: string | null;
  createdAt: string;
  filledAt: string | null;
  /** Set once the stop price of a STOP_LIMIT order has been touched */
  stopTriggeredAt: string | null;
  /** Why the time the app was not running could not be checked for this order */
  replayIssue?: ReplayIssue | null;
  /** Set while that time is being checked or waits for the user's decision */
  replay?: 'catching_up' | 'needs_review' | null;
}

export type ReplayIssue = 'DATA_UNAVAILABLE' | 'TOO_OLD' | 'SPLIT';

export interface CatchUpItem {
  orderId: string;
  portfolioId: string;
  symbol: string;
  side: OrderSide;
  quantity: number;
  outcome: 'FILLED' | 'EXPIRED' | 'REJECTED' | 'NEEDS_REVIEW';
  price: number | null;
  /** When it happened on the market */
  at: string | null;
}

export interface CatchUpStatus {
  running: boolean;
  /** Changes whenever new results arrive */
  reportId: number;
  items: CatchUpItem[];
}

export interface Position {
  id: string;
  portfolioId: string;
  symbol: string;
  instrumentCurrency: CurrencyCode;
  quantity: number;
  avgEntryPrice: number;
  avgEntryFxRate: number;
  updatedAt: string;
}

export interface Trade {
  id: string;
  portfolioId: string;
  orderId: string;
  symbol: string;
  instrumentCurrency: CurrencyCode;
  side: OrderSide;
  quantity: number;
  executionPrice: number;
  fxRateToBase: number;
  fxFeeBase: number;
  commissionBase: number;
  realizedPnlBase: number | null;
  dataSource: QuoteSource;
  quoteTimestamp: number;
  notes: string | null;
  executedAt: string;
}

export interface PortfolioSnapshot {
  id: string;
  portfolioId: string;
  totalEquity: number;
  cashBalance: number;
  positionsValue: number;
  recordedAt: string;
}

// --- Zod request validation schemas ---

export const CreatePortfolioSchema = z.object({
  name: z.string().trim().min(1).max(60),
  baseCurrency: z.enum(SUPPORTED_CURRENCIES).default('PLN'),
  initialCash: z.number().positive().max(100_000_000),
});
export type CreatePortfolioInput = z.infer<typeof CreatePortfolioSchema>;

export const PlaceOrderSchema = z
  .object({
    portfolioId: z.string().min(1),
    symbol: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9.-]{1,12}$/),
    side: z.enum(ORDER_SIDES),
    type: z.enum(ORDER_TYPES),
    quantity: z.number().positive(),
    limitPrice: z.number().positive().nullable().optional(),
    stopPrice: z.number().positive().nullable().optional(),
    timeInForce: z.enum(TIME_IN_FORCE_OPTIONS).default('DAY'),
  })
  .superRefine((data, ctx) => {
    if ((data.type === 'LIMIT' || data.type === 'STOP_LIMIT') && data.limitPrice == null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['limitPrice'],
        message: 'ERR_INVALID_LIMIT_PRICE',
      });
    }
    if ((data.type === 'STOP' || data.type === 'STOP_LIMIT') && data.stopPrice == null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['stopPrice'],
        message: 'ERR_INVALID_STOP_PRICE',
      });
    }
  });
export type PlaceOrderInput = z.infer<typeof PlaceOrderSchema>;

export const UpdateSettingsSchema = z.object({
  language: z.string().min(2).max(10).optional(),
  enforceMarketHours: z.boolean().optional(),
  allowExtendedHours: z.boolean().optional(),
  enableCommissions: z.boolean().optional(),
  commissionFlatBase: z.number().min(0).max(1000).optional(),
  commissionPercent: z.number().min(0).max(10).optional(),
  enableSpreadSimulation: z.boolean().optional(),
  fxSpreadPercent: z.number().min(0).max(5).optional(),
  allowFractionalShares: z.boolean().optional(),
  uiMode: z.enum(UI_MODES).optional(),
});
export type UpdateSettingsInput = z.infer<typeof UpdateSettingsSchema>;

import { describe, expect, it } from 'vitest';
import { APP_ERROR_CODES } from '../types/errors.js';
import {
  etDateTimeToUtcMs,
  evaluateExecutionGuard,
  getUsMarketStatus,
  isUsTradingDay,
} from './us-calendar.js';

describe('US Market Calendar (NYSE / NASDAQ)', () => {
  it('handles winter EST (UTC-5) and summer EDT (UTC-4) accurately', () => {
    // Winter: Jan 15, 2026 09:30 ET === 14:30 UTC
    const winterOpen = etDateTimeToUtcMs(2026, 1, 15, 9, 30);
    expect(new Date(winterOpen).toISOString()).toBe('2026-01-15T14:30:00.000Z');

    // Summer: Jul 15, 2026 09:30 ET === 13:30 UTC
    const summerOpen = etDateTimeToUtcMs(2026, 7, 15, 9, 30);
    expect(new Date(summerOpen).toISOString()).toBe('2026-07-15T13:30:00.000Z');
  });

  it('identifies regular, pre-market, after-hours, and closed states on a normal trading day', () => {
    // Wednesday, Dec 9, 2026
    const preMarket = getUsMarketStatus(etDateTimeToUtcMs(2026, 12, 9, 8, 0));
    expect(preMarket.state).toBe('PRE_MARKET');
    expect(preMarket.isRegularOpen).toBe(false);
    expect(preMarket.isExtendedOpen).toBe(true);

    const open = getUsMarketStatus(etDateTimeToUtcMs(2026, 12, 9, 10, 15));
    expect(open.state).toBe('OPEN');
    expect(open.isRegularOpen).toBe(true);
    expect(open.isExtendedOpen).toBe(false);

    const afterHours = getUsMarketStatus(etDateTimeToUtcMs(2026, 12, 9, 17, 30));
    expect(afterHours.state).toBe('AFTER_HOURS');
    expect(afterHours.isRegularOpen).toBe(false);
    expect(afterHours.isExtendedOpen).toBe(true);

    const closedNight = getUsMarketStatus(etDateTimeToUtcMs(2026, 12, 9, 21, 0));
    expect(closedNight.state).toBe('CLOSED');
    expect(closedNight.isRegularOpen).toBe(false);
  });

  it('marks weekends and US federal market holidays as closed', () => {
    // Saturday & Sunday
    expect(isUsTradingDay(2026, 12, 12)).toBe(false);
    expect(isUsTradingDay(2026, 12, 13)).toBe(false);

    // Good Friday 2026 (April 3, 2026)
    expect(isUsTradingDay(2026, 4, 3)).toBe(false);
    const goodFridayStatus = getUsMarketStatus(etDateTimeToUtcMs(2026, 4, 3, 12, 0));
    expect(goodFridayStatus.state).toBe('CLOSED');
    expect(goodFridayStatus.specialDayName).toBe('Good Friday');

    // Independence Day 2026 falls on Saturday July 4 -> observed Friday July 3
    expect(isUsTradingDay(2026, 7, 3)).toBe(false);
    const july3 = getUsMarketStatus(etDateTimeToUtcMs(2026, 7, 3, 11, 0));
    expect(july3.specialDayName).toBe('Independence Day');

    // Thanksgiving 2026 (4th Thursday of Nov = Nov 26)
    expect(isUsTradingDay(2026, 11, 26)).toBe(false);
  });

  it('closes at 13:00 ET on Black Friday (early close)', () => {
    // Black Friday 2026 = Nov 27, 2026
    const beforeEarlyClose = getUsMarketStatus(etDateTimeToUtcMs(2026, 11, 27, 12, 45));
    expect(beforeEarlyClose.state).toBe('OPEN');
    expect(beforeEarlyClose.isEarlyClose).toBe(true);

    const afterEarlyClose = getUsMarketStatus(etDateTimeToUtcMs(2026, 11, 27, 13, 5));
    expect(afterEarlyClose.state).toBe('AFTER_HOURS');
    expect(afterEarlyClose.isRegularOpen).toBe(false);
  });
});

describe('Anti-Stale-Price Execution Guard', () => {
  it('blocks Sunday order execution when market is closed', () => {
    const sundayMs = etDateTimeToUtcMs(2026, 12, 13, 15, 0);
    const fridayCloseMs = etDateTimeToUtcMs(2026, 12, 11, 15, 59, 55);

    const result = evaluateExecutionGuard({
      nowMs: sundayMs,
      quote: { price: 150, quoteTimestamp: fridayCloseMs },
      enforceMarketHours: true,
      allowExtendedHours: false,
      maxQuoteAgeMs: 60_000,
    });

    expect(result).toEqual({ allowed: false, code: APP_ERROR_CODES.MARKET_CLOSED });
  });

  it('blocks Monday 09:30:05 ET execution if quote is still from Friday close ($150) before Monday open ($90) arrives', () => {
    const mondayOpenPlus5s = etDateTimeToUtcMs(2026, 12, 14, 9, 30, 5);
    const fridayCloseMs = etDateTimeToUtcMs(2026, 12, 11, 16, 0, 0);

    // Stale Friday $150 quote -> MUST BE REJECTED
    const blocked = evaluateExecutionGuard({
      nowMs: mondayOpenPlus5s,
      quote: { price: 150, quoteTimestamp: fridayCloseMs },
      enforceMarketHours: true,
      allowExtendedHours: false,
      maxQuoteAgeMs: 60_000,
    });
    expect(blocked).toEqual({
      allowed: false,
      code: APP_ERROR_CODES.QUOTE_BEFORE_SESSION_OPEN,
    });

    // Fresh Monday 09:30:02 ET $90 gap-down print -> ALLOWED
    const mondayFirstPrintMs = etDateTimeToUtcMs(2026, 12, 14, 9, 30, 2);
    const allowed = evaluateExecutionGuard({
      nowMs: mondayOpenPlus5s,
      quote: { price: 90, quoteTimestamp: mondayFirstPrintMs },
      enforceMarketHours: true,
      allowExtendedHours: false,
      maxQuoteAgeMs: 60_000,
    });
    expect(allowed).toEqual({ allowed: true, code: null });
  });

  it('rejects a mid-session quote older than maxQuoteAgeMs', () => {
    const nowMs = etDateTimeToUtcMs(2026, 12, 14, 11, 0, 0);
    const twoMinutesAgo = nowMs - 120_000;

    const result = evaluateExecutionGuard({
      nowMs,
      quote: { price: 92, quoteTimestamp: twoMinutesAgo },
      enforceMarketHours: true,
      allowExtendedHours: false,
      maxQuoteAgeMs: 60_000,
    });

    expect(result).toEqual({ allowed: false, code: APP_ERROR_CODES.STALE_QUOTE });
  });

  it('allows 24/7 learning mode execution when enforceMarketHours is false', () => {
    const sundayMs = etDateTimeToUtcMs(2026, 12, 13, 15, 0);
    const fridayCloseMs = etDateTimeToUtcMs(2026, 12, 11, 16, 0, 0);

    const result = evaluateExecutionGuard({
      nowMs: sundayMs,
      quote: { price: 150, quoteTimestamp: fridayCloseMs },
      enforceMarketHours: false,
      allowExtendedHours: false,
      maxQuoteAgeMs: 60_000,
    });

    expect(result).toEqual({ allowed: true, code: null });
  });
});

describe("New Year's Day on a weekend", () => {
  it('stays open on Friday Dec 31 when Jan 1 is a Saturday', () => {
    expect(isUsTradingDay(2027, 12, 31)).toBe(true);
  });

  it('closes on Monday Jan 2 when Jan 1 is a Sunday', () => {
    expect(isUsTradingDay(2034, 1, 2)).toBe(false);
  });
});


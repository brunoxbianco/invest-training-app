import { APP_ERROR_CODES, type AppErrorCode } from '../types/errors.js';
import type { MarketSessionState, MarketStatus, Quote } from '../types/market.js';

const NY_TIME_ZONE = 'America/New_York';

interface EtDateParts {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
  hour: number; // 0-23
  minute: number; // 0-59
  second: number; // 0-59
  dayOfWeek: number; // 0 (Sun) - 6 (Sat)
}

const etFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: NY_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  weekday: 'short',
  hour12: false,
});

const WEEKDAY_MAP: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

/**
 * Extracts wall-clock date/time components in America/New_York timezone for a UTC timestamp.
 */
export function getEtDateParts(utcMs: number): EtDateParts {
  const parts = etFormatter.formatToParts(new Date(utcMs));
  const lookup: Record<string, string> = {};
  for (const p of parts) {
    lookup[p.type] = p.value;
  }

  const rawHour = Number(lookup.hour ?? 0);
  return {
    year: Number(lookup.year),
    month: Number(lookup.month),
    day: Number(lookup.day),
    hour: rawHour === 24 ? 0 : rawHour,
    minute: Number(lookup.minute),
    second: Number(lookup.second),
    dayOfWeek: WEEKDAY_MAP[lookup.weekday ?? 'Sun'] ?? 0,
  };
}

/**
 * Converts a wall-clock date/time in America/New_York into exact UTC epoch milliseconds,
 * automatically accounting for EST (UTC-5) and EDT (UTC-4) transitions.
 */
export function etDateTimeToUtcMs(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second = 0,
): number {
  const targetUtcAsIfNoOffset = Date.UTC(year, month - 1, day, hour, minute, second);
  // First estimate using UTC-5 (standard EST)
  let guess = targetUtcAsIfNoOffset + 5 * 60 * 60 * 1000;

  // Two iterations converge to exact UTC ms even across DST boundaries
  for (let i = 0; i < 2; i++) {
    const et = getEtDateParts(guess);
    const etAsUtc = Date.UTC(et.year, et.month - 1, et.day, et.hour, et.minute, et.second);
    const diffMs = targetUtcAsIfNoOffset - etAsUtc;
    guess += diffMs;
  }

  return guess;
}

function formatYmd(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function addDaysYmd(
  year: number,
  month: number,
  day: number,
  deltaDays: number,
): { year: number; month: number; day: number } {
  const d = new Date(Date.UTC(year, month - 1, day + deltaDays));
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
  };
}

function getDayOfWeekYmd(year: number, month: number, day: number): number {
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

/**
 * Returns the Nth weekday (1-based) of a given month.
 * weekday: 0 = Sun, 1 = Mon, ..., 6 = Sat
 */
function getNthWeekdayOfMonth(year: number, month: number, weekday: number, n: number): number {
  const firstDow = getDayOfWeekYmd(year, month, 1);
  const offset = (weekday - firstDow + 7) % 7;
  return 1 + offset + (n - 1) * 7;
}

/**
 * Returns the last occurrence of a weekday in a given month.
 */
function getLastWeekdayOfMonth(year: number, month: number, weekday: number): number {
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const lastDow = getDayOfWeekYmd(year, month, lastDay);
  const offset = (lastDow - weekday + 7) % 7;
  return lastDay - offset;
}

/**
 * Computes observed NYSE holiday date when a fixed-date holiday falls on a weekend:
 * - Saturday -> observed Friday
 * - Sunday -> observed Monday
 */
function observedFixedHoliday(
  year: number,
  month: number,
  day: number,
): { year: number; month: number; day: number } {
  const dow = getDayOfWeekYmd(year, month, day);
  if (dow === 6) {
    return addDaysYmd(year, month, day, -1);
  }
  if (dow === 0) {
    return addDaysYmd(year, month, day, 1);
  }
  return { year, month, day };
}

/**
 * Anonymous Gregorian Easter algorithm (Meeus/Jones/Butcher) for Good Friday calculation.
 */
function getGoodFriday(year: number): { year: number; month: number; day: number } {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;

  return addDaysYmd(year, month, day, -2);
}

interface UsCalendarDayInfo {
  isClosedHoliday: boolean;
  isEarlyClose: boolean;
  specialDayName: string | null;
}

const yearCache = new Map<number, Map<string, UsCalendarDayInfo>>();

function buildYearCalendar(year: number): Map<string, UsCalendarDayInfo> {
  const map = new Map<string, UsCalendarDayInfo>();

  const setHoliday = (y: number, m: number, d: number, name: string) => {
    if (y === year) {
      map.set(formatYmd(y, m, d), {
        isClosedHoliday: true,
        isEarlyClose: false,
        specialDayName: name,
      });
    }
  };

  const setEarlyClose = (y: number, m: number, d: number, name: string) => {
    const key = formatYmd(y, m, d);
    const dow = getDayOfWeekYmd(y, m, d);
    if (y === year && dow >= 1 && dow <= 5 && !map.has(key)) {
      map.set(key, {
        isClosedHoliday: false,
        isEarlyClose: true,
        specialDayName: name,
      });
    }
  };

  // New Year's Day. Unlike other holidays, NYSE does not move it to Friday, Dec 31
  // when Jan 1 falls on a Saturday; a Sunday is still observed on Monday, Jan 2.
  if (getDayOfWeekYmd(year, 1, 1) !== 6) {
    const newYear = observedFixedHoliday(year, 1, 1);
    setHoliday(newYear.year, newYear.month, newYear.day, "New Year's Day");
  }

  // MLK Jr. Day - 3rd Monday of January
  setHoliday(year, 1, getNthWeekdayOfMonth(year, 1, 1, 3), 'Martin Luther King Jr. Day');

  // Presidents' Day - 3rd Monday of February
  setHoliday(year, 2, getNthWeekdayOfMonth(year, 2, 1, 3), "Presidents' Day");

  // Good Friday
  const goodFriday = getGoodFriday(year);
  setHoliday(goodFriday.year, goodFriday.month, goodFriday.day, 'Good Friday');

  // Memorial Day - Last Monday of May
  setHoliday(year, 5, getLastWeekdayOfMonth(year, 5, 1), 'Memorial Day');

  // Juneteenth (June 19)
  const juneteenth = observedFixedHoliday(year, 6, 19);
  setHoliday(juneteenth.year, juneteenth.month, juneteenth.day, 'Juneteenth');

  // Independence Day (July 4)
  const july4 = observedFixedHoliday(year, 7, 4);
  setHoliday(july4.year, july4.month, july4.day, 'Independence Day');

  // Labor Day - 1st Monday of September
  setHoliday(year, 9, getNthWeekdayOfMonth(year, 9, 1, 1), 'Labor Day');

  // Thanksgiving - 4th Thursday of November
  const thanksgivingDay = getNthWeekdayOfMonth(year, 11, 4, 4);
  setHoliday(year, 11, thanksgivingDay, 'Thanksgiving Day');

  // Christmas Day (Dec 25)
  const christmas = observedFixedHoliday(year, 12, 25);
  setHoliday(christmas.year, christmas.month, christmas.day, 'Christmas Day');

  // Early closes (13:00 ET)
  // Day before Independence Day (July 3)
  setEarlyClose(year, 7, 3, 'Day Before Independence Day (Early Close 13:00 ET)');
  // Black Friday (day after Thanksgiving)
  setEarlyClose(year, 11, thanksgivingDay + 1, 'Day After Thanksgiving (Early Close 13:00 ET)');
  // Christmas Eve (Dec 24)
  setEarlyClose(year, 12, 24, 'Christmas Eve (Early Close 13:00 ET)');

  return map;
}

export function getUsCalendarDayInfo(year: number, month: number, day: number): UsCalendarDayInfo {
  let calendar = yearCache.get(year);
  if (!calendar) {
    calendar = buildYearCalendar(year);
    yearCache.set(year, calendar);
  }
  return (
    calendar.get(formatYmd(year, month, day)) ?? {
      isClosedHoliday: false,
      isEarlyClose: false,
      specialDayName: null,
    }
  );
}

export function isUsTradingDay(year: number, month: number, day: number): boolean {
  const dow = getDayOfWeekYmd(year, month, day);
  if (dow === 0 || dow === 6) {
    return false;
  }
  return !getUsCalendarDayInfo(year, month, day).isClosedHoliday;
}

function getSessionBoundsForTradingDay(year: number, month: number, day: number) {
  const info = getUsCalendarDayInfo(year, month, day);
  const closeHour = info.isEarlyClose ? 13 : 16;
  const afterHoursCloseHour = info.isEarlyClose ? 17 : 20;

  return {
    preMarketOpenAt: etDateTimeToUtcMs(year, month, day, 4, 0, 0),
    regularOpenAt: etDateTimeToUtcMs(year, month, day, 9, 30, 0),
    regularCloseAt: etDateTimeToUtcMs(year, month, day, closeHour, 0, 0),
    afterHoursCloseAt: etDateTimeToUtcMs(year, month, day, afterHoursCloseHour, 0, 0),
    info,
  };
}

function findNextTradingDay(
  year: number,
  month: number,
  day: number,
): { year: number; month: number; day: number } {
  let cursor = addDaysYmd(year, month, day, 1);
  for (let i = 0; i < 14; i++) {
    if (isUsTradingDay(cursor.year, cursor.month, cursor.day)) {
      return cursor;
    }
    cursor = addDaysYmd(cursor.year, cursor.month, cursor.day, 1);
  }
  return cursor;
}

/**
 * Returns full NYSE/NASDAQ market status for any given UTC timestamp (defaults to Date.now()).
 */
export function getUsMarketStatus(nowMs = Date.now()): MarketStatus {
  const et = getEtDateParts(nowMs);
  const todayInfo = getUsCalendarDayInfo(et.year, et.month, et.day);
  const tradingToday = isUsTradingDay(et.year, et.month, et.day);

  if (!tradingToday) {
    const nextDay = findNextTradingDay(et.year, et.month, et.day);
    const nextBounds = getSessionBoundsForTradingDay(nextDay.year, nextDay.month, nextDay.day);

    return {
      exchange: 'US',
      state: 'CLOSED',
      isRegularOpen: false,
      isExtendedOpen: false,
      currentSessionOpenAt: null,
      currentSessionCloseAt: null,
      nextOpenAt: nextBounds.regularOpenAt,
      nextCloseAt: nextBounds.regularCloseAt,
      specialDayName: todayInfo.specialDayName,
      isEarlyClose: false,
    };
  }

  const bounds = getSessionBoundsForTradingDay(et.year, et.month, et.day);

  let state: MarketSessionState = 'CLOSED';
  if (nowMs >= bounds.regularOpenAt && nowMs < bounds.regularCloseAt) {
    state = 'OPEN';
  } else if (nowMs >= bounds.preMarketOpenAt && nowMs < bounds.regularOpenAt) {
    state = 'PRE_MARKET';
  } else if (nowMs >= bounds.regularCloseAt && nowMs < bounds.afterHoursCloseAt) {
    state = 'AFTER_HOURS';
  }

  const nextDay = findNextTradingDay(et.year, et.month, et.day);
  const nextBounds = getSessionBoundsForTradingDay(nextDay.year, nextDay.month, nextDay.day);

  const nextOpenAt = nowMs < bounds.regularOpenAt ? bounds.regularOpenAt : nextBounds.regularOpenAt;
  const nextCloseAt =
    nowMs < bounds.regularCloseAt ? bounds.regularCloseAt : nextBounds.regularCloseAt;

  return {
    exchange: 'US',
    state,
    isRegularOpen: state === 'OPEN',
    isExtendedOpen: state === 'PRE_MARKET' || state === 'AFTER_HOURS',
    currentSessionOpenAt: bounds.regularOpenAt,
    currentSessionCloseAt: bounds.regularCloseAt,
    nextOpenAt,
    nextCloseAt,
    specialDayName: bounds.info.specialDayName,
    isEarlyClose: bounds.info.isEarlyClose,
  };
}

/**
 * A DAY order lives until the first regular session close after it was placed:
 * today's close, or the next trading day's close if placed after hours or on a day off.
 */
export function getDayOrderExpiryMs(createdAtMs: number): number {
  return getUsMarketStatus(createdAtMs).nextCloseAt;
}

export interface ExecutionGuardResult {
  allowed: boolean;
  code: AppErrorCode | null;
}

/**
 * Anti-Stale-Price Execution Guard:
 * Ensures orders can ONLY fill during valid trading hours (when enforceMarketHours is true)
 * and NEVER on stale quotes from a prior session (e.g. Friday's close on Monday morning open)
 * or outdated cached prices.
 */
export function evaluateExecutionGuard(params: {
  nowMs: number;
  quote: Pick<Quote, 'price' | 'quoteTimestamp'>;
  enforceMarketHours: boolean;
  allowExtendedHours: boolean;
  maxQuoteAgeMs: number;
}): ExecutionGuardResult {
  const { nowMs, quote, enforceMarketHours, allowExtendedHours, maxQuoteAgeMs } = params;

  if (!Number.isFinite(quote.price) || quote.price <= 0) {
    return { allowed: false, code: APP_ERROR_CODES.STALE_QUOTE };
  }

  if (!enforceMarketHours) {
    return { allowed: true, code: null };
  }

  const status = getUsMarketStatus(nowMs);
  const sessionAllowsTrading =
    status.isRegularOpen || (allowExtendedHours && status.isExtendedOpen);

  if (!sessionAllowsTrading) {
    return { allowed: false, code: APP_ERROR_CODES.MARKET_CLOSED };
  }

  // Session boundary guard:
  // During regular trading hours, reject any quote stamped before today's regular open (09:30 ET).
  // This prevents a weekend/overnight order from filling at Friday's close before Monday's opening print.
  if (
    status.isRegularOpen &&
    status.currentSessionOpenAt !== null &&
    quote.quoteTimestamp < status.currentSessionOpenAt
  ) {
    return { allowed: false, code: APP_ERROR_CODES.QUOTE_BEFORE_SESSION_OPEN };
  }

  // Extended hours boundary guard: reject quotes older than today's pre-market open (04:00 ET).
  if (status.isExtendedOpen) {
    const et = getEtDateParts(nowMs);
    const preMarketOpenAt = etDateTimeToUtcMs(et.year, et.month, et.day, 4, 0, 0);
    if (quote.quoteTimestamp < preMarketOpenAt) {
      return { allowed: false, code: APP_ERROR_CODES.QUOTE_BEFORE_SESSION_OPEN };
    }
  }

  // Max quote age guard: reject quotes older than maxQuoteAgeMs (default 60s) during live trading.
  if (nowMs - quote.quoteTimestamp > maxQuoteAgeMs) {
    return { allowed: false, code: APP_ERROR_CODES.STALE_QUOTE };
  }

  return { allowed: true, code: null };
}

export interface SessionWindow {
  openAt: number;
  closeAt: number;
}

/** Trading sessions that overlap the given period, clipped to it, oldest first. */
export function getUsSessionsBetween(
  fromMs: number,
  toMs: number,
  includeExtended = false,
): SessionWindow[] {
  const sessions: SessionWindow[] = [];
  if (toMs <= fromMs) return sessions;

  const start = getEtDateParts(fromMs);
  const end = getEtDateParts(toMs);
  const endKey = formatYmd(end.year, end.month, end.day);
  let cursor = { year: start.year, month: start.month, day: start.day };

  while (formatYmd(cursor.year, cursor.month, cursor.day) <= endKey) {
    if (isUsTradingDay(cursor.year, cursor.month, cursor.day)) {
      const bounds = getSessionBoundsForTradingDay(cursor.year, cursor.month, cursor.day);
      const openAt = Math.max(
        fromMs,
        includeExtended ? bounds.preMarketOpenAt : bounds.regularOpenAt,
      );
      const closeAt = Math.min(
        toMs,
        includeExtended ? bounds.afterHoursCloseAt : bounds.regularCloseAt,
      );
      if (closeAt > openAt) sessions.push({ openAt, closeAt });
    }
    cursor = addDaysYmd(cursor.year, cursor.month, cursor.day, 1);
  }
  return sessions;
}

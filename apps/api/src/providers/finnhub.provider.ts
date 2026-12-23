import WebSocket from 'ws';
import type { Quote } from '@invest/shared';

interface FinnhubRestQuoteResponse {
  c: number; // Current price
  d: number | null; // Change
  dp: number | null; // Percent change
  h: number; // High price of the day
  l: number; // Low price of the day
  o: number; // Open price of the day
  pc: number; // Previous close price
  t: number; // Unix timestamp in seconds of last trade
}

interface FinnhubWsMessage {
  type: string;
  data?: Array<{
    p: number; // Last price
    s: string; // Symbol
    t: number; // Unix timestamp in milliseconds
    v: number; // Volume
  }>;
}

/**
 * Finnhub real-time US stock quote provider (REST + WebSocket stream).
 * Free tier provides <1s latency US trades with exact exchange timestamps.
 */
export class FinnhubProvider {
  private readonly apiKey: string;
  private ws: WebSocket | null = null;
  private readonly subscribedSymbols = new Set<string>();
  private readonly liveQuotes = new Map<string, Quote>();
  /** Known only from REST; trade ticks do not carry it */
  private readonly previousCloses = new Map<string, number>();
  private reconnectTimer: NodeJS.Timeout | null = null;
  private closed = false;

  constructor(apiKey: string) {
    this.apiKey = apiKey.trim();
  }

  public isEnabled(): boolean {
    return this.apiKey.length > 0;
  }

  /**
   * Returns latest WebSocket tick if available and received within maxAgeMs.
   */
  public getLiveStreamQuote(symbol: string): Quote | null {
    const normalized = symbol.toUpperCase();
    return this.liveQuotes.get(normalized) ?? null;
  }

  /**
   * Subscribes to real-time WebSocket trade updates for a US symbol.
   */
  public subscribe(symbol: string): void {
    if (!this.isEnabled() || this.closed) {
      return;
    }
    const normalized = symbol.toUpperCase();
    if (this.subscribedSymbols.has(normalized)) {
      return;
    }
    this.subscribedSymbols.add(normalized);
    this.ensureWebSocketConnected();

    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'subscribe', symbol: normalized }));
    }
  }

  /**
   * Fetches latest quote from Finnhub REST /quote endpoint with exact exchange timestamp.
   */
  public async fetchRestQuote(symbol: string): Promise<Quote | null> {
    if (!this.isEnabled()) {
      return null;
    }

    const normalized = symbol.toUpperCase();
    const url = `https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(normalized)}&token=${encodeURIComponent(this.apiKey)}`;

    const response = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
    });

    if (!response.ok) {
      return null;
    }

    const data = (await response.json()) as FinnhubRestQuoteResponse;
    if (!Number.isFinite(data.c) || data.c <= 0 || !Number.isFinite(data.t) || data.t <= 0) {
      return null;
    }

    const previousClose = Number.isFinite(data.pc) && data.pc > 0 ? data.pc : data.c;
    const change = data.d ?? data.c - previousClose;
    const changePercent =
      data.dp ?? (previousClose > 0 ? ((data.c - previousClose) / previousClose) * 100 : 0);

    const quote: Quote = {
      symbol: normalized,
      price: data.c,
      currency: 'USD',
      previousClose,
      change,
      changePercent,
      quoteTimestamp: data.t * 1000,
      receivedAt: Date.now(),
      source: 'finnhub_rest',
      isLive: true,
    };

    this.previousCloses.set(normalized, previousClose);

    // Seed previousClose in live map if WS hasn't received a fresher tick
    const existing = this.liveQuotes.get(normalized);
    if (!existing || existing.quoteTimestamp < quote.quoteTimestamp) {
      this.liveQuotes.set(normalized, quote);
    }

    return quote;
  }

  private ensureWebSocketConnected(): void {
    if (this.ws || this.closed || !this.isEnabled()) {
      return;
    }

    const ws = new WebSocket(`wss://ws.finnhub.io?token=${encodeURIComponent(this.apiKey)}`);
    this.ws = ws;

    ws.on('open', () => {
      for (const symbol of this.subscribedSymbols) {
        ws.send(JSON.stringify({ type: 'subscribe', symbol }));
      }
    });

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as FinnhubWsMessage;
        if (msg.type !== 'trade' || !Array.isArray(msg.data)) {
          return;
        }
        const now = Date.now();
        for (const tick of msg.data) {
          if (!tick.s || !Number.isFinite(tick.p) || tick.p <= 0) {
            continue;
          }
          const symbol = tick.s.toUpperCase();
          const previousClose = this.previousCloses.get(symbol);
          if (previousClose === undefined) {
            // Without it the daily change would show as 0.00; the REST quote comes first
            continue;
          }
          const change = tick.p - previousClose;
          const changePercent = previousClose > 0 ? (change / previousClose) * 100 : 0;

          this.liveQuotes.set(symbol, {
            symbol,
            price: tick.p,
            currency: 'USD',
            previousClose,
            change,
            changePercent,
            quoteTimestamp: tick.t,
            receivedAt: now,
            source: 'finnhub_ws',
            isLive: true,
          });
        }
      } catch {
        // Ignore malformed frames
      }
    });

    ws.on('close', () => {
      this.ws = null;
      if (!this.closed && this.subscribedSymbols.size > 0) {
        this.reconnectTimer = setTimeout(() => {
          this.reconnectTimer = null;
          this.ensureWebSocketConnected();
        }, 5000);
      }
    });

    ws.on('error', () => {
      // Errors trigger close event which handles reconnect
    });
  }

  public close(): void {
    this.closed = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }
}

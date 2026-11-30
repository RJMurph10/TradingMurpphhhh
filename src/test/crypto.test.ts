import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { COINS, coinPrice, summarizeCoin, type CryptoBar } from "@/features/market/crypto";

const BTC = COINS[0]!;
const now = new Date("2026-11-29T03:30:00Z"); // a Saturday night: stocks closed, crypto open

/** Hourly bars ending at `now`, starting `hours` ago, with closes from `price(i)`. */
function hourly(hours: number, price: (i: number) => number): CryptoBar[] {
  return Array.from({ length: hours }, (_, i) => {
    const t = new Date(now.getTime() - (hours - i) * 3_600_000).toISOString();
    const c = price(i);
    return { t, o: c - 1, h: c + 5, l: c - 5, c, v: 2 };
  });
}

describe("summarizeCoin", () => {
  it("measures change over the last 24 hours, not since a closing bell", () => {
    const bars = hourly(48, (i) => 100 + i); // bar i closes at 100 + i
    const q = summarizeCoin(BTC, bars, { p: 160, t: now.toISOString() }, now)!;
    // The bar that finished exactly 24 hours ago is index 23 (starts 25h ago, ends 24h ago).
    expect(q.price24hAgo).toBe(123);
    expect(q.change).toBeCloseTo((160 / 123 - 1) * 100);
    expect(q.high24h).toBe(160); // the live trade is above every bar's high
    expect(q.low24h).toBe(124 - 5);
    expect(q.volume24hUsd).toBeCloseTo(bars.slice(24).reduce((s, b) => s + b.v * b.c, 0));
    expect(q.spark.at(-1)).toBe(160);
    expect(q.change7d).toBeCloseTo((160 / 99 - 1) * 100);
  });

  it("falls back to the last bar when there is no trade, and to nothing when there is no price", () => {
    const q = summarizeCoin(
      BTC,
      hourly(3, () => 50),
      null,
      now,
    )!;
    expect(q.price).toBe(50);
    expect(q.lastTradeAt).toBe(hourly(3, () => 50).at(-1)!.t);
    expect(summarizeCoin(BTC, [], null, now)).toBeNull();
  });

  it("formats big and tiny coin prices readably", () => {
    expect(coinPrice(91234.567)).toBe("91,234.57");
    expect(coinPrice(2.5)).toBe("2.50");
    expect(coinPrice(0.18234)).toBe("0.1823");
  });
});

const json = (body: unknown) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });

describe("Alpaca crypto data", () => {
  beforeEach(() => vi.resetModules());
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env["ALPACA_API_KEY_ID"];
    delete process.env["ALPACA_API_SECRET_KEY"];
  });

  it("works without API keys, since crypto prices are public", async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) =>
      json({ trades: { "BTC/USD": { p: 91000.5, t: "2026-11-29T03:29:59Z", s: 0.01 } } }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const { cryptoLatestTrades } = await import("@/features/market/alpaca.server");
    await expect(cryptoLatestTrades(["BTC/USD"])).resolves.toEqual({
      "BTC/USD": { p: 91000.5, t: "2026-11-29T03:29:59Z" },
    });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toContain("/v1beta3/crypto/us/latest/trades?symbols=BTC%2FUSD");
    expect((init!.headers as Record<string, string>)["APCA-API-KEY-ID"]).toBeUndefined();
  });

  it("sends the keys when they are set, and reads bars for every coin", async () => {
    process.env["ALPACA_API_KEY_ID"] = "id";
    process.env["ALPACA_API_SECRET_KEY"] = "secret";
    const bar = { t: "2026-11-29T02:00:00Z", o: 1, h: 2, l: 0.5, c: 1.5, v: 10, n: 3, vw: 1.4 };
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) =>
      json({ bars: { "ETH/USD": [bar] }, next_page_token: null }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const { cryptoBars } = await import("@/features/market/alpaca.server");
    const out = await cryptoBars(["ETH/USD"], "1W");
    expect(out["ETH/USD"]).toEqual([{ t: bar.t, o: 1, h: 2, l: 0.5, c: 1.5, v: 10 }]);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toContain("/v1beta3/crypto/us/bars?");
    expect(url).toContain("timeframe=1Hour");
    expect((init!.headers as Record<string, string>)["APCA-API-KEY-ID"]).toBe("id");
  });
});

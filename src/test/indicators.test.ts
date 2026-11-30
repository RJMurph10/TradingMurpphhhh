import { describe, expect, it } from "vitest";
import {
  emaSeries,
  macd,
  relativeReturn,
  rsiWilder,
  sma,
  trailingReturn,
  trendStrength,
} from "@/features/market/indicators";
import { freshnessOf, previousTradingDay } from "@/features/market/freshness";

// The worked RSI example from StockCharts' "Relative Strength Index (RSI)" ChartSchool article.
const RSI_CLOSES = [
  44.34, 44.09, 44.15, 43.61, 44.33, 44.83, 45.1, 45.42, 45.84, 46.08, 45.89, 46.03, 45.61, 46.28,
  46.28, 46.0, 46.03, 46.41, 46.22, 45.64,
];

describe("technical indicators", () => {
  it("matches the published Wilder RSI reference values", () => {
    // StockCharts rounds its intermediate averages to two decimals, so its table runs about 0.07 above
    // the exact calculation (exact: 70.46, 66.25, 66.48, 69.35, 66.29, 57.92). Both agree within 0.1.
    const published = [70.53, 66.32, 66.55, 69.41, 66.36, 57.97];
    published.forEach((value, i) => {
      expect(Math.abs(rsiWilder(RSI_CLOSES.slice(0, 15 + i))! - value)).toBeLessThan(0.1);
    });
  });

  it("refuses to compute from too little history", () => {
    expect(rsiWilder(RSI_CLOSES.slice(0, 14))).toBeNull();
    expect(sma([1, 2, 3], 5)).toBeNull();
    expect(macd(Array.from({ length: 30 }, (_, i) => 100 + i))).toBeNull();
    expect(trailingReturn([100, 110], 5)).toBeNull();
  });

  it("computes exponential averages that settle a fixed distance behind a steady climb", () => {
    // For prices rising 1 a day, an N-day EMA settles (N - 1) / 2 behind the price,
    // so MACD(12, 26) settles at 12.5 - 5.5 = 7 and its signal line catches up to 7.
    const climb = Array.from({ length: 400 }, (_, i) => 100 + i);
    const ema12 = emaSeries(climb, 12).at(-1)!;
    expect(climb.at(-1)! - ema12).toBeCloseTo(5.5, 6);
    const m = macd(climb)!;
    expect(m.macd).toBeCloseTo(7, 6);
    expect(m.signal).toBeCloseTo(7, 6);
    expect(m.histogram).toBeCloseTo(0, 6);
  });

  it("measures trailing and market-relative returns over the same sessions", () => {
    const stock = [100, 105, 110, 120];
    const spy = [100, 101, 102, 103];
    expect(trailingReturn(stock, 3)).toBeCloseTo(20, 10);
    expect(relativeReturn(stock, spy, 3)).toBeCloseTo(17, 10);
  });

  it("rates a steady climb near +100, a steady fall near -100 and chop near 0", () => {
    const up = Array.from({ length: 63 }, (_, i) => 100 * 1.01 ** i);
    const down = [...up].reverse();
    const chop = Array.from({ length: 63 }, (_, i) => 100 + (i % 2 ? 1 : -1));
    expect(trendStrength(up)!).toBeGreaterThan(99);
    expect(trendStrength(down)!).toBeLessThan(-99);
    expect(Math.abs(trendStrength(chop)!)).toBeLessThan(5);
  });
});

describe("price freshness", () => {
  // Monday 2026-11-30, 11:00 AM ET.
  const monday11 = new Date("2026-11-30T16:00:00Z");

  it("calls a recent trade live and an old one stale while the market is open", () => {
    expect(freshnessOf("2026-11-30", "2026-11-30T15:55:00Z", "regular", monday11).status).toBe(
      "live",
    );
    expect(freshnessOf("2026-11-30", "2026-11-30T15:30:00Z", "regular", monday11).status).toBe(
      "delayed",
    );
    expect(freshnessOf("2026-11-30", "2026-11-30T13:00:00Z", "regular", monday11).status).toBe(
      "stale",
    );
  });

  it("accepts the previous trading day's close overnight and flags anything older", () => {
    // Monday 2 AM ET: the latest close should be Friday's half day, 2026-11-27.
    const overnight = new Date("2026-11-30T07:00:00Z");
    expect(previousTradingDay("2026-11-30")).toBe("2026-11-27");
    expect(freshnessOf("2026-11-27", null, "closed", overnight).status).toBe("closed");
    expect(freshnessOf("2026-11-25", null, "closed", overnight).status).toBe("stale");
  });

  it("says so when there is no data at all", () => {
    expect(freshnessOf(null, null, "regular", monday11).status).toBe("missing");
  });
});

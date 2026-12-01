import { describe, expect, it } from "vitest";
import { checkBars, tradingDaysBetween } from "@/features/data/quality";
import {
  buildUniverse,
  latestCompleteDay,
  rankUniverse,
  refreshPrices,
} from "@/features/data/jobs";
import type {
  DailyBar,
  DataStore,
  MarketDataProvider,
  QualityIssue,
  Security,
  UniverseMember,
} from "@/features/data/types";

const bar = (date: string, c: number, v = 1_000_000): DailyBar => ({
  date,
  o: c,
  h: c * 1.01,
  l: c * 0.99,
  c,
  v,
});

/** Trading days from `from` (inclusive) for `count` sessions. */
function days(from: string, count: number) {
  const out = [from];
  while (out.length < count) out.push(tradingDaysBetween(out.at(-1)!, "2100-01-01")[0]!);
  return out;
}

class MemoryStore implements DataStore {
  securities = new Map<string, Security>();
  bars = new Map<string, DailyBar[]>();
  universe: { asOf: string; members: UniverseMember[] } | null = null;
  runs: { id: string; job: string; status?: string; message?: string }[] = [];
  issues: QualityIssue[] = [];
  async upsertSecurities(rows: Security[]) {
    for (const r of rows) this.securities.set(r.ticker, r);
  }
  async latestUniverse() {
    return {
      asOf: this.universe?.asOf ?? null,
      tickers: this.universe?.members.map((m) => m.ticker) ?? [],
    };
  }
  async saveUniverse(asOf: string, members: UniverseMember[]) {
    this.universe = { asOf, members };
  }
  async latestBarDates() {
    return new Map([...this.bars].filter(([, b]) => b.length).map(([t, b]) => [t, b.at(-1)!.date]));
  }
  async lastBar(ticker: string) {
    return this.bars.get(ticker)?.at(-1) ?? null;
  }
  async upsertBars(ticker: string, bars: DailyBar[]) {
    if (!this.securities.has(ticker)) throw new Error(`foreign key: ${ticker} not in securities`);
    const all = new Map((this.bars.get(ticker) ?? []).map((b) => [b.date, b]));
    for (const b of bars) all.set(b.date, b);
    this.bars.set(
      ticker,
      [...all.values()].sort((a, b) => a.date.localeCompare(b.date)),
    );
    return bars.length;
  }
  async startRun(job: string) {
    const id = String(this.runs.length + 1);
    this.runs.push({ id, job });
    return id;
  }
  async finishRun(id: string, status: string, _rows: number, message: string) {
    Object.assign(
      this.runs.find((r) => r.id === id)!,
      { status, message },
    );
  }
  async saveIssues(_id: string, issues: QualityIssue[]) {
    this.issues.push(...issues);
  }
}

function fakeProvider(
  history: Record<string, DailyBar[]>,
  opts: { failAfter?: number } = {},
): MarketDataProvider & { calls: number } {
  return {
    name: "fake",
    calls: 0,
    async listStocks() {
      return Object.keys(history).map((ticker) => ({
        ticker,
        name: ticker,
        exchange: "NYSE",
        sector: null,
      }));
    },
    async dailyBars(tickers: string[], start: string) {
      this.calls++;
      if (opts.failAfter !== undefined && this.calls > opts.failAfter)
        throw new Error("rate limited");
      return Object.fromEntries(
        tickers.map((t) => [t, (history[t] ?? []).filter((b) => b.date >= start)]),
      );
    },
  };
}

// Tuesday 2026-12-01, 9:00 PM ET: Tuesday's bar is final.
const NOW = new Date("2026-12-02T02:00:00Z");

describe("data quality checks", () => {
  it("rejects impossible bars and keeps good ones", () => {
    const bad = [
      bar("2026-11-23", 100),
      { ...bar("2026-11-24", 101), l: 0 },
      { ...bar("2026-11-25", 101), h: 90, l: 95 },
    ];
    const { good, issues } = checkBars("X", bad, null);
    expect(good.map((b) => b.date)).toEqual(["2026-11-23"]);
    expect(issues.map((i) => i.kind)).toEqual(["bad-price", "high-below-low"]);
  });

  it("flags missing trading days, skipping weekends and holidays", () => {
    // Wed 11-25 → Mon 11-30: Thanksgiving (26th) and the weekend are not gaps; Friday the 27th is.
    expect(tradingDaysBetween("2026-11-25", "2026-11-30")).toEqual(["2026-11-27"]);
    const { issues } = checkBars("X", [bar("2026-11-30", 100)], bar("2026-11-25", 100));
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ kind: "missing-days", severity: "warning" });
  });

  it("flags a one-day jump big enough to be an unadjusted split", () => {
    const { good, issues } = checkBars("X", [bar("2026-11-30", 50)], bar("2026-11-27", 200));
    expect(good).toHaveLength(1);
    expect(issues[0]).toMatchObject({ kind: "big-jump", severity: "warning" });
  });
});

describe("price refresh job", () => {
  it("knows which trading day should be complete", () => {
    expect(latestCompleteDay(NOW)).toBe("2026-12-01");
    expect(latestCompleteDay(new Date("2026-12-01T18:00:00Z"))).toBe("2026-11-30"); // 1 PM ET Tuesday
  });

  it("backfills new tickers, tops up old ones, and stores nothing past the target day", async () => {
    const dates = days("2026-10-01", 60);
    const history = {
      AAA: dates.map((d, i) => bar(d, 100 + i)),
      BBB: dates.map((d, i) => bar(d, 50 + i)),
    };
    const store = new MemoryStore();
    await store.upsertSecurities([{ ticker: "BBB", name: "B", exchange: null, sector: null }]);
    await store.upsertBars(
      "BBB",
      history.BBB.filter((b) => b.date <= "2026-11-24"),
    );
    const result = await refreshPrices({
      provider: fakeProvider(history),
      store,
      now: NOW,
      always: [
        { ticker: "AAA", name: "A", exchange: null, sector: null },
        { ticker: "BBB", name: "B", exchange: null, sector: null },
      ],
    });
    expect(result.status).toBe("ok");
    expect(result.stillStale).toBe(0);
    expect(store.bars.get("AAA")!.at(-1)!.date).toBe("2026-12-01");
    expect(store.bars.get("BBB")!.at(-1)!.date).toBe("2026-12-01");
    expect(store.bars.get("AAA")!.every((b) => b.date <= "2026-12-01")).toBe(true);
    expect(store.runs[0]).toMatchObject({ job: "refresh-prices", status: "ok" });
  });

  it("keeps finished work and reports partial when the provider fails midway", async () => {
    const dates = days("2026-11-02", 21);
    const tickers = Array.from({ length: 30 }, (_, i) =>
      `T${String.fromCharCode(65 + (i % 26))}${i}`.slice(0, 5),
    );
    const history = Object.fromEntries(tickers.map((t) => [t, dates.map((d) => bar(d, 20))]));
    const store = new MemoryStore();
    const result = await refreshPrices({
      provider: fakeProvider(history, { failAfter: 1 }),
      store,
      now: NOW,
      always: tickers.map((t) => ({ ticker: t, name: t, exchange: null, sector: null })),
    });
    expect(result.status).toBe("partial");
    expect(result.updated.length).toBe(20); // the first backfill chunk
    expect(result.stillStale).toBe(10);
    expect(store.runs[0]!.message).toContain("rate limited");
  });
});

describe("screening universe", () => {
  it("ranks by average dollar volume and drops cheap or thinly traded stocks", () => {
    const d = days("2026-11-02", 20);
    const ranked = rankUniverse(
      {
        BIG: d.map((x) => bar(x, 100, 5_000_000)),
        MID: d.map((x) => bar(x, 50, 2_000_000)),
        PENNY: d.map((x) => bar(x, 2, 900_000_000)),
        NEW: d.slice(-5).map((x) => bar(x, 100, 90_000_000)),
      },
      10,
    );
    expect(ranked.map((r) => r.ticker)).toEqual(["BIG", "MID"]);
    expect(ranked[0]).toMatchObject({ rank: 1, avgDollarVolume: 500_000_000 });
  });

  it("saves the chosen stocks and their company records", async () => {
    const d = days("2026-11-02", 21);
    const store = new MemoryStore();
    const result = await buildUniverse({
      provider: fakeProvider({ AAA: d.map((x) => bar(x, 10)), BBB: d.map((x) => bar(x, 30)) }),
      store,
      now: NOW,
      size: 1,
    });
    expect(result.status).toBe("ok");
    expect(store.universe).toMatchObject({
      asOf: "2026-12-01",
      members: [{ ticker: "BBB", rank: 1 }],
    });
    expect(store.securities.has("BBB")).toBe(true);
  });
});

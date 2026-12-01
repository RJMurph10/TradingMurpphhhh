// The two Stage 1 data jobs. Both talk only to the MarketDataProvider and DataStore interfaces,
// so they run the same against Alpaca + Supabase in production and fakes in tests.
//
// refreshPrices: keeps stored daily prices current. Each run fixes the stalest tickers first, a
//   batch at a time, so a run that stops halfway (rate limit, timeout) just continues next time.
// buildUniverse: picks the most-traded US stocks (by average daily dollar volume) to screen.

import { closeInstant, etDate, isTradingDay } from "@/features/market/session";
import { previousTradingDay } from "@/features/market/freshness";
import { checkBars } from "./quality";
import type {
  DailyBar,
  DataStore,
  MarketDataProvider,
  QualityIssue,
  Security,
  UniverseMember,
} from "./types";

/** Years of history fetched the first time a ticker is stored (enough for 200-day averages and backtests). */
export const BACKFILL_YEARS = 5;
/** Tickers per provider request when topping up a few days. */
export const UPDATE_CHUNK = 100;
/** Tickers per provider request when backfilling years of history. */
export const BACKFILL_CHUNK = 20;

/**
 * The newest trading day whose daily bar should be final by `now`: today once the closing data has
 * settled (the free feed is 15 minutes behind; we wait 30), otherwise the previous trading day.
 */
export function latestCompleteDay(now: Date): string {
  const today = etDate(now);
  if (isTradingDay(today) && now.getTime() >= closeInstant(today) + 30 * 60_000) return today;
  return previousTradingDay(today);
}

const addDays = (date: string, days: number) => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

export type RefreshResult = {
  status: "ok" | "partial" | "failed";
  target: string;
  checked: number;
  updated: string[];
  stillStale: number;
  rowsWritten: number;
  issues: QualityIssue[];
  message: string;
};

/**
 * Brings stored prices up to the latest complete trading day.
 * `always` are tickers kept fresh even outside the universe (benchmarks, sector funds, the app's lists).
 * `maxTickers` caps the work per run so it fits in one server request.
 */
export async function refreshPrices(opts: {
  provider: MarketDataProvider;
  store: DataStore;
  now: Date;
  always: Security[];
  maxTickers?: number;
}): Promise<RefreshResult> {
  const { provider, store, now } = opts;
  const maxTickers = opts.maxTickers ?? 200;
  const runId = await store.startRun("refresh-prices");
  const target = latestCompleteDay(now);
  const issues: QualityIssue[] = [];
  const updated: string[] = [];
  let rowsWritten = 0;
  try {
    await store.upsertSecurities(opts.always, provider.name);
    const universe = await store.latestUniverse();
    const tickers = [...new Set([...opts.always.map((s) => s.ticker), ...universe.tickers])];
    const latest = await store.latestBarDates();
    // Missing tickers first (never stored), then the oldest last date.
    const stale = tickers
      .filter((t) => (latest.get(t) ?? "") < target)
      .sort((a, b) => (latest.get(a) ?? "").localeCompare(latest.get(b) ?? ""));
    const batch = stale.slice(0, maxTickers);

    const backfillStart = addDays(target, -Math.round(BACKFILL_YEARS * 365.25));
    const fresh = batch.filter((t) => !latest.has(t));
    const topUp = batch.filter((t) => latest.has(t));
    const chunks: { tickers: string[]; start: string }[] = [];
    for (let i = 0; i < fresh.length; i += BACKFILL_CHUNK)
      chunks.push({ tickers: fresh.slice(i, i + BACKFILL_CHUNK), start: backfillStart });
    for (let i = 0; i < topUp.length; i += UPDATE_CHUNK) {
      const part = topUp.slice(i, i + UPDATE_CHUNK);
      const oldest = part.map((t) => latest.get(t)!).sort()[0]!;
      chunks.push({ tickers: part, start: addDays(oldest, 1) });
    }

    let failure: string | null = null;
    for (const chunk of chunks) {
      let bars: Record<string, DailyBar[]>;
      try {
        bars = await provider.dailyBars(chunk.tickers, chunk.start);
      } catch (e) {
        // Keep what's done; the rest stays stale and is first in line next run.
        failure = e instanceof Error ? e.message : String(e);
        break;
      }
      for (const ticker of chunk.tickers) {
        const last = latest.get(ticker);
        const incoming = (bars[ticker] ?? []).filter(
          (b) => (!last || b.date > last) && b.date <= target,
        );
        if (!incoming.length) continue;
        const previous = last ? await store.lastBar(ticker) : null;
        const checked = checkBars(ticker, incoming, previous);
        issues.push(...checked.issues);
        if (checked.good.length) {
          rowsWritten += await store.upsertBars(ticker, checked.good, provider.name);
          updated.push(ticker);
        }
      }
    }

    const after = await store.latestBarDates();
    const stillStale = tickers.filter((t) => (after.get(t) ?? "") < target).length;
    const status: RefreshResult["status"] = failure
      ? updated.length
        ? "partial"
        : "failed"
      : "ok";
    const message = failure
      ? `Stopped early: ${failure}`
      : `${updated.length} tickers updated to ${target}; ${stillStale} still behind${stillStale ? " (next run continues)" : ""}.`;
    await store.saveIssues(runId, issues);
    await store.finishRun(runId, status, rowsWritten, message, {
      target,
      updated: updated.length,
      stillStale,
      issues: issues.length,
    });
    return {
      status,
      target,
      checked: batch.length,
      updated,
      stillStale,
      rowsWritten,
      issues,
      message,
    };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    await store.finishRun(runId, "failed", rowsWritten, message).catch(() => undefined);
    return {
      status: "failed",
      target,
      checked: 0,
      updated,
      stillStale: -1,
      rowsWritten,
      issues,
      message,
    };
  }
}

/* ---------------- universe ---------------- */

/** Minimum share price for the screening universe (very cheap stocks are noisy and hard to trade). */
export const MIN_PRICE = 5;
/** Sessions of history needed to judge a stock's typical trading volume. */
export const MIN_SESSIONS = 15;

/**
 * Ranks stocks by average daily dollar volume (price × shares traded) over the bars given, and keeps
 * the top `size` that trade at or above MIN_PRICE. Pure: no network.
 */
export function rankUniverse(bars: Record<string, DailyBar[]>, size: number): UniverseMember[] {
  const rows = Object.entries(bars).flatMap(([ticker, list]) => {
    const recent = list.slice(-20);
    const last = recent.at(-1);
    if (recent.length < MIN_SESSIONS || !last || last.c < MIN_PRICE) return [];
    const avgDollarVolume = recent.reduce((s, b) => s + b.c * b.v, 0) / recent.length;
    return [{ ticker, avgDollarVolume, lastClose: last.c }];
  });
  rows.sort((a, b) => b.avgDollarVolume - a.avgDollarVolume || a.ticker.localeCompare(b.ticker));
  return rows.slice(0, size).map((r, i) => ({ ...r, rank: i + 1 }));
}

/** Rebuilds the screening universe from the provider's full stock list. */
export async function buildUniverse(opts: {
  provider: MarketDataProvider;
  store: DataStore;
  now: Date;
  size?: number;
  chunk?: number;
}): Promise<{
  status: "ok" | "failed";
  asOf: string;
  members: UniverseMember[];
  candidates: number;
  message: string;
}> {
  const { provider, store, now } = opts;
  const size = opts.size ?? 500;
  const chunk = opts.chunk ?? 400;
  const asOf = latestCompleteDay(now);
  const runId = await store.startRun("build-universe");
  try {
    const stocks = await provider.listStocks();
    const bars: Record<string, DailyBar[]> = {};
    const start = addDays(asOf, -35);
    for (let i = 0; i < stocks.length; i += chunk) {
      Object.assign(
        bars,
        await provider.dailyBars(
          stocks.slice(i, i + chunk).map((s) => s.ticker),
          start,
        ),
      );
    }
    const members = rankUniverse(bars, size);
    const chosen = new Set(members.map((m) => m.ticker));
    await store.upsertSecurities(
      stocks.filter((s) => chosen.has(s.ticker)),
      provider.name,
    );
    await store.saveUniverse(asOf, members);
    const message = `Universe of ${members.length} stocks chosen from ${stocks.length} candidates.`;
    await store.finishRun(runId, "ok", members.length, message, {
      asOf,
      candidates: stocks.length,
    });
    return { status: "ok", asOf, members, candidates: stocks.length, message };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    await store.finishRun(runId, "failed", 0, message).catch(() => undefined);
    return { status: "failed", asOf, members: [], candidates: 0, message };
  }
}

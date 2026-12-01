// Shared shapes for the stored-data layer (Stage 1). See docs/database/0001_market_data.sql.
import type { DailyBar } from "@/features/market/quotes";

export type { DailyBar };

/** A company or fund, as a data provider describes it. */
export type Security = {
  ticker: string;
  name: string;
  exchange: string | null;
  sector: string | null;
};

/**
 * Anything that can supply market data. Alpaca is the first; a Massive (Polygon) adapter can be added
 * later without changing the jobs, because they only talk to this interface.
 */
export interface MarketDataProvider {
  readonly name: string;
  /** Active, tradable US-listed common stocks (funds left out where the provider can tell). */
  listStocks(): Promise<Security[]>;
  /** Split- and dividend-adjusted daily bars from `start` (YYYY-MM-DD) to the latest available. */
  dailyBars(tickers: string[], start: string): Promise<Record<string, DailyBar[]>>;
}

export type QualityIssue = {
  ticker: string;
  date: string | null;
  kind:
    | "bad-price"
    | "high-below-low"
    | "close-out-of-range"
    | "zero-volume"
    | "missing-days"
    | "big-jump"
    | "stale"
    | "duplicate-date";
  severity: "warning" | "error";
  detail: string;
};

export type UniverseMember = {
  ticker: string;
  rank: number;
  avgDollarVolume: number;
  lastClose: number;
};

export type RunStatus = "running" | "ok" | "partial" | "failed";

/** Where stored data lives. The Supabase implementation is in store.server.ts; tests use an in-memory one. */
export interface DataStore {
  upsertSecurities(rows: Security[], source: string): Promise<void>;
  /** Tickers of the most recent universe, best first. Empty before the first universe build. */
  latestUniverse(): Promise<{ asOf: string | null; tickers: string[] }>;
  saveUniverse(asOf: string, members: UniverseMember[]): Promise<void>;
  /** Last stored bar date per ticker. */
  latestBarDates(): Promise<Map<string, string>>;
  /** The last stored bar on or before a date, for checking the first new bar against it. */
  lastBar(ticker: string): Promise<DailyBar | null>;
  upsertBars(ticker: string, bars: DailyBar[], source: string): Promise<number>;
  startRun(job: string): Promise<string>;
  finishRun(
    id: string,
    status: RunStatus,
    rowsWritten: number,
    message: string,
    details?: Record<string, unknown>,
  ): Promise<void>;
  saveIssues(runId: string, issues: QualityIssue[]): Promise<void>;
}

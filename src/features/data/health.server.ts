// Reads the data-health summary: coverage, freshness, recent job runs and quality issues.
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { latestCompleteDay } from "./jobs";
import { ALWAYS } from "./run.server";
import { MissingTablesError, supabaseStore } from "./store.server";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = () => supabaseAdmin as unknown as { from: (table: string) => any };

export type Health =
  | { ready: false; message: string }
  | {
      ready: true;
      target: string;
      universeAsOf: string | null;
      tracked: number;
      current: number;
      stale: { ticker: string; lastDate: string | null }[];
      runs: {
        job: string;
        started_at: string;
        status: string;
        rows_written: number;
        message: string | null;
      }[];
      issues: {
        ticker: string;
        date: string | null;
        kind: string;
        severity: string;
        detail: string;
        created_at: string;
      }[];
    };

export async function readHealth(now = new Date()): Promise<Health> {
  try {
    const target = latestCompleteDay(now);
    const [universe, latest] = await Promise.all([
      supabaseStore.latestUniverse(),
      supabaseStore.latestBarDates(),
    ]);
    const tickers = [...new Set([...ALWAYS.map((s) => s.ticker), ...universe.tickers])];
    const stale = tickers
      .filter((t) => (latest.get(t) ?? "") < target)
      .map((t) => ({ ticker: t, lastDate: latest.get(t) ?? null }))
      .sort((a, b) => (a.lastDate ?? "").localeCompare(b.lastDate ?? ""));
    const [runs, issues] = await Promise.all([
      db()
        .from("data_runs")
        .select("job,started_at,status,rows_written,message")
        .order("started_at", { ascending: false })
        .limit(10),
      db()
        .from("data_quality_issues")
        .select("ticker,date,kind,severity,detail,created_at")
        .order("created_at", { ascending: false })
        .limit(30),
    ]);
    if (runs.error || issues.error) throw new Error((runs.error ?? issues.error).message);
    return {
      ready: true,
      target,
      universeAsOf: universe.asOf,
      tracked: tickers.length,
      current: tickers.length - stale.length,
      stale: stale.slice(0, 25),
      runs: runs.data ?? [],
      issues: issues.data ?? [],
    };
  } catch (e) {
    if (e instanceof MissingTablesError) return { ready: false, message: e.message };
    throw e;
  }
}

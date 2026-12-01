// The Supabase-backed DataStore. Server only: it writes with the service role, which bypasses
// row-level security, so it must never be imported from browser code.
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type {
  DailyBar,
  DataStore,
  QualityIssue,
  RunStatus,
  Security,
  UniverseMember,
} from "./types";

// The generated database types don't include the Stage 1 tables until Lovable regenerates them,
// so this module uses an untyped view of the client.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = () => supabaseAdmin as unknown as { from: (table: string) => any };

/** Thrown when the Stage 1 tables haven't been created yet (the SQL hasn't been applied in Lovable). */
export class MissingTablesError extends Error {}

function check<T>(
  result: { data: T; error: { message: string; code?: string } | null },
  what: string,
): T {
  if (result.error) {
    if (
      result.error.code === "42P01" ||
      /does not exist|schema cache/i.test(result.error.message)
    ) {
      throw new MissingTablesError(
        "The market data tables don't exist yet. Apply docs/database/0001_market_data.sql in Lovable first.",
      );
    }
    throw new Error(`Database error while ${what}: ${result.error.message}`);
  }
  return result.data;
}

const PAGE = 1000;

export const supabaseStore: DataStore = {
  async upsertSecurities(rows: Security[], source: string) {
    if (!rows.length) return;
    const now = new Date().toISOString();
    check(
      await db()
        .from("securities")
        .upsert(
          rows.map((r) => ({
            ticker: r.ticker,
            name: r.name,
            exchange: r.exchange,
            sector: r.sector,
            source,
            active: true,
            updated_at: now,
          })),
          { onConflict: "ticker" },
        ),
      "saving securities",
    );
  },

  async latestUniverse() {
    const latest = check(
      await db()
        .from("universe_members")
        .select("as_of")
        .order("as_of", { ascending: false })
        .limit(1),
      "reading the universe date",
    ) as { as_of: string }[];
    const asOf = latest[0]?.as_of ?? null;
    if (!asOf) return { asOf: null, tickers: [] };
    const rows = check(
      await db()
        .from("universe_members")
        .select("ticker")
        .eq("as_of", asOf)
        .order("rank")
        .limit(5000),
      "reading the universe",
    ) as { ticker: string }[];
    return { asOf, tickers: rows.map((r) => r.ticker) };
  },

  async saveUniverse(asOf: string, members: UniverseMember[]) {
    if (!members.length) return;
    check(
      await db()
        .from("universe_members")
        .upsert(
          members.map((m) => ({
            as_of: asOf,
            ticker: m.ticker,
            rank: m.rank,
            avg_dollar_volume: m.avgDollarVolume,
            last_close: m.lastClose,
          })),
          { onConflict: "as_of,ticker" },
        ),
      "saving the universe",
    );
  },

  async latestBarDates() {
    const out = new Map<string, string>();
    for (let from = 0; ; from += PAGE) {
      const rows = check(
        await db()
          .from("latest_bars")
          .select("ticker,last_date")
          .order("ticker")
          .range(from, from + PAGE - 1),
        "reading latest bar dates",
      ) as { ticker: string; last_date: string }[];
      for (const r of rows) out.set(r.ticker, r.last_date);
      if (rows.length < PAGE) break;
    }
    return out;
  },

  async lastBar(ticker: string) {
    const rows = check(
      await db()
        .from("daily_bars")
        .select("date,open,high,low,close,volume")
        .eq("ticker", ticker)
        .order("date", { ascending: false })
        .limit(1),
      "reading the last bar",
    ) as { date: string; open: number; high: number; low: number; close: number; volume: number }[];
    const r = rows[0];
    return r
      ? {
          date: r.date,
          o: Number(r.open),
          h: Number(r.high),
          l: Number(r.low),
          c: Number(r.close),
          v: Number(r.volume),
        }
      : null;
  },

  async upsertBars(ticker: string, bars: DailyBar[], source: string) {
    let written = 0;
    for (let i = 0; i < bars.length; i += PAGE) {
      const part = bars.slice(i, i + PAGE);
      check(
        await db()
          .from("daily_bars")
          .upsert(
            part.map((b) => ({
              ticker,
              date: b.date,
              open: b.o,
              high: b.h,
              low: b.l,
              close: b.c,
              volume: b.v,
              source,
            })),
            { onConflict: "ticker,date" },
          ),
        "saving daily bars",
      );
      written += part.length;
    }
    return written;
  },

  async startRun(job: string) {
    const rows = check(
      await db().from("data_runs").insert({ job }).select("id"),
      "starting a run",
    ) as { id: string }[];
    return rows[0]!.id;
  },

  async finishRun(
    id: string,
    status: RunStatus,
    rowsWritten: number,
    message: string,
    details: Record<string, unknown> = {},
  ) {
    check(
      await db()
        .from("data_runs")
        .update({
          status,
          rows_written: rowsWritten,
          message,
          details,
          finished_at: new Date().toISOString(),
        })
        .eq("id", id),
      "finishing a run",
    );
  },

  async saveIssues(runId: string, issues: QualityIssue[]) {
    for (let i = 0; i < issues.length; i += PAGE) {
      check(
        await db()
          .from("data_quality_issues")
          .insert(
            issues.slice(i, i + PAGE).map((x) => ({
              run_id: runId,
              ticker: x.ticker,
              date: x.date,
              kind: x.kind,
              severity: x.severity,
              detail: x.detail,
            })),
          ),
        "saving data-quality issues",
      );
    }
  },
};

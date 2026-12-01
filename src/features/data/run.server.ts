// Runs a Stage 1 job with the real provider and store. Called from the scheduled-job endpoint.
import { INDEX_FUNDS, SECTOR_FUNDS, STOCKS } from "@/features/market/universe";
import { alpacaProvider } from "./alpaca-provider.server";
import { buildUniverse, refreshPrices } from "./jobs";
import { MissingTablesError, supabaseStore } from "./store.server";
import type { Security } from "./types";

/** Always kept fresh: the app's own stock list, the index funds (benchmarks) and the sector funds. */
export const ALWAYS: Security[] = [...STOCKS, ...INDEX_FUNDS, ...SECTOR_FUNDS].map((l) => ({
  ticker: l.ticker,
  name: l.name,
  exchange: null,
  sector: l.sector === "ETF" ? null : l.sector,
}));

export type JobName = "refresh-prices" | "build-universe";

export async function runJob(job: JobName, now = new Date()) {
  try {
    if (job === "build-universe") {
      const r = await buildUniverse({ provider: alpacaProvider, store: supabaseStore, now });
      return {
        ok: r.status === "ok",
        job,
        message: r.message,
        asOf: r.asOf,
        members: r.members.length,
      };
    }
    // Start the universe automatically the first time, so nobody has to trigger it by hand.
    const universe = await supabaseStore.latestUniverse();
    let note = "";
    if (!universe.asOf || monthsBetween(universe.asOf, now) >= 1) {
      const u = await buildUniverse({ provider: alpacaProvider, store: supabaseStore, now });
      note = ` Universe: ${u.message}`;
    }
    const r = await refreshPrices({
      provider: alpacaProvider,
      store: supabaseStore,
      now,
      always: ALWAYS,
    });
    return {
      ok: r.status !== "failed",
      job,
      message: r.message + note,
      target: r.target,
      updated: r.updated.length,
      stillStale: r.stillStale,
    };
  } catch (e) {
    if (e instanceof MissingTablesError) return { ok: false, job, message: e.message };
    throw e;
  }
}

const monthsBetween = (date: string, now: Date) => {
  const d = new Date(`${date}T12:00:00Z`);
  return (
    (now.getUTCFullYear() - d.getUTCFullYear()) * 12 +
    now.getUTCMonth() -
    d.getUTCMonth() -
    (now.getUTCDate() < d.getUTCDate() ? 1 : 0)
  );
};

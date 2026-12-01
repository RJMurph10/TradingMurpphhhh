// Data-quality checks run on every batch of daily bars before it is stored.
// Errors mean the bar is unusable and is not stored; warnings are stored with the bar and logged,
// so the scores and Claude can say "this number may be wrong" instead of trusting it silently.

import { isTradingDay } from "@/features/market/session";
import type { DailyBar, QualityIssue } from "./types";

/** A one-day move bigger than this, with no split on record, is flagged for a human to check. */
export const BIG_JUMP = 0.4;

/** Trading days strictly between two dates (exchange holidays and weekends skipped). */
export function tradingDaysBetween(from: string, to: string): string[] {
  const out: string[] = [];
  const d = new Date(`${from}T12:00:00Z`);
  for (let i = 0; i < 4000; i++) {
    d.setUTCDate(d.getUTCDate() + 1);
    const s = d.toISOString().slice(0, 10);
    if (s >= to) break;
    if (isTradingDay(s)) out.push(s);
  }
  return out;
}

/**
 * Checks new bars for one ticker. `previous` is the last bar already stored, so a gap or jump
 * between old and new data is caught too. Returns the bars that are safe to store and the issues found.
 */
export function checkBars(
  ticker: string,
  bars: DailyBar[],
  previous: DailyBar | null,
): { good: DailyBar[]; issues: QualityIssue[] } {
  const issues: QualityIssue[] = [];
  const good: DailyBar[] = [];
  const seen = new Set<string>();
  const sorted = [...bars].sort((a, b) => a.date.localeCompare(b.date));
  let prior = previous;

  for (const b of sorted) {
    const issue = (
      kind: QualityIssue["kind"],
      severity: QualityIssue["severity"],
      detail: string,
    ) => issues.push({ ticker, date: b.date, kind, severity, detail });

    if (seen.has(b.date)) {
      issue(
        "duplicate-date",
        "error",
        "The provider sent this date twice; the second copy was skipped.",
      );
      continue;
    }
    seen.add(b.date);

    const prices = [b.o, b.h, b.l, b.c];
    if (prices.some((p) => !Number.isFinite(p) || p <= 0) || !Number.isFinite(b.v) || b.v < 0) {
      issue(
        "bad-price",
        "error",
        `Impossible values (open ${b.o}, high ${b.h}, low ${b.l}, close ${b.c}, volume ${b.v}); not stored.`,
      );
      continue;
    }
    if (b.h < b.l) {
      issue("high-below-low", "error", `High ${b.h} is below low ${b.l}; not stored.`);
      continue;
    }
    if (b.c > b.h * 1.0001 || b.c < b.l * 0.9999 || b.o > b.h * 1.0001 || b.o < b.l * 0.9999) {
      issue(
        "close-out-of-range",
        "warning",
        `Open or close falls outside the day's high–low range.`,
      );
    }
    if (b.v === 0 && isTradingDay(b.date)) {
      issue("zero-volume", "warning", "No shares traded on a trading day; the price may be stale.");
    }
    if (prior) {
      const missing = tradingDaysBetween(prior.date, b.date);
      if (missing.length) {
        issue(
          "missing-days",
          missing.length > 5 ? "error" : "warning",
          `${missing.length} trading day${missing.length > 1 ? "s" : ""} missing before this bar (${missing[0]}${missing.length > 1 ? ` to ${missing.at(-1)}` : ""}).`,
        );
      }
      const move = b.c / prior.c - 1;
      if (Math.abs(move) > BIG_JUMP) {
        issue(
          "big-jump",
          "warning",
          `Close moved ${(move * 100).toFixed(0)}% in one day (${prior.c} to ${b.c}). Check for an unadjusted split or a data error.`,
        );
      }
    }
    good.push(b);
    prior = b;
  }
  return { good, issues };
}

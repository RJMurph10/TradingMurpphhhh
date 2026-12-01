// How fresh a price is. The rule from the project brief: never treat an old or incomplete
// number as current without saying so. Every quote gets one of these labels.

import { etDate, isTradingDay, type Session } from "./session";

export type FreshnessStatus = "live" | "delayed" | "closed" | "stale" | "missing";

export type Freshness = {
  status: FreshnessStatus;
  /** Minutes since the latest trade, when there is one. */
  ageMinutes: number | null;
  /** The trading day the price belongs to ("YYYY-MM-DD"). */
  asOfDate: string | null;
  /** One plain sentence for the screen. */
  note: string;
};

/** Live trades older than this, while the market is trading, count as delayed. */
export const LIVE_MINUTES = 15;
/** Older than this, while the market is trading, the price is stale. */
export const STALE_MINUTES = 60;

/** The most recent trading day that has fully closed, on or before `date`'s previous day. */
export function previousTradingDay(date: string): string {
  const d = new Date(`${date}T12:00:00Z`);
  for (let i = 0; i < 10; i++) {
    d.setUTCDate(d.getUTCDate() - 1);
    const s = d.toISOString().slice(0, 10);
    if (isTradingDay(s)) return s;
  }
  return date;
}

/**
 * Labels a quote's price.
 * - While trading (pre-market, regular, after hours): judged by the age of the latest trade.
 * - While closed: the last official close is current if it is from the most recent trading day.
 */
export function freshnessOf(
  lastBarDate: string | null,
  lastTradeAt: string | null,
  session: Session,
  now: Date,
): Freshness {
  const today = etDate(now);
  if (!lastBarDate && !lastTradeAt) {
    return { status: "missing", ageMinutes: null, asOfDate: null, note: "No price data received." };
  }
  const ageMinutes = lastTradeAt
    ? Math.max(0, (now.getTime() - Date.parse(lastTradeAt)) / 60_000)
    : null;
  const trading = session === "pre" || session === "regular" || session === "post";

  if (trading) {
    if (ageMinutes == null) {
      return {
        status: "stale",
        ageMinutes,
        asOfDate: lastBarDate,
        note: "No trades yet in this session; showing the last close.",
      };
    }
    const mins = Math.round(ageMinutes);
    if (ageMinutes <= LIVE_MINUTES) {
      return { status: "live", ageMinutes, asOfDate: today, note: `Last trade ${mins} min ago.` };
    }
    if (ageMinutes <= STALE_MINUTES) {
      return {
        status: "delayed",
        ageMinutes,
        asOfDate: today,
        note: `Last trade ${mins} min ago; the price may lag.`,
      };
    }
    return {
      status: "stale",
      ageMinutes,
      asOfDate: lastTradeAt ? etDate(lastTradeAt) : lastBarDate,
      note: `No trade in over an hour (last ${mins} min ago). Treat this price as out of date.`,
    };
  }

  // Market closed: the expected latest close is today's (if today traded and has closed) or the previous trading day's.
  const expected =
    isTradingDay(today) && session === "closed" && now.getTime() > Date.parse(`${today}T12:00:00Z`)
      ? today
      : previousTradingDay(today);
  if (lastBarDate && lastBarDate >= expected) {
    return {
      status: "closed",
      ageMinutes,
      asOfDate: lastBarDate,
      note: `Market closed; official close from ${lastBarDate}.`,
    };
  }
  // Allow for the closing bar of a day that just ended not being published yet.
  if (lastBarDate && lastBarDate >= previousTradingDay(expected) && expected === today) {
    return {
      status: "closed",
      ageMinutes,
      asOfDate: lastBarDate,
      note: `Market closed; latest close on file is ${lastBarDate}.`,
    };
  }
  return {
    status: "stale",
    ageMinutes,
    asOfDate: lastBarDate,
    note: `Latest close on file is ${lastBarDate ?? "unknown"}, older than the last trading day (${expected}).`,
  };
}

export const FRESHNESS_LABEL: Record<FreshnessStatus, string> = {
  live: "Live",
  delayed: "Delayed",
  closed: "Last close",
  stale: "Stale",
  missing: "No data",
};

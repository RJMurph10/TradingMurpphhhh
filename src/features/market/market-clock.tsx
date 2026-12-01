// The "Market: Open / Pre-market / ..." badge, worked out from the clock in New York.
// It needs no market data, so it shows even before live prices are connected.
import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { CLOCK_LABEL, clockSession, etClock, nextClockChange, type ClockSession } from "./session";

/** The current time, refreshed every 30 seconds. Null until the page is running in the browser. */
export function useNow() {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const id = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(id);
  }, []);
  return now;
}

/** "Opens 9:30 AM ET", "Closes 4:00 PM ET" and so on. */
export function nextChangeText(now: Date) {
  const next = nextClockChange(now);
  if (!next) return "";
  const when = `${etClock(next.at, now)} ET`;
  const current = clockSession(now);
  if (next.to === "regular") return `Opens ${when}`;
  if (current === "regular") return `Closes ${when}`;
  return `${CLOCK_LABEL[next.to]} ${when}`;
}

export const sessionTone = (s: ClockSession) => `session-${s}`;

export function MarketClockBadge() {
  const now = useNow();
  if (!now) return null;
  const s = clockSession(now);
  return (
    <Link to="/market-hours" className={`market-badge ${sessionTone(s)}`} title={`${nextChangeText(now)}. Tap to learn what each session means.`}>
      <span className="market-badge-dot" />
      <span className="market-badge-prefix">Market:</span> {CLOCK_LABEL[s]}
    </Link>
  );
}

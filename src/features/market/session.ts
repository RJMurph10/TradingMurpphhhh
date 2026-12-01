// When the US stock market is open, in New York time.
//   Pre-market   4:00 AM – 9:30 AM
//   Regular      9:30 AM – 4:00 PM  (1:00 PM on early-close days)
//   After hours  4:00 PM – 8:00 PM  (1:00 PM – 5:00 PM on early-close days)
//   Closed       overnight, weekends and exchange holidays

export type Session = "pre" | "regular" | "post" | "closed";

export const SESSION_LABEL: Record<Session, string> = {
  pre: "Pre-market",
  regular: "Market open",
  post: "After hours",
  closed: "Market closed",
};

/** NYSE full-day holidays. Update once a year from nyse.com/markets/hours-calendars. */
export const HOLIDAY_NAMES: Record<string, string> = {
  "2026-01-01": "New Year's Day", "2026-01-19": "Martin Luther King Jr. Day", "2026-02-16": "Presidents' Day",
  "2026-04-03": "Good Friday", "2026-05-25": "Memorial Day", "2026-06-19": "Juneteenth",
  "2026-07-03": "Independence Day (observed)", "2026-09-07": "Labor Day", "2026-11-26": "Thanksgiving",
  "2026-12-25": "Christmas",
  "2027-01-01": "New Year's Day", "2027-01-18": "Martin Luther King Jr. Day", "2027-02-15": "Presidents' Day",
  "2027-03-26": "Good Friday", "2027-05-31": "Memorial Day", "2027-06-18": "Juneteenth (observed)",
  "2027-07-05": "Independence Day (observed)", "2027-09-06": "Labor Day", "2027-11-25": "Thanksgiving",
  "2027-12-24": "Christmas (observed)",
  "2028-01-17": "Martin Luther King Jr. Day", "2028-02-21": "Presidents' Day", "2028-04-14": "Good Friday",
  "2028-05-29": "Memorial Day", "2028-06-19": "Juneteenth", "2028-07-04": "Independence Day",
  "2028-09-04": "Labor Day", "2028-11-23": "Thanksgiving", "2028-12-25": "Christmas",
};
const HOLIDAYS = new Set(Object.keys(HOLIDAY_NAMES));
/** Days the regular session ends at 1:00 PM. */
export const EARLY_CLOSE_DAYS = ["2026-11-27", "2026-12-24", "2027-11-26", "2028-07-03", "2028-11-24"];
const EARLY_CLOSE = new Set(EARLY_CLOSE_DAYS);

const etParts = (d: Date) => {
  const p: Record<string, string> = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      weekday: "short",
      hourCycle: "h23",
    })
      .formatToParts(d)
      .map((x) => [x.type, x.value]),
  );
  return {
    date: `${p["year"]}-${p["month"]}-${p["day"]}`,
    minutes: (Number(p["hour"]) % 24) * 60 + Number(p["minute"]),
  };
};

/** "YYYY-MM-DD" in New York for an instant. */
export const etDate = (d: Date | string) => etParts(new Date(d)).date;

export const isTradingDay = (date: string) => {
  const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
  return weekday !== 0 && weekday !== 6 && !HOLIDAYS.has(date);
};

/** Minutes after midnight ET when the regular session closes on a trading day. */
export const isEarlyClose = (date: string) => EARLY_CLOSE.has(date);

export const closeMinutes = (date: string) => (EARLY_CLOSE.has(date) ? 13 * 60 : 16 * 60);

export function marketSession(now: Date = new Date()): Session {
  const { date, minutes } = etParts(now);
  if (!isTradingDay(date)) return "closed";
  const close = closeMinutes(date);
  if (minutes < 4 * 60) return "closed";
  if (minutes < 9 * 60 + 30) return "pre";
  if (minutes < close) return "regular";
  if (minutes < close + 4 * 60) return "post";
  return "closed";
}

/** The instant a trading day's regular session closed, as epoch milliseconds. */
export function closeInstant(date: string) {
  const mins = closeMinutes(date);
  // New York is UTC-5 or UTC-4; try both and keep the one that reads back as the right ET time.
  for (const offset of [4, 5]) {
    const t = Date.UTC(
      Number(date.slice(0, 4)),
      Number(date.slice(5, 7)) - 1,
      Number(date.slice(8, 10)),
      Math.floor(mins / 60) + offset,
      mins % 60,
    );
    const p = etParts(new Date(t));
    if (p.date === date && p.minutes === mins) return t;
  }
  return Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)), 21);
}

/** True when an instant falls in the regular session of its day. */
export function inRegularHours(iso: string) {
  const { date, minutes } = etParts(new Date(iso));
  return isTradingDay(date) && minutes >= 9 * 60 + 30 && minutes < closeMinutes(date);
}

// ---------------------------------------------------------------------------
// The status badge. Same hours as above, plus the overnight session that many
// brokers (Robinhood, Schwab, Interactive Brokers) now offer: 8 PM – 4 AM ET,
// Sunday night through Thursday night, bridging one trading day to the next.
// The live prices in this app come from IEX, which does not trade overnight, so
// marketSession() above still calls overnight "closed" for the data code.

export type ClockSession = Session | "overnight";

export const CLOCK_LABEL: Record<ClockSession, string> = {
  pre: "Pre-market",
  regular: "Open",
  post: "After-hours",
  overnight: "Overnight",
  closed: "Closed",
};

const addDays = (date: string, n: number) => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

export function clockSession(now: Date = new Date()): ClockSession {
  const { date, minutes } = etParts(now);
  const s = marketSession(now);
  if (s !== "closed") return s;
  if (minutes < 4 * 60 && isTradingDay(date)) return "overnight";
  if (minutes >= 20 * 60 && isTradingDay(addDays(date, 1))) return "overnight";
  return "closed";
}

/** When the badge next changes, and to what. Every boundary falls on the hour or half hour. */
export function nextClockChange(now: Date = new Date()): { at: Date; to: ClockSession } | null {
  const current = clockSession(now);
  const step = 30 * 60 * 1000;
  let t = Math.floor(now.getTime() / step) * step + step;
  for (let i = 0; i < 48 * 8; i++, t += step) {
    const to = clockSession(new Date(t));
    if (to !== current) return { at: new Date(t), to };
  }
  return null;
}

/** "9:30 AM" or "Mon 9:30 AM" (when not today), in New York time. */
export function etClock(at: Date, now: Date = new Date()) {
  const time = at.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" });
  if (etDate(at) === etDate(now)) return time;
  const day = at.toLocaleDateString("en-US", { weekday: "short", timeZone: "America/New_York" });
  return `${day} ${time}`;
}

/** Upcoming full-day closures and early closes, from today on. */
export function upcomingClosures(now: Date = new Date(), count = 6) {
  const today = etDate(now);
  return [
    ...Object.entries(HOLIDAY_NAMES).map(([date, name]) => ({ date, name, early: false })),
    ...EARLY_CLOSE_DAYS.map((date) => ({ date, name: "Closes early at 1 PM", early: true })),
  ]
    .filter((h) => h.date >= today)
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, count);
}

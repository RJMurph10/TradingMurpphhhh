import { createFileRoute } from "@tanstack/react-router";
import { Heading, Panel } from "@/features/market/ui";
import { pageHead } from "@/features/market/metadata";
import { nextChangeText, sessionTone, useNow } from "@/features/market/market-clock";
import { CLOCK_LABEL, clockSession, upcomingClosures, type ClockSession } from "@/features/market/session";

export const Route = createFileRoute("/market-hours")({
  head: () =>
    pageHead(
      "Market hours",
      "When you can trade US stocks, in plain language: pre-market, the regular session, after-hours, overnight, weekends and holidays.",
    ),
  component: MarketHours,
});

const SESSIONS: { key: ClockSession; hours: string; what: string; who: string; watch: string }[] = [
  {
    key: "pre",
    hours: "4:00 AM – 9:30 AM ET, weekdays",
    what: "Early trading before the opening bell. Prices react to overnight news, earnings released before the open, and what happened in Europe and Asia.",
    who: "Fewer buyers and sellers than later in the day, mostly professionals and people reacting to news.",
    watch: "Prices can jump around and the gap between the buy and sell price (the spread) is wider. Most brokers only accept limit orders here.",
  },
  {
    key: "regular",
    hours: "9:30 AM – 4:00 PM ET, weekdays",
    what: "The main session, when the New York Stock Exchange and Nasdaq are fully open. This is what people mean by \"the market is open.\"",
    who: "Almost everyone: big funds, banks, apps like Robinhood, and you.",
    watch: "The most trading and the tightest prices. The official daily close at 4:00 PM is the price most charts and news use.",
  },
  {
    key: "post",
    hours: "4:00 PM – 8:00 PM ET, weekdays",
    what: "Trading after the closing bell. Many companies release earnings right at 4 PM, so this is often when the big earnings moves start.",
    who: "Fewer traders again, much like pre-market.",
    watch: "Moves can be large on thin trading and sometimes reverse by the next morning. Limit orders only at most brokers.",
  },
  {
    key: "overnight",
    hours: "8:00 PM – 4:00 AM ET, Sunday night to Friday morning",
    what: "The newest session. Some brokers (Robinhood, Schwab, Interactive Brokers and others) now let you trade popular stocks through the night, so the market is open about 24 hours on weekdays.",
    who: "A small crowd, often traders in Asia and night owls. Only certain stocks are offered, and not every broker has it.",
    watch: "The thinnest session of all, so prices can swing the most and orders may not fill. This app's live prices pause overnight and pick up again at 4 AM.",
  },
  {
    key: "closed",
    hours: "Friday 8 PM – Sunday 8 PM ET, and holidays",
    what: "No stock trading at all. You can still place orders in most apps, but they wait until the next session opens.",
    who: "Nobody trading stocks. News still happens, which is why Monday mornings can open with a jump (a \"gap\").",
    watch: "Crypto is different: it trades 24 hours a day, 7 days a week, including weekends and holidays.",
  },
];

const dayLabel = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

function MarketHours() {
  const now = useNow();
  const current = now ? clockSession(now) : null;
  const closures = upcomingClosures(now ?? new Date());
  return (
    <>
      <Heading title="Market hours" description="Is the stock market open right now? Here is what each part of the trading day means. All times are New York (Eastern) time." />
      {now && current && (
        <div className={`session-now ${sessionTone(current)}`}>
          <span className="session-dot" />
          <strong>Market: {CLOCK_LABEL[current]}</strong>
          <span className="text-muted-foreground text-xs">
            {now.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" })} ET · {nextChangeText(now)}
          </span>
          <p>{SESSIONS.find((s) => s.key === current)?.what}</p>
        </div>
      )}
      <div className="session-grid">
        {SESSIONS.map((s) => (
          <section key={s.key} className={`session-card ${sessionTone(s.key)}`} aria-current={s.key === current}>
            <h3>
              <span className="session-dot" />
              {CLOCK_LABEL[s.key]}
              {s.key === "regular" && " (regular session)"}
            </h3>
            <div className="session-hours">{s.hours}</div>
            <p>{s.what}</p>
            <p><b>Who's trading:</b> {s.who}</p>
            <p><b>Watch out:</b> {s.watch}</p>
          </section>
        ))}
      </div>
      <div className="lower-grid">
        <Panel title="So, is the market open 24 hours now?">
          <div className="lesson-body">
            <p>
              <b>Almost, on weekdays, at some brokers.</b> The big exchanges still run their main session from 9:30 AM to 4:00 PM ET.
              Around that, brokers offer pre-market and after-hours trading, and a growing number now fill the gap overnight, so you
              can trade from Sunday 8 PM to Friday 8 PM without a break. Nasdaq and the NYSE are both working toward 24-hour trading of their own.
            </p>
            <p>
              <b>Weekends and holidays are still closed.</b> Stocks do not trade from Friday night until Sunday night, or on the
              exchange holidays listed here.
            </p>
            <p>
              <b>Why it matters for a beginner:</b> outside 9:30–4:00 there are far fewer people trading. That means wider spreads,
              bigger price swings and orders that may not fill. A sensible habit: use limit orders (you set the most you'll pay or the
              least you'll accept) and treat early and late price moves as a hint, not a sure thing.
            </p>
            <p>
              If you know sports betting: the regular session is like the main betting window right before kickoff, when the lines are
              sharpest. Pre-market and overnight are like early lines, softer and more likely to move.
            </p>
          </div>
        </Panel>
        <Panel title="Upcoming holidays and early closes">
          <div className="lesson-body">
            <ul className="closure-list">
              {closures.map((c) => (
                <li key={c.date}>
                  <span className={c.early ? "text-warning" : undefined}>{c.name}</span>
                  <span>{dayLabel(c.date)}</span>
                </li>
              ))}
            </ul>
            <p className="mt-3">
              On early-close days the regular session ends at 1:00 PM ET and after-hours runs until 5:00 PM. The night before a holiday
              there is no overnight session.
            </p>
          </div>
        </Panel>
      </div>
    </>
  );
}

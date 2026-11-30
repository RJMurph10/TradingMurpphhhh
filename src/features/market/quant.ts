// Research math on real daily closes: indicators, simple models, the signal score and backtests.
import type { PricePoint, Quote } from "./quotes";
import { isEarlyClose, type Session } from "./session";
import { macd as macdOf, relativeReturn, rsiWilder, trailingReturn, trendStrength } from "./indicators";
import { freshnessOf, type Freshness } from "./freshness";

export const mean = (a: number[]) => (a.length ? a.reduce((s, n) => s + n, 0) / a.length : 0);

export function indicators(history: PricePoint[]) {
  const prices = history.map((p) => p.price);
  const last = prices.at(-1) ?? 0;
  const returns = prices.slice(1).map((p, i) => p / (prices[i] ?? p) - 1);
  const avg = mean(returns);
  const vol = Math.sqrt(mean(returns.map((r) => (r - avg) ** 2))) * Math.sqrt(252);
  const changes = prices
    .slice(-15)
    .slice(1)
    .map((p, i) => p - (prices.slice(-15)[i] ?? p));
  const ma = (n: number) => mean(prices.slice(-n));
  const std = Math.sqrt(mean(prices.slice(-20).map((p) => (p - ma(20)) ** 2)));
  const m = macdOf(prices);
  return {
    last,
    /** How many daily closes the numbers below are based on. A moving average needs at least its length. */
    sessions: prices.length,
    ma20: ma(20),
    ma50: ma(50),
    ma100: ma(100),
    ma200: ma(200),
    /** Standard 14-day RSI with Wilder's smoothing; 50 when there isn't enough history. */
    rsi: rsiWilder(prices) ?? 50,
    /** Standard MACD (12, 26, 9) from exponential averages; 0 when there isn't enough history. */
    macd: m?.macd ?? 0,
    macdSignal: m?.signal ?? 0,
    macdHistogram: m?.histogram ?? 0,
    upper: ma(20) + 2 * std,
    lower: ma(20) - 2 * std,
    volatility: vol * 100,
    sharpe: vol ? (avg * 252) / vol : 0,
    atr: mean(changes.map(Math.abs)),
  };
}

export type ModelResult = {
  name: string;
  direction: number;
  expected: number | null;
  note: string;
  available: boolean;
};

export function models(h: PricePoint[]): ModelResult[] {
  const x = indicators(h);
  const last = h.at(-1)?.price ?? 1;
  const prev = h.at(-21)?.price ?? last;
  const momentum = (last / prev - 1) * 100;
  const trend = x.ma50 ? (last / x.ma50 - 1) * 100 : 0;
  return [
    { name: "Momentum", direction: Math.sign(momentum), expected: momentum / 4, note: "20-session price momentum", available: true },
    { name: "Mean reversion", direction: Math.sign(x.ma20 - last), expected: (x.ma20 / last - 1) * 100, note: "Distance from the 20-session average", available: true },
    { name: "Trend following", direction: Math.sign(trend), expected: trend / 3, note: "Price relative to the 50-session average", available: true },
    { name: "Volatility", direction: 0, expected: null, note: `Annualized volatility: ${x.volatility.toFixed(1)}% · nondirectional`, available: true },
    { name: "Statistical regression", direction: Math.sign(momentum), expected: momentum / 5, note: "Simple linear momentum proxy; not a fitted model", available: true },
    { name: "Machine learning", direction: 0, expected: null, note: "Not available. Requires training data and out-of-sample validation.", available: false },
  ];
}

export function composite(results: ModelResult[], weights: number[]) {
  const active = results
    .map((r, i) => ({ r, w: weights[i] ?? 0 }))
    .filter(({ r }) => r.available && r.expected !== null);
  const total = active.reduce((s, { w }) => s + w, 0);
  if (!total) return { direction: "Neutral", expected: 0 };
  const score = active.reduce((s, { r, w }) => s + r.direction * w, 0) / total;
  return {
    direction: score > 0.2 ? "Bullish" : score < -0.2 ? "Bearish" : "Neutral",
    expected: active.reduce((s, { r, w }) => s + (r.expected ?? 0) * w, 0) / total,
  };
}

export type Scored = Quote & {
  momentum: number;
  relativeStrength: number;
  volumeAnomaly: number;
  volatility: number;
  rsi: number;
  ma20: number;
  score: number;
  explanation: string;
  /** The last 30 closes, for sparklines. */
  spark: number[];
  high52: number;
  low52: number;
  /** Returns over about 1, 3 and 6 months (21, 63, 126 sessions); null without enough history. */
  returns: { m1: number | null; m3: number | null; m6: number | null };
  /** The same returns minus SPY's over the same sessions, in percentage points. */
  vsMarket: { m1: number | null; m3: number | null; m6: number | null };
  ma50: number | null;
  ma200: number | null;
  /** -100 (steady fall) to 100 (steady climb) over about 3 months; near 0 is choppy. */
  trend: number | null;
  /** How current the price is (live, delayed, last close, stale). */
  freshness: Freshness;
};

const momentumOf = (h: PricePoint[]) => {
  const last = h.at(-1)?.price;
  const prior = h.at(-21)?.price;
  return last && prior ? (last / prior - 1) * 100 : 0;
};

/** Scores a stock 0–100 from momentum, strength versus SPY, unusual volume, trend and volatility. */
export function scoreStock(
  quote: Quote,
  h: PricePoint[],
  benchmark: PricePoint[],
  context?: { session: Session; now: Date; lastBarDate: string | null },
): Scored {
  const x = indicators(h);
  const momentum = momentumOf(h);
  const relativeStrength = momentum - momentumOf(benchmark);
  // Compare the last full trading day's volume with the 20 full days before it. Today's unfinished
  // day and half-day sessions (like the day after Thanksgiving) would always look unusually quiet.
  const full = h.filter((p) => !p.partial && !isEarlyClose(p.date));
  const lastVolume = full.at(-1)?.volume ?? 0;
  const averageVolume = mean(full.slice(-21, -1).map((p) => p.volume));
  const volumeAnomaly = averageVolume ? (lastVolume / averageVolume - 1) * 100 : 0;
  const trendPoints = (x.last > x.ma20 ? 5 : -5) + (x.last > x.ma50 ? 5 : -5);
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  const score = clamp(
    Math.round(
      50 +
        clamp(momentum * 2, -20, 20) +
        clamp(relativeStrength, -15, 15) +
        clamp(volumeAnomaly / 5, -10, 10) +
        trendPoints -
        clamp((x.volatility - 25) / 5, 0, 10),
    ),
    0,
    100,
  );
  const explanation = `${momentum >= 0 ? "Positive" : "Negative"} 20-session momentum of ${momentum.toFixed(1)}%, ${relativeStrength >= 0 ? "outperforming" : "underperforming"} SPY (the S&P 500 fund) by ${Math.abs(relativeStrength).toFixed(1)} points. Volume is ${Math.abs(volumeAnomaly).toFixed(0)}% ${volumeAnomaly >= 0 ? "above" : "below"} its 20-session average; price is ${x.last > x.ma20 ? "above" : "below"} the 20-session average.`;
  const year = h.slice(-252).map((p) => p.price);
  const closes = h.map((p) => p.price);
  const bench = benchmark.map((p) => p.price);
  const ret = (n: number) => trailingReturn(closes, n);
  const rel = (n: number) => relativeReturn(closes, bench, n);
  const session = context?.session ?? "closed";
  const now = context?.now ?? new Date();
  const lastBarDate = context?.lastBarDate ?? h.filter((p) => !p.partial).at(-1)?.date ?? null;
  return {
    ...quote,
    momentum,
    relativeStrength,
    volumeAnomaly,
    volatility: x.volatility,
    rsi: x.rsi,
    ma20: x.ma20,
    score,
    explanation,
    spark: h.slice(-30).map((p) => p.price),
    high52: year.length ? Math.max(...year) : quote.price,
    low52: year.length ? Math.min(...year) : quote.price,
    returns: { m1: ret(21), m3: ret(63), m6: ret(126) },
    vsMarket: { m1: rel(21), m3: rel(63), m6: rel(126) },
    ma50: closes.length >= 50 ? x.ma50 : null,
    ma200: closes.length >= 200 ? x.ma200 : null,
    trend: trendStrength(closes),
    freshness: freshnessOf(lastBarDate, quote.lastTradeAt, session, now),
  };
}

export type BacktestOptions = {
  ticker: string;
  strategy: string;
  capital: number;
  allocation: number;
  cost: number;
  slippage: number;
  fast: number;
  slow: number;
  start: string;
  end: string;
};

export function backtest(o: BacktestOptions, history: PricePoint[]) {
  if (o.capital <= 0 || o.allocation <= 0 || o.allocation > 100 || o.fast >= o.slow || o.start >= o.end)
    throw new Error("Check capital, position sizing, dates, and moving-average periods.");
  const h = history.filter((p) => p.date >= o.start && p.date <= o.end);
  if (h.length < o.slow + 2) throw new Error("Select a period with enough sessions for the slow average.");
  let cash = o.capital,
    shares = 0,
    entry = 0,
    trades = 0,
    wins = 0,
    grossProfit = 0,
    grossLoss = 0,
    peak = o.capital,
    maxDrawdown = 0;
  const initial = h[0]?.price ?? 1;
  const curve = h.map((p, i) => {
    if (i >= o.slow) {
      const x = indicators(h.slice(0, i));
      const prior = h.slice(0, i).map((v) => v.price);
      const buy =
        o.strategy === "RSI mean reversion" ? x.rsi < 35 : mean(prior.slice(-o.fast)) > mean(prior.slice(-o.slow));
      const sell = o.strategy === "RSI mean reversion" ? x.rsi > 65 : !buy;
      // All signals use prior closes; orders fill on the next close, including costs.
      if (buy && !shares) {
        const fill = p.price * (1 + o.slippage / 100);
        const budget = Math.max(0, (cash * o.allocation) / 100 - o.cost);
        shares = budget / fill;
        entry = budget + o.cost;
        cash -= entry;
      } else if (sell && shares) {
        const proceeds = shares * p.price * (1 - o.slippage / 100) - o.cost;
        const pnl = proceeds - entry;
        cash += proceeds;
        shares = 0;
        trades++;
        if (pnl > 0) {
          wins++;
          grossProfit += pnl;
        } else grossLoss -= pnl;
      }
    }
    const price = cash + shares * p.price;
    peak = Math.max(peak, price);
    maxDrawdown = Math.max(maxDrawdown, ((peak - price) / peak) * 100);
    return { ...p, price, benchmark: (o.capital * p.price) / initial };
  });
  const end = curve.at(-1)?.price ?? o.capital;
  const stats = indicators(curve);
  return {
    curve,
    totalReturn: (end / o.capital - 1) * 100,
    annualized: ((end / o.capital) ** (252 / h.length) - 1) * 100,
    maxDrawdown,
    sharpe: stats.sharpe,
    winRate: trades ? (wins / trades) * 100 : 0,
    profitFactor: grossLoss ? grossProfit / grossLoss : null,
    trades,
    benchmark: ((h.at(-1)?.price ?? initial) / initial - 1) * 100,
  };
}

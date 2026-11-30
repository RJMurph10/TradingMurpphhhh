// Standard technical indicators on daily closes, written to match the textbook definitions
// (and the numbers charting sites show). Pure functions: no network, easy to test.
//
// Each function returns null when there isn't enough history to compute the value honestly,
// instead of quietly averaging fewer days.

/** Simple moving average of the last `n` values. */
export function sma(values: number[], n: number): number | null {
  if (n <= 0 || values.length < n) return null;
  let sum = 0;
  for (let i = values.length - n; i < values.length; i++) sum += values[i]!;
  return sum / n;
}

/**
 * Exponential moving average series. Seeded with the simple average of the first `n` values,
 * then each day moves 2 / (n + 1) of the way toward the new value. Entries before day `n` are null.
 */
export function emaSeries(values: number[], n: number): (number | null)[] {
  const out: (number | null)[] = values.map(() => null);
  if (n <= 0 || values.length < n) return out;
  const k = 2 / (n + 1);
  let ema = values.slice(0, n).reduce((s, v) => s + v, 0) / n;
  out[n - 1] = ema;
  for (let i = n; i < values.length; i++) {
    ema = values[i]! * k + ema * (1 - k);
    out[i] = ema;
  }
  return out;
}

/**
 * Relative Strength Index with Wilder's smoothing (the standard 14-day RSI).
 * Above 70 is usually read as "rose fast", below 30 as "fell fast".
 */
export function rsiWilder(closes: number[], n = 14): number | null {
  if (closes.length < n + 1) return null;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= n; i++) {
    const c = closes[i]! - closes[i - 1]!;
    if (c > 0) gain += c;
    else loss -= c;
  }
  gain /= n;
  loss /= n;
  for (let i = n + 1; i < closes.length; i++) {
    const c = closes[i]! - closes[i - 1]!;
    gain = (gain * (n - 1) + Math.max(c, 0)) / n;
    loss = (loss * (n - 1) + Math.max(-c, 0)) / n;
  }
  if (loss === 0) return gain === 0 ? 50 : 100;
  return 100 - 100 / (1 + gain / loss);
}

export type Macd = { macd: number; signal: number; histogram: number };

/**
 * MACD (12, 26, 9): the 12-day EMA minus the 26-day EMA, its 9-day EMA as the signal line,
 * and the gap between them as the histogram. MACD above its signal line means momentum is improving.
 */
export function macd(closes: number[], fast = 12, slow = 26, signalN = 9): Macd | null {
  const f = emaSeries(closes, fast);
  const s = emaSeries(closes, slow);
  const line: number[] = [];
  for (let i = 0; i < closes.length; i++) {
    const a = f[i];
    const b = s[i];
    if (a != null && b != null) line.push(a - b);
  }
  const sig = emaSeries(line, signalN).at(-1);
  const last = line.at(-1);
  if (sig == null || last == null) return null;
  return { macd: last, signal: sig, histogram: last - sig };
}

/** Percent return over the last `sessions` trading days (21 ≈ 1 month, 63 ≈ 3 months, 126 ≈ 6 months). */
export function trailingReturn(closes: number[], sessions: number): number | null {
  if (closes.length < sessions + 1) return null;
  const now = closes.at(-1)!;
  const then = closes.at(-1 - sessions)!;
  return then > 0 ? (now / then - 1) * 100 : null;
}

/**
 * Trend strength over the last `n` sessions, from -100 to 100: how steadily price has climbed
 * (positive) or fallen (negative). It is the fit (R², 0 to 1) of a straight line through the
 * log prices, signed by the line's direction. A choppy sideways stock scores near 0.
 */
export function trendStrength(closes: number[], n = 63): number | null {
  if (closes.length < n || n < 3) return null;
  const y = closes.slice(-n).map((c) => Math.log(c));
  const xMean = (n - 1) / 2;
  const yMean = y.reduce((s, v) => s + v, 0) / n;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (i - xMean) * (y[i]! - yMean);
    sxx += (i - xMean) ** 2;
    syy += (y[i]! - yMean) ** 2;
  }
  if (!syy) return 0;
  const r2 = (sxy * sxy) / (sxx * syy);
  return Math.sign(sxy) * r2 * 100;
}

/** Return of a stock minus the benchmark's return over the same sessions, in percentage points. */
export function relativeReturn(
  closes: number[],
  benchmark: number[],
  sessions: number,
): number | null {
  const a = trailingReturn(closes, sessions);
  const b = trailingReturn(benchmark, sessions);
  return a == null || b == null ? null : a - b;
}

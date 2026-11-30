// Cryptocurrencies: digital money that trades on online exchanges every minute of every day.
// There is no opening bell, no weekend and no holiday, so prices here keep moving around the clock.
// Pure helpers only (no network), so they run the same on the server and in tests.

export type Coin = { symbol: string; pair: string; name: string; about: string };

/** The coins the app follows, priced in US dollars. Alpaca's free crypto data covers all of them. */
export const COINS: Coin[] = [
  {
    symbol: "BTC",
    pair: "BTC/USD",
    name: "Bitcoin",
    about: "The first and largest cryptocurrency, often called digital gold.",
  },
  {
    symbol: "ETH",
    pair: "ETH/USD",
    name: "Ethereum",
    about: "Runs apps and other tokens on its network; the second largest.",
  },
  {
    symbol: "SOL",
    pair: "SOL/USD",
    name: "Solana",
    about: "A fast, low-fee network popular for apps and trading.",
  },
  {
    symbol: "XRP",
    pair: "XRP/USD",
    name: "XRP",
    about: "Built for moving money between banks and across borders.",
  },
  {
    symbol: "DOGE",
    pair: "DOGE/USD",
    name: "Dogecoin",
    about: "Started as a joke in 2013; moves a lot on social media buzz.",
  },
  {
    symbol: "LTC",
    pair: "LTC/USD",
    name: "Litecoin",
    about: "One of the oldest coins, a lighter, faster cousin of Bitcoin.",
  },
  {
    symbol: "AVAX",
    pair: "AVAX/USD",
    name: "Avalanche",
    about: "A network for apps, competing with Ethereum and Solana.",
  },
  {
    symbol: "LINK",
    pair: "LINK/USD",
    name: "Chainlink",
    about: "Feeds real-world data, like prices, into crypto apps.",
  },
];

/** The ticker tape leads with these, so it keeps moving when the stock market is closed. */
export const TAPE_COINS = ["BTC/USD", "ETH/USD", "SOL/USD"];

const byPair = new Map(COINS.map((c) => [c.pair, c]));
export const coinOf = (pair: string) => byPair.get(pair.toUpperCase());
export const isCoinPair = (s: string) => byPair.has(s.toUpperCase());

/** One price bar. `t` is when the bar starts (ISO), `v` is volume in coins (not dollars). */
export type CryptoBar = { t: string; o: number; h: number; l: number; c: number; v: number };
export type CryptoTrade = { p: number; t: string };

export type CryptoQuote = Coin & {
  /** The latest trade price. */
  price: number;
  /** Price 24 hours ago. Crypto has no "previous close", so changes are measured over the last 24 hours. */
  price24hAgo: number;
  /** Percent change over the last 24 hours. */
  change: number;
  high24h: number;
  low24h: number;
  /** Dollar value traded over the last 24 hours on Alpaca's venue (a slice of the whole market). */
  volume24hUsd: number;
  /** Hourly closes over the last 7 days, for the little trend line. */
  spark: number[];
  /** Percent change over the last 7 days. */
  change7d: number | null;
  lastTradeAt: string | null;
};

const HOUR = 3_600_000;

/**
 * Turns hourly bars (about a week of them) and the latest trade into the numbers shown on screen.
 * Returns null when there is no price at all.
 */
export function summarizeCoin(
  coin: Coin,
  hourly: CryptoBar[],
  trade: CryptoTrade | null,
  now: Date,
): CryptoQuote | null {
  const bars = [...hourly].sort((a, b) => a.t.localeCompare(b.t));
  const lastBar = bars.at(-1);
  const price = trade?.p ?? lastBar?.c;
  if (price === undefined) return null;
  const dayAgo = now.getTime() - 24 * HOUR;
  // The last bar that had finished by 24 hours ago (a bar finishes an hour after it starts).
  const before = bars.filter((b) => Date.parse(b.t) + HOUR <= dayAgo).at(-1);
  const recent = bars.filter((b) => Date.parse(b.t) + HOUR > dayAgo);
  const price24hAgo = before?.c ?? recent[0]?.o ?? price;
  const first = bars[0];
  return {
    ...coin,
    price,
    price24hAgo,
    change: (price / price24hAgo - 1) * 100,
    high24h: Math.max(price, ...recent.map((b) => b.h)),
    low24h: Math.min(price, ...recent.map((b) => b.l)),
    volume24hUsd: recent.reduce((sum, b) => sum + b.v * b.c, 0),
    spark: [...bars.map((b) => b.c), price],
    change7d: first ? (price / first.o - 1) * 100 : null,
    lastTradeAt: trade?.t ?? lastBar?.t ?? null,
  };
}

/** Prices from $90,000 down to $0.00001: enough decimals to see a coin move, never a wall of digits. */
export function coinPrice(n: number) {
  const digits = n >= 1000 ? 2 : n >= 1 ? 3 : n >= 0.01 ? 4 : 6;
  return n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: digits });
}

/** 1234567 → "$1.23M" */
export function usdCompact(n: number) {
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  return `$${Math.round(n)}`;
}

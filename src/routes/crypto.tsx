import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { Bitcoin, Clock3, Moon } from "lucide-react";
import { etTime, percent } from "@/features/market/format";
import { coinPrice, usdCompact, type CryptoQuote } from "@/features/market/crypto";
import { useCrypto, useCryptoChart } from "@/features/market/live";
import {
  Change,
  Heading,
  LiveGate,
  Panel,
  PriceChart,
  Segments,
  Sparkline,
} from "@/features/market/ui";
import { pageHead } from "@/features/market/metadata";
import { StockCell, StockLogo } from "@/features/market/logo";

export const Route = createFileRoute("/crypto")({
  head: () =>
    pageHead(
      "Crypto",
      "Live Bitcoin, Ethereum and other major cryptocurrency prices, updating around the clock, with a plain-language guide to how crypto differs from stocks.",
    ),
  component: CryptoPage,
});

type Range = "1D" | "1W" | "1M";

/** "ALWAYS OPEN · 24/7 · 3:12 AM ET": crypto's answer to the stock market's open/closed badge. */
function AlwaysOpen({ asOf }: { asOf: string | undefined }) {
  return (
    <span
      className="live-label"
      title="Crypto trades every minute of every day. Prices refresh every 10 seconds."
    >
      <span className="status-dot" />
      CRYPTO: ALWAYS OPEN · 24/7{asOf ? ` · ${etTime(asOf)}` : ""}
    </span>
  );
}

function CryptoPage() {
  const crypto = useCrypto();
  return (
    <>
      <Heading
        title="Crypto"
        description="Live prices for major cryptocurrencies, day and night, weekends and holidays included."
      >
        <AlwaysOpen asOf={crypto.data?.ok ? crypto.data.asOf : undefined} />
      </Heading>
      <Primer />
      <LiveGate result={crypto.data} loading={crypto.isLoading}>
        {(coins) => <CryptoBody coins={coins} />}
      </LiveGate>
      <HoursCompared />
    </>
  );
}

function Primer() {
  return (
    <Panel
      title="New to crypto? The 30-second version"
      action={<Bitcoin className="size-4 text-muted-foreground" />}
    >
      <div className="panel-body crypto-primer">
        <div>
          <h3>What it is</h3>
          <p>
            A cryptocurrency is digital money that isn't issued by a government or a company. Owning
            a Bitcoin isn't owning part of a business the way a share of Apple is; it's owning the
            coin itself, and its price is simply whatever buyers and sellers agree on right now.
          </p>
        </div>
        <div>
          <h3>Why it never closes</h3>
          <p>
            The stock market is run by exchanges in New York with opening and closing bells. Crypto
            trades on many online exchanges around the world with no central schedule, so somebody,
            somewhere, is always buying or selling. There's no opening price, no closing price, no
            weekend and no holiday.
          </p>
        </div>
        <div>
          <h3>How to read this page</h3>
          <p>
            With no "yesterday's close", changes are measured over the{" "}
            <strong>last 24 hours</strong>. Expect bigger swings than stocks: a 5% day is ordinary
            for many coins. Prices here are real; any trading in this app is paper trading only.
          </p>
        </div>
      </div>
    </Panel>
  );
}

function CryptoBody({ coins }: { coins: CryptoQuote[] }) {
  const [pair, setPair] = useState("BTC/USD");
  const [range, setRange] = useState<Range>("1D");
  const coin = coins.find((c) => c.pair === pair) ?? coins[0];
  if (!coin)
    return <div className="empty">No crypto prices came back. They will retry automatically.</div>;
  const up = coins.filter((c) => c.change > 0).length;

  return (
    <>
      <div className="index-grid mt-5">
        {coins.slice(0, 5).map((c) => (
          <button
            key={c.pair}
            type="button"
            className="index-card text-left"
            aria-pressed={c.pair === coin.pair}
            onClick={() => setPair(c.pair)}
          >
            <div className="index-label">
              <span>{c.name}</span>
              <span className="flex items-center gap-1.5 font-mono text-[9px]">
                <StockLogo ticker={c.pair} size={16} />
                {c.symbol}
              </span>
            </div>
            <div className="index-value">${coinPrice(c.price)}</div>
            <div className="index-change">
              <Change value={c.change} />
              <span className="text-muted-foreground ml-2">24h</span>
            </div>
            <Sparkline data={c.spark} negative={(c.spark.at(-1) ?? 0) < (c.spark[0] ?? 0)} />
          </button>
        ))}
      </div>
      <div className="dashboard-grid">
        <Panel
          title={`${coin.name} (${coin.symbol}) price`}
          action={<span className="text-[10px] text-muted-foreground">{coin.about}</span>}
        >
          <div className="panel-body">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="chart-summary">
                <strong>${coinPrice(coin.price)}</strong>
                <Change value={coin.change} />
              </div>
              <Segments
                options={["1D", "1W", "1M"]}
                value={range}
                onChange={(v) => setRange(v as Range)}
              />
            </div>
            <CoinChart pair={coin.pair} range={range} />
          </div>
          <div className="chart-footer">
            <div className="legend">
              <span>
                <i />
                {coin.pair}
              </span>
              <span>
                24h range ${coinPrice(coin.low24h)} – ${coinPrice(coin.high24h)}
              </span>
            </div>
            <span>USD · Alpaca crypto data</span>
          </div>
        </Panel>
        <div className="right-column">
          <Panel title="Last 24 hours" action={<Clock3 className="size-4 text-muted-foreground" />}>
            <div className="panel-body">
              <div className="breadth-stats">
                <div>
                  <small>Coins up</small>
                  <strong className="positive">{up}</strong>
                </div>
                <div>
                  <small>Coins down</small>
                  <strong className="negative">{coins.length - up}</strong>
                </div>
                <div>
                  <small>{coin.symbol} 7-day change</small>
                  <strong className={(coin.change7d ?? 0) >= 0 ? "positive" : "negative"}>
                    {coin.change7d === null ? "—" : percent(coin.change7d)}
                  </strong>
                </div>
                <div>
                  <small>{coin.symbol} last trade</small>
                  <strong>{coin.lastTradeAt ? etTime(coin.lastTradeAt) : "—"}</strong>
                </div>
              </div>
              <p className="text-[10px] text-muted-foreground mt-4 leading-5">
                Prices refresh every 10 seconds, all day and all night. Volume is what traded on
                Alpaca's exchange, which is only a slice of all crypto trading worldwide.
              </p>
            </div>
          </Panel>
        </div>
      </div>
      <Panel title="All tracked coins" className="mt-5">
        <div className="table-scroll">
          <table className="stock-table">
            <thead>
              <tr>
                <th>COIN</th>
                <th>7-DAY TREND</th>
                <th className="text-right">PRICE</th>
                <th className="text-right">24H CHANGE</th>
                <th className="text-right">24H RANGE</th>
                <th className="text-right">24H VOLUME</th>
              </tr>
            </thead>
            <tbody>
              {coins.map((c) => (
                <tr key={c.pair} className={c.pair === coin.pair ? "bg-accent/40" : undefined}>
                  <td>
                    <button
                      type="button"
                      className="text-left"
                      onClick={() => setPair(c.pair)}
                      aria-label={`Show ${c.name} chart`}
                    >
                      <StockCell ticker={c.pair} name={c.name} />
                    </button>
                  </td>
                  <td>
                    <div className="w-24">
                      <Sparkline
                        data={c.spark}
                        negative={(c.spark.at(-1) ?? 0) < (c.spark[0] ?? 0)}
                      />
                    </div>
                  </td>
                  <td className="text-right">${coinPrice(c.price)}</td>
                  <td className="text-right">
                    <Change value={c.change} />
                  </td>
                  <td className="text-right text-muted-foreground">
                    ${coinPrice(c.low24h)} – ${coinPrice(c.high24h)}
                  </td>
                  <td className="text-right text-muted-foreground">{usdCompact(c.volume24hUsd)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </>
  );
}

function CoinChart({ pair, range }: { pair: string; range: Range }) {
  const chart = useCryptoChart(pair, range);
  return (
    <LiveGate result={chart.data} loading={chart.isLoading}>
      {(points) => <PriceChart data={points} intraday tall />}
    </LiveGate>
  );
}

function HoursCompared() {
  return (
    <Panel
      title="When do prices move? Crypto vs stocks"
      className="mt-5"
      action={<Moon className="size-4 text-muted-foreground" />}
    >
      <div className="table-scroll">
        <table className="stock-table">
          <thead>
            <tr>
              <th>TIME (NEW YORK)</th>
              <th>CRYPTO</th>
              <th>US STOCKS IN THIS APP</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>4:00 – 9:30 AM, weekdays</td>
              <td className="positive">Live</td>
              <td className="positive">Live (pre-market trades)</td>
            </tr>
            <tr>
              <td>9:30 AM – 4:00 PM, weekdays</td>
              <td className="positive">Live</td>
              <td className="positive">Live (regular session)</td>
            </tr>
            <tr>
              <td>4:00 – 8:00 PM, weekdays</td>
              <td className="positive">Live</td>
              <td className="positive">Live (after-hours trades)</td>
            </tr>
            <tr>
              <td>8:00 PM – 4:00 AM overnight</td>
              <td className="positive">Live</td>
              <td className="text-muted-foreground">Last after-hours price</td>
            </tr>
            <tr>
              <td>Weekends and market holidays</td>
              <td className="positive">Live</td>
              <td className="text-muted-foreground">Friday's (or the last) price</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="px-5 py-4 text-[10px] text-muted-foreground leading-5">
        Some brokers now let people trade stocks overnight, but those trades happen on a separate
        venue that the free stock data feed doesn't include. So stock prices here pause from 8 PM to
        4 AM and on weekends, while crypto keeps going.
      </p>
    </Panel>
  );
}

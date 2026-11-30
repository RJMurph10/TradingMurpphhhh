// Alpaca as a MarketDataProvider (free plan). Server only: it uses the Alpaca keys.
import { dailyBarsSince, listAssets } from "@/features/market/alpaca.server";
import { listing } from "@/features/market/universe";
import type { MarketDataProvider, Security } from "./types";

const STOCK_EXCHANGES = new Set(["NYSE", "NASDAQ", "AMEX", "ARCA", "BATS"]);

/**
 * Alpaca doesn't say which listings are funds, warrants or preferred shares, so these are recognised
 * by name. It's a heuristic: a Massive adapter can use the provider's own security type instead.
 */
const NOT_COMMON_STOCK =
  /\b(ETF|ETN|Fund|Trust|iShares|SPDR|ProShares|Direxion|Invesco|Vanguard|Leveraged|Inverse|Warrants?|Units?|Rights?|Preferred|Notes due|Depositary Shares? Representing)\b/i;

/** Plain tickers only, plus one share-class letter such as BRK.B. */
const TICKER = /^[A-Z]{1,5}(\.[A-Z])?$/;

export const alpacaProvider: MarketDataProvider = {
  name: "alpaca",
  async listStocks() {
    const assets = await listAssets();
    return assets
      .filter((a) => a.tradable && a.status === "active" && a.class === "us_equity")
      .filter(
        (a) =>
          STOCK_EXCHANGES.has(a.exchange) &&
          TICKER.test(a.symbol) &&
          !NOT_COMMON_STOCK.test(a.name),
      )
      .map<Security>((a) => {
        const known = listing(a.symbol);
        return {
          ticker: a.symbol,
          name: a.name,
          exchange: a.exchange,
          sector: known.sector === "Other" ? null : known.sector,
        };
      });
  },
  dailyBars: (tickers, start) => dailyBarsSince(tickers, start),
};

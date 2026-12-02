import { useState, type ReactNode } from "react";

// Company logos come from free sources that need no account or key, looked up by ticker.
// If the first source has no logo (or is down), the next is tried; if none work, a letter badge shows.
const SOURCES = [
  (t: string) => `https://financialmodelingprep.com/image-stock/${t}.png`,
  (t: string) => `https://assets.parqet.com/logos/symbol/${t}?format=png`,
];

// Coin icons ("BTC/USD" → the Bitcoin logo) from the open-source cryptocurrency-icons set, pinned to one release.
const COIN_SOURCES = [
  (t: string) => `https://cdn.jsdelivr.net/npm/cryptocurrency-icons@0.18.1/128/color/${t.split("/")[0]!.toLowerCase()}.png`,
];

// Tickers whose logos failed this visit, so every table doesn't retry the same broken image.
const failed = new Map<string, number>();

/** A steady color per ticker, so a letter badge always looks the same. */
function hue(ticker: string) {
  let h = 0;
  for (const c of ticker) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
}

/**
 * A small round company logo, or a colored letter badge when no logo is available.
 * Crypto pairs such as "BTC/USD" get the coin's logo.
 */
export function StockLogo(props: { ticker: string; size?: number; className?: string }) {
  // Keyed by ticker so switching stocks (e.g. on the research page) starts the lookup fresh.
  return <Logo key={props.ticker.toUpperCase()} {...props} />;
}

function Logo({
  ticker,
  size = 24,
  className = "",
}: {
  ticker: string;
  size?: number;
  className?: string;
}) {
  const t = ticker.toUpperCase();
  const [step, setStep] = useState(() => failed.get(t) ?? 0);
  const style = { width: size, height: size };

  const coin = t.includes("/");
  const source = (coin ? COIN_SOURCES : SOURCES)[step];
  if (!source) {
    const h = hue(t);
    return (
      <span
        aria-hidden="true"
        className={`stock-logo stock-logo-letters ${className}`}
        style={{
          ...style,
          fontSize: Math.max(8, Math.round(size * (t.length > 2 ? 0.34 : 0.42))),
          background: `oklch(0.32 0.07 ${h})`,
          color: `oklch(0.9 0.08 ${h})`,
        }}
      >
        {coin ? t.split("/")[0]!.slice(0, 3) : t.slice(0, t.length > 3 ? 2 : 3)}
      </span>
    );
  }

  return (
    <img
      key={step}
      src={source(t)}
      alt=""
      aria-hidden="true"
      loading="lazy"
      decoding="async"
      width={size}
      height={size}
      className={`stock-logo ${className}`}
      style={style}
      onError={() => {
        const next = step + 1;
        failed.set(t, next);
        setStep(next);
      }}
    />
  );
}

/** Logo beside the ticker and company name, as used in the stock tables. */
export function StockCell({
  ticker,
  name,
  size = 26,
}: {
  ticker: string;
  name?: ReactNode;
  size?: number;
}) {
  return (
    <div className="stock-cell">
      <StockLogo ticker={ticker} size={size} />
      <div className="min-w-0">
        <div className="stock-symbol">{ticker}</div>
        {name != null && <div className="stock-name">{name}</div>}
      </div>
    </div>
  );
}

import { createFileRoute } from '@tanstack/react-router';
import { useState } from 'react';
import { ArrowDownToLine, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { money, number, percent } from '@/features/market/format';
import { PICKER_SYMBOLS, isTicker } from '@/features/market/universe';
import { portfolioAnalytics } from '@/features/market/portfolio';
import { dataOf, useHistory, useQuotes } from '@/features/market/live';
import { Heading, LiveGate, LiveLabel, Panel, PriceChart, Stat, exportCsv } from '@/features/market/ui';
import { pageHead } from '@/features/market/metadata';
import { useResearch } from '@/features/collections/research-context';
import { StockCell } from "@/features/market/logo";

export const Route = createFileRoute('/portfolio')({
  head: () => pageHead('Portfolio Analytics', 'Analyze a hypothetical portfolio with allocation, sector exposure, drawdown, volatility, Sharpe ratio, correlations, and an S&P 500 benchmark, using live prices.'),
  component: Portfolio,
});

function Portfolio() {
  const research = useResearch();
  const [ticker, setTicker] = useState('AAPL');
  const [shares, setShares] = useState('10');
  const [costBasis, setCostBasis] = useState('200');
  const [error, setError] = useState('');
  const tickers = research.holdings.map((h) => h.ticker);
  const quotesQ = useQuotes(tickers);
  const historyQ = useHistory([...tickers, 'SPY']);
  const quotes = Object.fromEntries((dataOf(quotesQ.data) ?? []).map((q) => [q.ticker, q]));
  const histories = dataOf(historyQ.data) ?? {};
  const analytics = portfolioAnalytics(research.holdings, quotes, histories, histories['SPY'] ?? []);
  const add = async (event: React.FormEvent) => {
    event.preventDefault();
    const amount = Number(shares);
    const basis = Number(costBasis);
    if (!isTicker(ticker) || !(amount > 0) || !(basis > 0)) { setError('Choose a valid ticker and enter positive shares and cost basis.'); return; }
    setError('');
    await research.addHolding({ ticker, shares: amount, cost_basis: basis });
  };
  return <>
    <Heading title="Portfolio analytics" description="Measure allocation, performance, and risk in a hypothetical portfolio."><LiveLabel /><Button variant="outline" size="sm" disabled={!analytics.positions.length} onClick={() => exportCsv('tradingmurpphhhh-portfolio.csv', [[`Exported ${new Date().toISOString()}`], ['Ticker', 'Shares', 'Cost basis', 'Price', 'Value', 'Weight %', 'Return %'], ...analytics.positions.map((position) => [position.ticker, position.shares, position.cost_basis, position.stock.price, position.value, analytics.value ? position.value / analytics.value * 100 : 0, (position.stock.price / position.cost_basis - 1) * 100])])}><ArrowDownToLine />Export</Button></Heading>
    {!research.email && <div className="notice">You are using a demonstration portfolio. <Button variant="link" size="sm" onClick={research.openAuth}>Sign in</Button> to save your own holdings.</div>}
    {quotesQ.data && !quotesQ.data.ok && <LiveGate result={quotesQ.data} loading={false}>{() => null}</LiveGate>}
    <div className="stat-grid"><Stat label="Portfolio value" value={money(analytics.value)} /><Stat label="Daily performance" value={`${analytics.dayChange >= 0 ? '+' : ''}${money(analytics.dayChange)} · ${percent(analytics.dayReturn)}`} positive={analytics.dayChange > 0} /><Stat label="Total return vs. cost" value={percent(analytics.totalReturn)} positive={analytics.totalReturn > 0} /><Stat label="S&P 500 (SPY) 1-year return" value={percent(analytics.benchmarkReturn)} /></div>
    <Panel title="Add or update a hypothetical holding"><form className="portfolio-form" onSubmit={add}><label className="field">Stock / ETF<input list="portfolio-tickers" value={ticker} maxLength={5} onChange={(event) => setTicker(event.target.value.toUpperCase())} /><datalist id="portfolio-tickers">{PICKER_SYMBOLS.map((s) => <option key={s} value={s} />)}</datalist></label><label className="field">Shares<input type="number" min="0.0001" step="any" required value={shares} onChange={(event) => setShares(event.target.value)} /></label><label className="field">Average cost basis ($)<input type="number" min="0.01" step="any" required value={costBasis} onChange={(event) => setCostBasis(event.target.value)} /></label><Button type="submit" disabled={research.loading}><Plus />Save holding</Button></form>{error && <div role="alert" className="notice mx-5">{error}</div>}</Panel>
    <div className="portfolio-grid mt-5"><Panel title="Hypothetical equity curve"><div className="panel-body"><PriceChart data={analytics.curve} compare tall /><div className="legend mt-3"><span><i />Current-share portfolio</span><span><i />S&P 500 (SPY) · rebased</span></div></div></Panel><Panel title="Asset allocation"><div className="panel-body allocation-list">{analytics.positions.map((position) => { const weight = analytics.value ? position.value / analytics.value * 100 : 0; return <div className="allocation-row" key={position.ticker}><div><strong>{position.ticker}</strong><span>{weight.toFixed(1)}%</span></div><div className="allocation-track"><span style={{ width: `${weight}%` }} /></div><small>{money(position.value)}</small></div>; })}{!analytics.positions.length && <div className="empty">Add a holding to see allocation.</div>}</div></Panel></div>
    <div className="stat-grid mt-5"><Stat label="Annualized volatility" value={`${number(analytics.volatility)}%`} /><Stat label="Maximum drawdown" value={`${number(analytics.maxDrawdown)}%`} /><Stat label="Sharpe ratio · 0% risk-free" value={number(analytics.sharpe)} /><Stat label="Sector exposures" value={String(analytics.sectorExposure.length)} /></div>
    <div className="lower-grid"><Panel title="Sector exposure"><div className="panel-body allocation-list">{analytics.sectorExposure.map((sector) => <div className="allocation-row" key={sector.sector}><div><strong>{sector.sector}</strong><span>{sector.weight.toFixed(1)}%</span></div><div className="allocation-track"><span style={{ width: `${sector.weight}%` }} /></div><small>{money(sector.amount)}</small></div>)}</div></Panel><Panel title="Risk methodology"><div className="panel-body text-xs text-muted-foreground leading-7"><p>Metrics use the last year of real daily closes with your current share counts (as if you had held them all year). Volatility and Sharpe ratio are annualized with 252 sessions. Maximum drawdown is the biggest drop from a high point to a later low.</p><p className="mt-4">The S&P 500 line starts at the same dollar value as the portfolio so the two are easy to compare. This is a hypothetical portfolio, not a real account.</p></div></Panel></div>
    <Panel title="Holdings" className="mt-5"><div className="table-scroll"><table className="stock-table"><thead><tr><th>SYMBOL</th><th className="text-right">SHARES</th><th className="text-right">AVG. COST</th><th className="text-right">PRICE</th><th className="text-right">MARKET VALUE</th><th className="text-right">WEIGHT</th><th className="text-right">RETURN</th><th /></tr></thead><tbody>{analytics.positions.map((position) => <tr key={position.ticker}><td><StockCell ticker={position.ticker} name={position.stock.name} /></td><td className="text-right">{number(position.shares)}</td><td className="text-right">{money(position.cost_basis)}</td><td className="text-right">{money(position.stock.price)}</td><td className="text-right">{money(position.value)}</td><td className="text-right">{number(analytics.value ? position.value / analytics.value * 100 : 0)}%</td><td className={`text-right ${position.stock.price >= position.cost_basis ? 'positive' : 'negative'}`}>{percent((position.stock.price / position.cost_basis - 1) * 100)}</td><td><Button variant="ghost" size="icon" aria-label={`Remove ${position.ticker}`} onClick={() => void research.removeHolding(position.ticker)}><Trash2 /></Button></td></tr>)}</tbody></table>{!analytics.positions.length && <div className="empty">No holdings yet.</div>}</div></Panel>
    <Panel title="Return correlation between holdings" className="mt-5"><div className="table-scroll"><table className="stock-table correlation-table"><thead><tr><th>TICKER</th>{analytics.positions.map((position) => <th className="text-right" key={position.ticker}>{position.ticker}</th>)}</tr></thead><tbody>{analytics.correlations.map((row) => <tr key={row.ticker}><td className="stock-symbol">{row.ticker}</td>{row.values.map((value, i) => <td className="text-right" key={analytics.positions[i]?.ticker}>{value === null ? '—' : value.toFixed(2)}</td>)}</tr>)}</tbody></table>{!analytics.positions.length && <div className="empty">Correlations appear after adding holdings.</div>}</div></Panel>
  </>;
}

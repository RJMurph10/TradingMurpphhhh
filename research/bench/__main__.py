"""Command line: python -m bench fetch | validate | backtest | rank | all"""
import argparse
import sys

import pandas as pd

from . import backtest as bt
from . import config, metrics as mx, ranklist, report, store, walkforward as wf
from . import signals as sg
from . import validate as vd
from .data import alpaca, french, sec

PER_YEAR = {"M": 12, "W": 52}


def cmd_fetch(a):
    keys = config.alpaca_keys()
    if not keys:
        sys.exit("ALPACA_API_KEY_ID and ALPACA_API_SECRET_KEY are not set.")
    assets = alpaca.fetch_assets(keys)
    store.save(assets, "assets")
    print(f"assets: {len(assets)} stocks ({(assets.status == 'inactive').sum()} delisted or inactive)")
    syms = sorted(set(assets.symbol) | {"SPY"})
    bars = alpaca.fetch_bars(syms, keys, start=a.start)
    bars = bars[(bars.close > 0) & (bars.open > 0)]
    store.save(bars, "bars")
    have = set(bars.symbol)
    inactive = set(assets.loc[assets.status == "inactive", "symbol"])
    print(f"bars: {len(bars):,} rows, {len(have):,} symbols; delisted with price history: {len(have & inactive):,} of {len(inactive):,}")
    store.save(french.fetch(), "french_mom")
    print("french momentum factor saved")
    ua = config.sec_user_agent()
    if ua:
        fund = sec.fetch(ua)
        store.save(fund, "fundamentals")
        print(f"fundamentals: {len(fund):,} rows for {fund.symbol.nunique():,} symbols")
    else:
        print("SEC_USER_AGENT not set: skipping fundamentals (growth and profit factors will be empty)")


def load_all():
    bars = store.drop_illiquid(store.load("bars"))
    pc = sg.Precomputed(store.panels(bars))
    fund = store.load("fundamentals") if store.exists("fundamentals") else None
    if fund is not None:
        fund["period_end"] = pd.to_datetime(fund["period_end"])
        fund["available"] = pd.to_datetime(fund["available"])
    return pc, fund


def cmd_validate(a, pc=None):
    pc = pc or load_all()[0]
    rules = config.UniverseRules()
    ls = bt.long_short(pc, rules, "M")
    res = vd.compare(ls, store.load("french_mom"))
    verdict = "PASSED" if res.get("passed") else "NOT PASSED"
    lines = [f"## Momentum check: {verdict}", ""]
    if "correlation" in res:
        lines += [
            f"Our top-minus-bottom momentum returns moved with the published momentum factor at a monthly "
            f"correlation of **{res['correlation']:.2f}** over {res['months']} months ({res['start']} to {res['end']}). "
            f"The pass mark is {0.6:.1f}.",
            "",
            f"- Average month: ours {report.pct(res['ours_avg_month'], 2)}, published {report.pct(res['french_avg_month'], 2)}",
            f"- Worst month: ours {res['worst_month_ours']}, published {res['worst_month_french']}",
        ]
        s = res["series"]
        yrs = (1 + s).groupby(s.index.str[:4]).prod() - 1
        lines += ["", report.years_table({"Ours": yrs["ours"], "Published": yrs["french"]})]
    else:
        lines.append(res.get("reason", ""))
    data = {k: v for k, v in res.items() if k != "series"}
    report.write("validate_momentum", "\n".join(lines), data)
    report.log_experiment("validate_momentum", data)
    print("\n".join(lines))
    return res


def cmd_backtest(a, pc=None, fund=None):
    if pc is None:
        pc, fund = load_all()
    base = config.BacktestConfig(rebalance=a.freq)
    per = PER_YEAR[a.freq]
    results = wf.run_recipes(pc, fund, base)
    cutoff = wf.holdout_start(pc.close.index)
    wf_ret, chosen = wf.select(results, per, cutoff)
    end = None if a.final else cutoff

    def clip(s):
        s = s.dropna()
        s = s[s.index >= wf_ret.index.min()] if len(wf_ret) else s
        return s if end is None else s[s.index < end]

    spy = clip(bt.benchmark(pc, "SPY", a.freq))
    ew = clip(bt.equal_weight_universe(pc, base.universe, a.freq))
    trial_sh = [float(v["net"].mean() / v["net"].std(ddof=1)) for v in results.values() if len(v) > 2]
    lines = [f"## Walk-forward backtest ({'including' if a.final else 'excluding'} the final {wf.HOLDOUT_MONTHS} months)", "",
             "Each period the strategy uses whichever recipe had the best record up to then, holds the top 10% "
             "(at most 50 stocks), trades at the next day's open and pays trading costs.", "", report.STATS_HEAD]
    lines.append(report.stats_row("Walk-forward strategy (after costs)", mx.summary(clip(wf_ret), per)))
    lines.append(report.stats_row("SPY", mx.summary(spy, per)))
    lines.append(report.stats_row("Equal-weight universe", mx.summary(ew, per)))
    for k, v in results.items():
        lines.append(report.stats_row(f"Recipe: {k} (after costs)", mx.summary(clip(v["net"]), per)))
    dsr = mx.deflated_sharpe(clip(wf_ret), trial_sh)
    first = results["momentum"]
    lines += ["", f"- Chance the edge is real after allowing for {len(trial_sh)} recipes tried (deflated Sharpe): **{report.pct(dsr, 0)}**",
              f"- Average trading cost per period: {report.pct(clip(first['cost']).mean(), 2)}; average one-way turnover {report.pct(clip(first['turnover']).mean(), 0)} (momentum recipe)",
              f"- Holdings that stopped trading while held (exited at last price): {int(clip(first['delisted_exits']).sum())} (momentum recipe)",
              f"- Recipe chosen most often: {chosen.value_counts().idxmax() if len(chosen) else 'n/a'}", "",
              report.years_table({"Strategy": mx.by_year(clip(wf_ret)), "SPY": mx.by_year(spy), "Equal-weight": mx.by_year(ew)})]
    data = {"strategy": mx.summary(clip(wf_ret), per), "spy": mx.summary(spy, per), "equal_weight": mx.summary(ew, per),
            "recipes": {k: mx.summary(clip(v["net"]), per) for k, v in results.items()},
            "deflated_sharpe": dsr, "trials": len(trial_sh), "final": a.final, "holdout_start": str(cutoff)[:10]}
    report.write("backtest" + ("_final" if a.final else ""), "\n".join(lines), data)
    report.log_experiment("backtest", {k: v for k, v in data.items() if k != "recipes"})
    print("\n".join(lines))
    return results, cutoff


def cmd_rank(a, pc=None, fund=None, results=None, cutoff=None):
    if pc is None:
        pc, fund = load_all()
    if results is None:
        results = wf.run_recipes(pc, fund, config.BacktestConfig(rebalance=a.freq), log=None)
        cutoff = wf.holdout_start(pc.close.index)
    recipe = wf.current_choice(results, cutoff)
    weights = wf.RECIPES[recipe]
    d = pc.close.index.max()
    top = ranklist.build(pc, fund, weights, config.UniverseRules(), d, a.top)
    lines = [f"## Ranked list for {str(d)[:10]} (recipe: {recipe})", "",
             "Research output, not an order. Prices are the last close.", "",
             "| # | Stock | Close | Score | Why |", "| ---: | --- | ---: | ---: | --- |"]
    for i, r in top.iterrows():
        lines.append(f"| {i + 1} | {r.symbol} | {r.close:,.2f} | {r.score:.2f} | {r.why} |")
    report.write("ranked_list", "\n".join(lines), {"date": str(d)[:10], "recipe": recipe,
                                                     "rows": top.drop(columns=["why"]).to_dict("records")})
    print("\n".join(lines))


def main(argv=None):
    ap = argparse.ArgumentParser(prog="bench")
    ap.add_argument("command", choices=["fetch", "validate", "backtest", "rank", "all"])
    ap.add_argument("--start", default="2016-01-01")
    ap.add_argument("--freq", default="M", choices=["M", "W"])
    ap.add_argument("--top", type=int, default=25)
    ap.add_argument("--final", action="store_true", help="include the held-out final months (use once per phase)")
    a = ap.parse_args(argv)
    if a.command == "fetch":
        return cmd_fetch(a)
    if a.command == "validate":
        return cmd_validate(a)
    if a.command == "backtest":
        return cmd_backtest(a)
    if a.command == "rank":
        return cmd_rank(a)
    pc, fund = load_all()
    cmd_validate(a, pc)
    results, cutoff = cmd_backtest(a, pc, fund)
    cmd_rank(a, pc, fund, results, cutoff)


if __name__ == "__main__":
    main()

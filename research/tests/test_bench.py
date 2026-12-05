import numpy as np
import pandas as pd

from bench import backtest as bt, config, metrics as mx, signals as sg, store, walkforward as wf
from bench.data import alpaca, french, sec

RULES = config.UniverseRules(min_dollar_volume=1e6, max_names=1000)


def pc_of(bars):
    return sg.Precomputed(store.panels(bars))


def test_scores_ignore_the_future(bars):
    pc = pc_of(bars)
    d = pc.close.index[400]
    names = sg.universe(pc, d, RULES)
    before = sg.factors(pc, d, names)
    changed = bars.copy()
    later = changed["date"] > d
    changed.loc[later, ["open", "high", "low", "close"]] *= np.random.default_rng(1).uniform(0.5, 2.0, later.sum())[:, None]
    pc2 = pc_of(changed)
    after = sg.factors(pc2, d, sg.universe(pc2, d, RULES))
    pd.testing.assert_frame_equal(before, after)


def test_trades_fill_at_the_next_open(bars):
    idx = pc_of(bars).close.index
    ps = bt.periods(idx, "M")
    pos = {d: i for i, d in enumerate(idx)}
    for a, b in zip(ps[:-1], ps[1:]):
        assert pos[a.entry] == pos[a.signal_date] + 1
        assert a.exit == b.entry


def test_costs_lower_returns(bars):
    pc = pc_of(bars)
    free = config.BacktestConfig(costs=config.CostModel(0, 0, 0), universe=RULES)
    paid = config.BacktestConfig(costs=config.CostModel(50, 50, 50), universe=RULES)
    a = bt.run(pc, free)["periods"]
    b = bt.run(pc, paid)["periods"]
    assert len(a) > 5 and (b["cost"] > 0).all()
    assert b["net"].sum() < a["net"].sum()
    assert np.isclose(a["net"], a["gross"]).all()


def test_delisted_stock_exits_at_last_close(bars):
    b = bars.copy()
    idx = sorted(b["date"].unique())
    cut = idx[450]
    b = b[~((b.symbol == "S000") & (b.date > cut))]
    pc = pc_of(b)
    p = next(p for p in bt.periods(pc.close.index, "M") if p.entry <= cut < p.exit)
    r, gone = bt.holding_returns(pc, p, pd.Index(["S000", "S001"]))
    assert bool(gone["S000"]) and not bool(gone["S001"])
    expect = pc.close.at[cut, "S000"] / pc.open.at[p.entry, "S000"] - 1
    assert np.isclose(r["S000"], expect)


def test_fundamentals_wait_until_public():
    fund = pd.DataFrame({
        "symbol": ["A"] * 6 + ["B"] * 2,
        "metric": ["revenue", "revenue", "net_income", "revenue", "revenue", "net_income", "revenue", "revenue"],
        "period_end": pd.to_datetime(["2019-03-31", "2020-03-31", "2020-03-31", "2019-06-30", "2020-06-30", "2020-06-30", "2019-03-31", "2020-03-31"]),
        "value": [100, 150, 15, 100, 300, 60, 50, 40],
    })
    fund["available"] = fund["period_end"] + pd.Timedelta(days=60)
    early = sg.fundamentals_asof(fund, pd.Timestamp("2020-07-15"))   # Q2 2020 not public yet
    assert np.isclose(early.at["A", "growth"], 0.5) and np.isclose(early.at["A", "profit"], 0.1)
    late = sg.fundamentals_asof(fund, pd.Timestamp("2020-09-01"))
    assert np.isclose(late.at["A", "growth"], 2.0) and np.isclose(late.at["A", "profit"], 0.2)
    assert np.isclose(late.at["B", "growth"], -0.2)


def test_composite_reweights_missing_factors():
    f = pd.DataFrame({"mom_12_1": [0.5, 0.1, 0.3], "growth": [np.nan, 0.2, 0.1]}, index=list("XYZ"))
    s = sg.composite(f, {"mom_12_1": 0.5, "growth": 0.5})
    assert s["X"] == 1.0 and s.notna().all()


def test_french_parser_keeps_monthly_rows():
    text = "header\n,Mom\n192701,   0.36\n192702,  -2.14\n\n Annual Factors:\n,Mom\n1927,  20.1\n"
    df = french.parse(text)
    assert list(df["month"]) == ["1927-01", "1927-02"]
    assert np.isclose(df["mom"].iloc[1], -0.0214)


def test_walk_forward_only_uses_the_past():
    idx = pd.date_range("2015-01-01", periods=60, freq="MS")
    good_late = pd.Series(np.r_[np.full(40, -0.01), np.full(20, 0.05)], index=idx) + np.linspace(0, 1e-4, 60)
    steady = pd.Series(0.01, index=idx) + np.linspace(0, 1e-4, 60) * np.sin(np.arange(60))
    mk = lambda s: pd.DataFrame({"net": s, "exit": s.index + pd.DateOffset(months=1)})
    ret, chosen = wf.select({"late": mk(good_late), "steady": mk(steady)}, 12, idx[-1] + pd.DateOffset(days=1))
    assert chosen.iloc[0] == "steady"            # at month 37 'late' had only lost money
    assert set(chosen.index) <= set(idx[wf.WARMUP_PERIODS:])


def test_metrics_and_deflated_sharpe():
    r = pd.Series([0.011, 0.009] * 12, index=pd.date_range("2020-01-31", periods=24, freq="ME"))
    s = mx.summary(r, 12)
    assert 0.12 < s["cagr"] < 0.13 and s["max_drawdown"] == 0
    noisy = pd.Series(np.random.default_rng(3).normal(0.0, 0.05, 120))
    assert mx.deflated_sharpe(noisy, [0.0, 0.1, -0.1, 0.05]) < 0.9


def test_asset_filter_drops_funds_and_otc():
    raw = [
        {"symbol": "AAPL", "name": "Apple Inc. Common Stock", "exchange": "NASDAQ", "status": "active"},
        {"symbol": "TQQQ", "name": "ProShares UltraPro QQQ", "exchange": "NASDAQ", "status": "active"},
        {"symbol": "SPY", "name": "SPDR S&P 500 ETF Trust", "exchange": "ARCA", "status": "active"},
        {"symbol": "XYZQ", "name": "Gone Corp", "exchange": "NYSE", "status": "inactive"},
        {"symbol": "OTCX", "name": "Pink Co", "exchange": "OTC", "status": "active"},
        {"symbol": "UAL", "name": "United Airlines Holdings, Inc.", "exchange": "NASDAQ", "status": "active"},
    ]
    kept = set(alpaca.filter_assets(raw)["symbol"])
    assert kept == {"AAPL", "XYZQ", "UAL"}


def test_sec_build_applies_the_lag():
    rows = pd.DataFrame({"cik": [1, 1], "end": ["2020-03-31", "2020-03-31"], "val": [10, 12],
                         "metric": ["revenue", "revenue"], "concept": ["SalesRevenueNet", "Revenues"]})
    out = sec.build(rows, pd.DataFrame({"cik": [1], "symbol": ["A"]}))
    assert len(out) == 1 and out.value.iloc[0] == 12
    assert out.available.iloc[0] == pd.Timestamp("2020-05-30")

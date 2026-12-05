# QuantConnect cross-check: 12-month momentum (skipping the last month) from 2000,
# on QuantConnect's survivorship-free US stock data (free tier, cloud backtest).
#
# How to run: quantconnect.com > Create new algorithm (Python) > paste this whole
# file over main.py > Backtest. It needs no keys and no paid plan.
#
# What to look for: beating SPY over the long run, a deep loss in spring 2009
# (the well-known "momentum crash"), and long flat stretches. That shape, not an
# exact number, is what our own bench should reproduce.
from AlgorithmImports import *


class Momentum121(QCAlgorithm):
    def initialize(self):
        self.set_start_date(2000, 1, 1)
        self.set_cash(100_000)
        self.universe_settings.resolution = Resolution.DAILY
        self.spy = self.add_equity("SPY", Resolution.DAILY).symbol
        self.set_benchmark(self.spy)
        self.add_universe(self.select)
        self.ready_to_pick = True
        self.targets = []
        self.schedule.on(self.date_rules.month_start(self.spy),
                         self.time_rules.after_market_open(self.spy, 30), self.rebalance)

    def select(self, fundamental):
        if not self.ready_to_pick:
            return Universe.UNCHANGED
        liquid = sorted([f for f in fundamental if f.has_fundamental_data and f.price > 5],
                        key=lambda f: f.dollar_volume, reverse=True)[:1000]
        symbols = [f.symbol for f in liquid]
        hist = self.history(symbols, 253, Resolution.DAILY)
        if hist.empty:
            return Universe.UNCHANGED
        closes = hist["close"].unstack(level=0)
        mom = (closes.iloc[-22] / closes.iloc[0] - 1).dropna().sort_values(ascending=False)
        n = max(1, min(50, int(len(mom) * 0.1)))
        self.targets = list(mom.index[:n])
        self.ready_to_pick = False
        return self.targets

    def rebalance(self):
        if self.targets:
            weight = 1.0 / len(self.targets)
            keep = set(self.targets)
            for holding in self.portfolio.values():
                if holding.invested and holding.symbol not in keep:
                    self.liquidate(holding.symbol)
            for sym in self.targets:
                if self.securities.contains_key(sym) and self.securities[sym].price > 0:
                    self.set_holdings(sym, weight)
        self.ready_to_pick = True

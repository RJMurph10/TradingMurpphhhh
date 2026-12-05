import sys
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))


def make_bars(n_days=700, n_sym=80, seed=7, start="2018-01-01"):
    rng = np.random.default_rng(seed)
    dates = pd.bdate_range(start, periods=n_days)
    rows = []
    for j in range(n_sym):
        drift = rng.normal(0.0004, 0.0004)
        r = rng.normal(drift, 0.02, n_days)
        close = 50 * np.exp(np.cumsum(r))
        open_ = close * np.exp(rng.normal(0, 0.003, n_days))
        vol = rng.uniform(2e5, 2e6)
        for i, d in enumerate(dates):
            rows.append((d, f"S{j:03d}", open_[i], close[i] * 1.01, close[i] * 0.99, close[i], vol))
    return pd.DataFrame(rows, columns=["date", "symbol", "open", "high", "low", "close", "volume"])


@pytest.fixture(scope="session")
def bars():
    return make_bars()

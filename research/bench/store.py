"""Parquet files on disk. Long tables in, wide panels (date x symbol) out."""
from pathlib import Path
import pandas as pd

from .config import DATA_DIR

FILES = {
    "assets": "assets.parquet",          # symbol, name, exchange, status
    "bars": "bars.parquet",              # date, symbol, open, high, low, close, volume (split+dividend adjusted)
    "fundamentals": "fundamentals.parquet",  # symbol, concept, period_end, available, value
    "french_mom": "french_mom.parquet",  # month, mom (decimal monthly return)
}


def path(name: str, root: Path | None = None) -> Path:
    return Path(root or DATA_DIR) / FILES[name]


def save(df: pd.DataFrame, name: str, root: Path | None = None) -> Path:
    p = path(name, root)
    p.parent.mkdir(parents=True, exist_ok=True)
    df.to_parquet(p, index=False)
    return p


def load(name: str, root: Path | None = None) -> pd.DataFrame:
    return pd.read_parquet(path(name, root))


def exists(name: str, root: Path | None = None) -> bool:
    return path(name, root).exists()


def panels(bars: pd.DataFrame) -> dict[str, pd.DataFrame]:
    """Wide date x symbol frames for open, close and dollar volume."""
    b = bars.copy()
    b["date"] = pd.to_datetime(b["date"])
    b["dv"] = b["close"] * b["volume"]
    b = b.drop_duplicates(["date", "symbol"], keep="last").set_index(["date", "symbol"])
    return {col: b[col].unstack("symbol").sort_index() for col in ("open", "close", "dv")}


def drop_illiquid(bars: pd.DataFrame, min_median_dv: float = 1e6, keep=("SPY",)) -> pd.DataFrame:
    """Shrink the panel before widening it: names that never trade $1M a day on a
    typical day could never enter the universe anyway."""
    med = (bars["close"] * bars["volume"]).groupby(bars["symbol"]).median()
    ok = set(med[med >= min_median_dv].index) | set(keep)
    return bars[bars["symbol"].isin(ok)]

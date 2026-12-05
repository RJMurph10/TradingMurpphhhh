"""Settings in one place. Change them here, never inside a strategy."""
from dataclasses import dataclass, field, asdict
import hashlib
import json
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA_DIR = Path(os.environ.get("BENCH_DATA_DIR", ROOT / "data"))
REPORT_DIR = Path(os.environ.get("BENCH_REPORT_DIR", ROOT / "reports"))


@dataclass(frozen=True)
class UniverseRules:
    min_price: float = 5.0            # skip penny stocks
    min_dollar_volume: float = 5e6    # median daily dollar volume over 63 days
    max_names: int = 1000             # the most traded names that pass
    min_history_days: int = 273       # enough history for 12-month momentum


@dataclass(frozen=True)
class CostModel:
    """One-way trading cost in basis points (0.01%), by liquidity.

    Covers half the bid-ask spread plus slippage. Commission is zero at Alpaca.
    """
    large_bps: float = 5.0    # median dollar volume >= $50M a day
    mid_bps: float = 15.0     # >= $10M
    small_bps: float = 30.0   # below that

    def bps(self, dollar_volume: float) -> float:
        if dollar_volume >= 50e6:
            return self.large_bps
        if dollar_volume >= 10e6:
            return self.mid_bps
        return self.small_bps


@dataclass(frozen=True)
class BacktestConfig:
    rebalance: str = "M"          # "M" month-end or "W" week-end
    top_fraction: float = 0.1     # hold the top 10% of the universe
    max_holdings: int = 50
    weights: dict = field(default_factory=lambda: {"mom_12_1": 1.0})
    universe: UniverseRules = UniverseRules()
    costs: CostModel = CostModel()

    def key(self) -> str:
        blob = json.dumps(asdict(self), sort_keys=True, default=str)
        return hashlib.sha256(blob.encode()).hexdigest()[:12]


def alpaca_keys() -> tuple[str, str] | None:
    k, s = os.environ.get("ALPACA_API_KEY_ID"), os.environ.get("ALPACA_API_SECRET_KEY")
    return (k, s) if k and s else None


def sec_user_agent() -> str | None:
    return os.environ.get("SEC_USER_AGENT") or None

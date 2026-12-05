"""The weekly ranked list: today's top stocks by the current recipe, each with
the plain reasons behind its score. Information for a decision, not an order."""
import pandas as pd

from . import signals as sg


def pct_phrase(p: float) -> str:
    top = max(1, round((1 - p) * 100))
    return f"top {top}%" if p >= 0.5 else f"bottom {max(1, round(p * 100))}%"


def build(pc: sg.Precomputed, fund, weights: dict, rules, d=None, top=25) -> pd.DataFrame:
    d = d or pc.close.index.max()
    names = sg.universe(pc, d, rules)
    f = sg.factors(pc, d, names, fund)
    score = sg.composite(f, weights)
    ranks = f.rank(pct=True)
    out = f.assign(score=score).sort_values("score", ascending=False).head(top)
    out["close"] = pc.close.loc[d, out.index]
    reasons = []
    for sym in out.index:
        parts = []
        for k in weights:
            v, r = f.at[sym, k], ranks.at[sym, k]
            if pd.isna(v):
                parts.append(f"{sg.FACTOR_NAMES[k]}: no data")
                continue
            val = f"{v:+.0%}" if k != "low_vol" else f"{-v * (252 ** 0.5):.0%} a year"
            parts.append(f"{sg.FACTOR_NAMES[k]} {val} ({pct_phrase(r)})")
        reasons.append("; ".join(parts))
    out["why"] = reasons
    out.index.name = "symbol"
    return out.reset_index()

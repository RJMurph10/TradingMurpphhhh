"""Plain Markdown reports, written to reports/ and to the GitHub job summary."""
import json
import os
from datetime import datetime, timezone

import pandas as pd

from .config import REPORT_DIR


def pct(x, d=1):
    return "n/a" if x is None or pd.isna(x) else f"{x * 100:.{d}f}%"


def stats_row(name, s: dict) -> str:
    if not s:
        return f"| {name} | no data | | | | |"
    return (f"| {name} | {pct(s['cagr'])} | {pct(s['vol'])} | {s['sharpe']:.2f} | "
            f"{pct(s['max_drawdown'])} | {s['start']} to {s['end']} |")


STATS_HEAD = "| Series | Yearly return | Yearly swings (vol) | Sharpe | Worst drop | Period |\n| --- | ---: | ---: | ---: | ---: | --- |"


def years_table(cols: dict[str, pd.Series]) -> str:
    df = pd.DataFrame(cols)
    head = "| Year | " + " | ".join(df.columns) + " |\n| --- |" + " ---: |" * len(df.columns)
    lines = [f"| {y} | " + " | ".join(pct(v) for v in row) + " |" for y, row in df.iterrows()]
    return head + "\n" + "\n".join(lines)


def write(name: str, text: str, data: dict | None = None):
    REPORT_DIR.mkdir(parents=True, exist_ok=True)
    (REPORT_DIR / f"{name}.md").write_text(text)
    if data is not None:
        (REPORT_DIR / f"{name}.json").write_text(json.dumps(data, indent=2, default=str))
    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary:
        with open(summary, "a") as fh:
            fh.write(text + "\n\n")


def log_experiment(kind: str, payload: dict):
    REPORT_DIR.mkdir(parents=True, exist_ok=True)
    rec = {"at": datetime.now(timezone.utc).isoformat(timespec="seconds"), "kind": kind, **payload}
    with open(REPORT_DIR / "experiments.jsonl", "a") as fh:
        fh.write(json.dumps(rec, default=str) + "\n")

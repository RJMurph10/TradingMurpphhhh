"""Kenneth French Data Library: the published momentum factor, used as the answer key.

Free download, no key. Returns are in percent in the file; stored as decimals.
"""
import io
import re
import zipfile

import pandas as pd
import requests

URL = "https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/ftp/F-F_Momentum_Factor_CSV.zip"


def parse(text: str) -> pd.DataFrame:
    """Keep the monthly block only (YYYYMM rows); the annual block uses YYYY."""
    rows = []
    for line in text.splitlines():
        m = re.match(r"^\s*(\d{6})\s*,\s*(-?\d+(?:\.\d+)?)\s*$", line)
        if m:
            rows.append((m.group(1), float(m.group(2)) / 100.0))
    df = pd.DataFrame(rows, columns=["yyyymm", "mom"])
    df["month"] = pd.PeriodIndex(pd.to_datetime(df["yyyymm"], format="%Y%m"), freq="M").astype(str)
    return df[["month", "mom"]].drop_duplicates("month").reset_index(drop=True)


def fetch(session: requests.Session | None = None) -> pd.DataFrame:
    s = session or requests.Session()
    r = s.get(URL, timeout=60)
    r.raise_for_status()
    with zipfile.ZipFile(io.BytesIO(r.content)) as z:
        name = next(n for n in z.namelist() if n.lower().endswith(".csv"))
        text = z.read(name).decode("latin-1")
    return parse(text)

"""Refresh S&P 500 constituents from Wikipedia into data/sp500.json."""

from __future__ import annotations

import io
import json
from pathlib import Path
from urllib.request import Request, urlopen

import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "data" / "sp500.json"
URL = "https://en.wikipedia.org/wiki/List_of_S%26P_500_companies"
USER_AGENT = (
    "NewsToStockBot/1.0 (educational project; +https://github.com/newstostock) "
    "Python-urllib"
)


def fetch_html(url: str) -> str:
    req = Request(url, headers={"User-Agent": USER_AGENT, "Accept-Language": "en-US,en;q=0.9"})
    with urlopen(req, timeout=60) as resp:
        return resp.read().decode("utf-8", errors="replace")


def main() -> None:
    html = fetch_html(URL)
    tables = pd.read_html(io.StringIO(html))
    sp500 = tables[0]
    records = (
        sp500[["Symbol", "Security", "GICS Sector", "GICS Sub-Industry"]]
        .rename(
            columns={
                "Symbol": "Symbol",
                "Security": "Security",
                "GICS Sector": "GICS Sector",
                "GICS Sub-Industry": "GICS Sub-Industry",
            }
        )
        .to_dict("records")
    )
    # Wikipedia uses BRK.B style; yfinance expects BRK-B
    for row in records:
        row["Symbol"] = str(row["Symbol"]).replace(".", "-")

    OUT.parent.mkdir(parents=True, exist_ok=True)
    with OUT.open("w", encoding="utf-8") as f:
        json.dump(records, f, indent=2)
        f.write("\n")
    print(f"Wrote {len(records)} companies to {OUT}")


if __name__ == "__main__":
    main()

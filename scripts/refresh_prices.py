"""Refresh 1y daily close prices for S&P 500 + ETF universe into etf_prices_cache.json."""

from __future__ import annotations

import json
import time
from datetime import datetime, timezone
from pathlib import Path

import yfinance as yf

ROOT = Path(__file__).resolve().parents[1]
SP500_PATH = ROOT / "data" / "sp500.json"
ETF_PATH = ROOT / "data" / "etf_categories.json"
OUT = ROOT / "data" / "etf_prices_cache.json"
CHUNK_SIZE = 50
CHUNK_PAUSE_SEC = 2


def load_tickers() -> list[str]:
    with SP500_PATH.open(encoding="utf-8") as f:
        sp500 = json.load(f)
    with ETF_PATH.open(encoding="utf-8") as f:
        etf_data = json.load(f)

    tickers: list[str] = [c["Symbol"] for c in sp500]
    for value in etf_data.values():
        if isinstance(value, list):
            tickers.extend(value)
        elif isinstance(value, dict) and "tickers" in value:
            tickers.extend(value["tickers"])
    # Stable unique list
    return sorted(set(tickers))


def extract_closes(data, ticker: str) -> dict[str, float]:
    try:
        if hasattr(data.columns, "levels") and len(getattr(data.columns, "levels", [])) > 1:
            series = data[ticker]["Close"].dropna()
        else:
            series = data["Close"].dropna()
        return {str(idx.date()): round(float(price), 2) for idx, price in series.items()}
    except Exception:
        return {}


def main() -> None:
    all_tickers = load_tickers()
    cache: dict = {
        "last_updated": "",  # set after downloads complete
        "tickers": {},
    }

    print(f"Downloading 1y history for {len(all_tickers)} tickers…")
    for i in range(0, len(all_tickers), CHUNK_SIZE):
        chunk = all_tickers[i : i + CHUNK_SIZE]
        print(f"  chunk {i // CHUNK_SIZE + 1}: {chunk[0]}…{chunk[-1]} ({len(chunk)})")
        try:
            data = yf.download(
                chunk,
                period="1y",
                group_by="ticker",
                threads=True,
                progress=False,
                auto_adjust=True,
            )
            for ticker in chunk:
                closes = extract_closes(data, ticker)
                if closes:
                    cache["tickers"][ticker] = closes
        except Exception as exc:
            print(f"  chunk failed ({exc}); falling back to per-ticker")
            for ticker in chunk:
                try:
                    hist = yf.Ticker(ticker).history(period="1y", auto_adjust=True)
                    if hist.empty:
                        continue
                    cache["tickers"][ticker] = {
                        str(idx.date()): round(float(price), 2)
                        for idx, price in hist["Close"].dropna().items()
                    }
                except Exception:
                    continue
        time.sleep(CHUNK_PAUSE_SEC)

    cache["last_updated"] = datetime.now(timezone.utc).isoformat()
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with OUT.open("w", encoding="utf-8") as f:
        json.dump(cache, f)
    print(f"Wrote {len(cache['tickers'])} tickers to {OUT}")
    print(f"last_updated={cache['last_updated']}")


if __name__ == "__main__":
    main()

from __future__ import annotations

import os
from typing import Literal

import yfinance as yf
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

app = FastAPI(title="NewsToStock Price API", version="1.0.0")

ALLOWED_ORIGINS = [
    origin.strip()
    for origin in os.getenv(
        "CORS_ORIGINS",
        "http://localhost:3000,http://127.0.0.1:3000",
    ).split(",")
    if origin.strip()
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["POST", "GET", "OPTIONS"],
    allow_headers=["*"],
)

RangeLiteral = Literal["1mo", "3mo", "6mo", "1y", "1yr"]


class PriceRequest(BaseModel):
    tickers: list[str] = Field(..., min_length=1, max_length=40)
    range: RangeLiteral = "3mo"


def normalize_range(value: str) -> str:
    return "1y" if value == "1yr" else value


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/prices")
def get_prices(req: PriceRequest) -> dict:
    period = normalize_range(req.range)
    results = []

    for ticker in req.tickers:
        symbol = ticker.strip().upper()
        if not symbol:
            continue
        try:
            hist = yf.Ticker(symbol).history(period=period, auto_adjust=True)
        except Exception as exc:
            raise HTTPException(status_code=502, detail=f"yfinance error for {symbol}: {exc}") from exc

        if hist.empty:
            continue

        closes = hist["Close"].dropna()
        if closes.empty:
            continue

        base_price = float(closes.iloc[0])
        if base_price == 0:
            continue

        results.append(
            {
                "symbol": symbol,
                "prices": [
                    {
                        "date": str(idx.date()),
                        "pctChange": round((float(price) - base_price) / base_price * 100, 2),
                        "close": round(float(price), 2),
                    }
                    for idx, price in closes.items()
                ],
            }
        )

    return {"data": results, "fetched_live": True}

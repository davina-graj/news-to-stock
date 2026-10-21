import { needsLiveRefetch } from "@/lib/freshnessCheck";

export type SeriesPoint = {
  date: string;
  pctChange: number;
  close: number;
};

export type TickerSeries = {
  symbol: string;
  name: string;
  kind: "stock" | "etf";
  reason: string;
  prices: SeriesPoint[];
  latestClose: number | null;
  periodPctChange: number | null;
};

/**
 * Must stay well under the serverless function limit of the host (10s on
 * Vercel Hobby). A free-tier price service cold-starts in roughly a minute, so
 * an unbounded wait would fail the whole analysis instead of letting the caller
 * fall back to cached prices.
 */
const TIMEOUT_MS = Number(process.env.PRICE_API_TIMEOUT_MS ?? 6000);

export async function fetchLivePrices(input: {
  tickers: string[];
  range: string;
}): Promise<{ data: { symbol: string; prices: SeriesPoint[] }[]; fetched_live: boolean }> {
  const base = process.env.PRICE_API_URL?.replace(/\/$/, "");
  if (!base) {
    throw new Error("PRICE_API_URL is not set for live refetch");
  }

  const res = await fetch(`${base}/prices`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      tickers: input.tickers,
      range: input.range === "1yr" ? "1y" : input.range,
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });

  if (!res.ok) {
    const detail = await res.text();
    throw new Error(`Live price API failed (${res.status}): ${detail}`);
  }

  return res.json();
}

export { needsLiveRefetch };

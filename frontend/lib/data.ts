import fs from "fs/promises";
import path from "path";

export type PriceCache = {
  last_updated: string;
  tickers: Record<string, Record<string, number>>;
};

export type Sp500Company = {
  Symbol: string;
  Security: string;
  "GICS Sector": string;
  "GICS Sub-Industry": string;
};

function candidateDirs(): string[] {
  const cwd = process.cwd();
  return [
    path.join(cwd, "data"),
    path.join(cwd, "..", "data"),
    path.join(cwd, "frontend", "data"),
  ];
}

async function readLocalJson<T>(filename: string): Promise<T | null> {
  for (const dir of candidateDirs()) {
    const full = path.join(dir, filename);
    try {
      const raw = await fs.readFile(full, "utf8");
      return JSON.parse(raw) as T;
    } catch {
      // try next
    }
  }
  return null;
}

/** Reads a data JSON from disk, falling back to the CDN mirror. */
export async function loadDataJson<T>(filename: string): Promise<T | null> {
  const local = await readLocalJson<T>(filename);
  if (local) return local;
  return fetchCdnJson<T>(filename);
}

/**
 * Path of an existing local data file, or null when only the CDN copy exists
 * (as on Vercel, where the filesystem is read-only anyway).
 */
export async function resolveDataFilePath(
  filename: string
): Promise<string | null> {
  for (const dir of candidateDirs()) {
    const full = path.join(dir, filename);
    try {
      await fs.access(full);
      return full;
    } catch {
      // try next
    }
  }
  return null;
}

export async function writeDataJson(
  filename: string,
  value: unknown
): Promise<boolean> {
  const target = await resolveDataFilePath(filename);
  if (!target) return false;
  try {
    await fs.writeFile(target, `${JSON.stringify(value, null, 2)}\n`, "utf8");
    return true;
  } catch {
    // Read-only filesystem (serverless): callers fall back to in-memory results.
    return false;
  }
}

async function fetchCdnJson<T>(filename: string): Promise<T | null> {
  const base = process.env.DATA_CDN_BASE?.replace(/\/$/, "");
  if (!base) return null;
  const url = `${base}/${filename}`;
  const res = await fetch(url, { next: { revalidate: 3600 } });
  if (!res.ok) return null;
  return (await res.json()) as T;
}

export async function loadSp500(): Promise<Sp500Company[]> {
  const local = await readLocalJson<Sp500Company[]>("sp500.json");
  if (local) return local;
  const remote = await fetchCdnJson<Sp500Company[]>("sp500.json");
  if (remote) return remote;
  throw new Error("Could not load sp500.json (local or DATA_CDN_BASE)");
}

export async function loadEtfCategories(): Promise<
  Record<string, { themes: string[]; tickers: string[] }>
> {
  const local = await readLocalJson<
    Record<string, { themes: string[]; tickers: string[] }>
  >("etf_categories.json");
  if (local) return local;
  const remote = await fetchCdnJson<
    Record<string, { themes: string[]; tickers: string[] }>
  >("etf_categories.json");
  if (remote) return remote;
  throw new Error("Could not load etf_categories.json");
}

export async function loadPriceCache(): Promise<PriceCache> {
  const local = await readLocalJson<PriceCache>("etf_prices_cache.json");
  if (local) return local;
  const remote = await fetchCdnJson<PriceCache>("etf_prices_cache.json");
  if (remote) return remote;
  throw new Error("Could not load etf_prices_cache.json");
}

export function uniqueSubIndustries(sp500: Sp500Company[]): string[] {
  return Array.from(
    new Set(sp500.map((c) => c["GICS Sub-Industry"]).filter(Boolean))
  ).sort();
}

const RANGE_DAYS: Record<string, number> = {
  "1mo": 31,
  "3mo": 93,
  "6mo": 186,
  "1yr": 370,
  "1y": 370,
};

export function slicePricesForRange(
  series: Record<string, number>,
  range: string
): { date: string; close: number }[] {
  const days = RANGE_DAYS[range] ?? 93;
  const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
  return Object.entries(series)
    .filter(([date]) => new Date(date).getTime() >= cutoff)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, close]) => ({ date, close }));
}

export function toPctChangeSeries(
  points: { date: string; close: number }[]
): { date: string; pctChange: number; close: number }[] {
  if (points.length === 0) return [];
  const base = points[0].close;
  if (!base) return [];
  return points.map((p) => ({
    date: p.date,
    close: p.close,
    pctChange: Math.round(((p.close - base) / base) * 10000) / 100,
  }));
}

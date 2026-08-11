export type Sp500Company = {
  Symbol: string;
  Security: string;
  "GICS Sector": string;
  "GICS Sub-Industry": string;
};

export type EtfCategory = {
  themes: string[];
  tickers: string[];
};

export type EtfCategories = Record<string, EtfCategory>;

export type MatchedTicker = {
  symbol: string;
  name: string;
  kind: "stock" | "etf";
  reason: string;
};

const MAX_STOCKS = 8;
const MAX_ETFS = 6;

function norm(s: string): string {
  return s.trim().toLowerCase();
}

function themeOverlap(a: string, b: string): boolean {
  const na = norm(a);
  const nb = norm(b);
  return na === nb || na.includes(nb) || nb.includes(na);
}

export function matchTheme(input: {
  primaryTheme: string;
  gicsSectors: string[];
  gicsSubIndustries: string[];
  etfThemes: string[];
  sp500: Sp500Company[];
  etfCategories: EtfCategories;
}): MatchedTicker[] {
  const sectorSet = new Set(input.gicsSectors.map(norm));
  const subSet = new Set(input.gicsSubIndustries.map(norm));

  const stockHits: MatchedTicker[] = [];
  for (const company of input.sp500) {
    const sector = norm(company["GICS Sector"] ?? "");
    const sub = norm(company["GICS Sub-Industry"] ?? "");
    const subMatch = subSet.has(sub);
    const sectorMatch = sectorSet.has(sector);
    if (!subMatch && !sectorMatch) continue;
    stockHits.push({
      symbol: company.Symbol,
      name: company.Security,
      kind: "stock",
      reason: subMatch
        ? `Sub-industry: ${company["GICS Sub-Industry"]}`
        : `Sector: ${company["GICS Sector"]}`,
    });
  }

  // Prefer sub-industry matches, then diversify across names
  stockHits.sort((a, b) => {
    const aSub = a.reason.startsWith("Sub-industry") ? 0 : 1;
    const bSub = b.reason.startsWith("Sub-industry") ? 0 : 1;
    return aSub - bSub || a.symbol.localeCompare(b.symbol);
  });

  const etfHits: MatchedTicker[] = [];
  const etfSeen = new Set<string>();
  for (const [category, meta] of Object.entries(input.etfCategories)) {
    const themes = meta.themes ?? [];
    const matchedTheme =
      input.etfThemes.find((t) => themes.some((th) => themeOverlap(t, th))) ??
      (themes.some((th) => themeOverlap(input.primaryTheme, th))
        ? input.primaryTheme
        : null);
    if (!matchedTheme) continue;
    for (const ticker of meta.tickers ?? []) {
      if (etfSeen.has(ticker)) continue;
      etfSeen.add(ticker);
      etfHits.push({
        symbol: ticker,
        name: category.replace(/_/g, " "),
        kind: "etf",
        reason: `Theme: ${matchedTheme}`,
      });
    }
  }

  const pickedStocks = pickSpread(stockHits, MAX_STOCKS);
  const pickedEtfs = etfHits.slice(0, MAX_ETFS);

  // Always include a broad market benchmark when we have anything else
  const combined = [...pickedEtfs, ...pickedStocks];
  if (combined.length > 0 && !combined.some((t) => t.symbol === "SPY")) {
    combined.unshift({
      symbol: "SPY",
      name: "S&P 500",
      kind: "etf",
      reason: "Benchmark",
    });
  }

  return dedupeBySymbol(combined);
}

function pickSpread(items: MatchedTicker[], limit: number): MatchedTicker[] {
  if (items.length <= limit) return items;
  const sub = items.filter((i) => i.reason.startsWith("Sub-industry"));
  const rest = items.filter((i) => !i.reason.startsWith("Sub-industry"));
  const out: MatchedTicker[] = [];
  for (const item of [...sub, ...rest]) {
    if (out.length >= limit) break;
    out.push(item);
  }
  return out;
}

function dedupeBySymbol(items: MatchedTicker[]): MatchedTicker[] {
  const seen = new Set<string>();
  const out: MatchedTicker[] = [];
  for (const item of items) {
    if (seen.has(item.symbol)) continue;
    seen.add(item.symbol);
    out.push(item);
  }
  return out;
}

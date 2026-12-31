import { GoogleGenAI } from "@google/genai";
import { loadDataJson, writeDataJson } from "@/lib/data";
import { isGeminiEnabled, resolveFreeTierModel } from "@/lib/gemini";
import { reserveGeminiCall } from "@/lib/usageGuard";

const LIBRARY_FILE = "ticker_descriptions.json";

export type TickerDescription = {
  symbol: string;
  kind: "stock" | "etf";
  oneLiner: string;
  detail: string;
  expenseRatio: string | null;
  source: "curated" | "gemini" | "derived";
  added: string;
};

export type DescriptionLibrary = {
  version: number;
  note?: string;
  last_updated: string;
  tickers: Record<string, TickerDescription>;
};

export type TickerMeta = {
  symbol: string;
  name: string;
  kind: "stock" | "etf";
  sector?: string;
  subIndustry?: string;
};

/** Warm cache for the process; avoids re-reading the library on every request. */
let cachedLibrary: DescriptionLibrary | null = null;

const MAX_GENERATED_PER_REQUEST = 12;

function emptyLibrary(): DescriptionLibrary {
  return {
    version: 1,
    last_updated: new Date().toISOString().slice(0, 10),
    tickers: {},
  };
}

export async function loadDescriptionLibrary(): Promise<DescriptionLibrary> {
  if (cachedLibrary) return cachedLibrary;
  const loaded = await loadDataJson<DescriptionLibrary>(LIBRARY_FILE);
  cachedLibrary = loaded?.tickers ? loaded : emptyLibrary();
  return cachedLibrary;
}

/**
 * Merges new entries into the library without ever removing or overwriting
 * existing ones — a ticker that leaves the universe today may return later,
 * and its description should survive.
 */
async function appendToLibrary(
  entries: TickerDescription[]
): Promise<void> {
  if (entries.length === 0) return;
  const library = await loadDescriptionLibrary();
  let changed = false;

  for (const entry of entries) {
    if (library.tickers[entry.symbol]) continue;
    library.tickers[entry.symbol] = entry;
    changed = true;
  }

  if (!changed) return;
  library.last_updated = new Date().toISOString().slice(0, 10);
  cachedLibrary = library;
  await writeDataJson(LIBRARY_FILE, library);
}

/** Metadata-only description, used when Gemini is unavailable or capped. */
function deriveDescription(meta: TickerMeta): TickerDescription {
  const today = new Date().toISOString().slice(0, 10);

  if (meta.kind === "etf") {
    return {
      symbol: meta.symbol,
      kind: "etf",
      oneLiner: `Exchange-traded fund in the ${meta.name} category.`,
      detail: `${meta.symbol} is an exchange-traded fund grouped under the ${meta.name} category in this app's ETF universe. A detailed profile has not been generated yet, so treat this entry as a placeholder rather than a description of the fund's strategy or costs. Check the fund provider's factsheet for its index, expense ratio, and holdings methodology.`,
      expenseRatio: null,
      source: "derived",
      added: today,
    };
  }

  const sector = meta.sector ?? "unclassified";
  const sub = meta.subIndustry;
  return {
    symbol: meta.symbol,
    kind: "stock",
    oneLiner: sub
      ? `${meta.name} — ${sub} company in the ${sector} sector.`
      : `${meta.name} — company in the ${sector} sector.`,
    detail: `${meta.name} (${meta.symbol}) is an S&P 500 constituent classified in the ${sector} sector${sub ? `, specifically the ${sub} sub-industry` : ""}. This entry was generated from index metadata rather than a written profile, so it describes the company's classification rather than its business model. Sector and sub-industry classifications are refreshed nightly and can change as GICS definitions are updated.`,
    expenseRatio: null,
    source: "derived",
    added: today,
  };
}

function parseJsonArray(text: string): unknown[] {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const raw = (fenced ? fenced[1] : text).trim();
  const start = raw.indexOf("[");
  const end = raw.lastIndexOf("]");
  if (start === -1 || end === -1) throw new Error("No JSON array in response");
  const parsed = JSON.parse(raw.slice(start, end + 1));
  return Array.isArray(parsed) ? parsed : [];
}

/** See THEME_TIMEOUT_MS in gemini.ts: both calls must fit inside maxDuration. */
const DESCRIPTION_TIMEOUT_MS = 15_000;

async function generateWithGemini(
  missing: TickerMeta[]
): Promise<TickerDescription[]> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return [];

  const ai = new GoogleGenAI({ apiKey });

  const roster = missing
    .map((m) => {
      const extra = [m.sector, m.subIndustry].filter(Boolean).join(" / ");
      return `- ${m.symbol} (${m.kind}) ${m.name}${extra ? ` [${extra}]` : ""}`;
    })
    .join("\n");

  const prompt = `Write reference descriptions for these stock and ETF tickers.

${roster}

Return ONLY a JSON array. Each element:
{
  "symbol": string,
  "kind": "stock" | "etf",
  "oneLiner": string,
  "detail": string,
  "expenseRatio": string | null
}

Rules:
- oneLiner: one sentence, at most 90 characters, suitable for a hover tooltip.
- detail: exactly three sentences of plain factual explanation.
- For ETFs: describe the index or strategy, the industry or asset class covered, the expense ratio, and structural quirks (futures-based, equal-weighted, leveraged, currency-hedged). NEVER name individual holdings — holdings change over time.
- For stocks: describe the business, its industry, and what drives its revenue.
- expenseRatio: a string like "0.35%" for ETFs when you are confident; null for stocks or when unsure. Never invent a number.
- Write neutrally. No investment advice, no price predictions.`;

  const result = await ai.models.generateContent({
    model: resolveFreeTierModel(),
    contents: prompt,
    config: {
      temperature: 0.3,
      responseMimeType: "application/json",
      maxOutputTokens: 4096,
      thinkingConfig: { thinkingBudget: 0 },
      httpOptions: { timeout: DESCRIPTION_TIMEOUT_MS },
    },
  });
  const text = result.text ?? "";
  if (!text.trim()) {
    const reason = result.candidates?.[0]?.finishReason ?? "unknown";
    throw new Error(`Gemini returned no text (finishReason: ${reason})`);
  }

  const today = new Date().toISOString().slice(0, 10);
  const bySymbol = new Map(missing.map((m) => [m.symbol, m]));
  const out: TickerDescription[] = [];

  for (const raw of parseJsonArray(text)) {
    const row = raw as Record<string, unknown>;
    const symbol = typeof row.symbol === "string" ? row.symbol.toUpperCase() : "";
    const meta = bySymbol.get(symbol);
    if (!meta) continue;
    const oneLiner = typeof row.oneLiner === "string" ? row.oneLiner.trim() : "";
    const detail = typeof row.detail === "string" ? row.detail.trim() : "";
    if (!oneLiner || !detail) continue;

    out.push({
      symbol,
      kind: meta.kind,
      oneLiner,
      detail,
      expenseRatio:
        typeof row.expenseRatio === "string" && row.expenseRatio.trim()
          ? row.expenseRatio.trim()
          : null,
      source: "gemini",
      added: today,
    });
  }

  return out;
}

/**
 * Returns a description for every requested ticker. Known ones come from the
 * curated library; unknown ones are generated by Gemini (when a free-tier call
 * is available) and appended to the library, otherwise derived from metadata.
 */
export async function resolveDescriptions(metas: TickerMeta[]): Promise<{
  descriptions: Record<string, TickerDescription>;
  generated: number;
}> {
  const library = await loadDescriptionLibrary();
  const descriptions: Record<string, TickerDescription> = {};
  const missing: TickerMeta[] = [];

  for (const meta of metas) {
    const existing = library.tickers[meta.symbol];
    if (existing) {
      descriptions[meta.symbol] = existing;
    } else {
      missing.push(meta);
    }
  }

  if (missing.length === 0) {
    return { descriptions, generated: 0 };
  }

  let generated: TickerDescription[] = [];
  const batch = missing.slice(0, MAX_GENERATED_PER_REQUEST);

  if (isGeminiEnabled() && reserveGeminiCall().allowed) {
    try {
      generated = await generateWithGemini(batch);
    } catch (err) {
      console.error("Description generation failed; deriving instead", err);
    }
  }

  const generatedSymbols = new Set(generated.map((g) => g.symbol));
  const derived = missing
    .filter((m) => !generatedSymbols.has(m.symbol))
    .map(deriveDescription);

  // Only Gemini-written entries are persisted; derived placeholders stay
  // transient so a real description can replace them on a later request.
  await appendToLibrary(generated);

  for (const entry of [...generated, ...derived]) {
    descriptions[entry.symbol] = entry;
  }

  return { descriptions, generated: generated.length };
}

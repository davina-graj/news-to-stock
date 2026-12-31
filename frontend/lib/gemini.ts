import { GoogleGenAI } from "@google/genai";

export type ThemeExtraction = {
  primary_theme: string;
  gics_sectors: string[];
  gics_sub_industries: string[];
  etf_themes: string[];
  article_published_date: string | null;
};

const GICS_SECTORS = [
  "Communication Services",
  "Consumer Discretionary",
  "Consumer Staples",
  "Energy",
  "Financials",
  "Health Care",
  "Industrials",
  "Information Technology",
  "Materials",
  "Real Estate",
  "Utilities",
] as const;

function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const raw = (fenced ? fenced[1] : text).trim();
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start === -1 || end === -1) {
    throw new Error("Gemini response did not contain JSON");
  }
  return JSON.parse(raw.slice(start, end + 1));
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((v): v is string => typeof v === "string" && v.trim().length > 0);
}

/** Flash-family models only; Pro tiers have no free quota and would bill. */
const FREE_TIER_MODELS = new Set([
  "gemini-3.6-flash",
  "gemini-3.5-flash",
  "gemini-3.1-flash-lite",
  // Older Flash models: still allowed for projects that retain access, but
  // Google has closed them to new users.
  "gemini-2.5-flash",
  "gemini-2.5-flash-lite",
]);

const DEFAULT_MODEL = "gemini-3.5-flash";

/** Bounds prompt size so a pasted mega-article cannot balloon token usage. */
const MAX_ARTICLE_CHARS = 12_000;

/**
 * Flash 3.x models are thinking models: reasoning tokens are billed against
 * this same budget and are emitted before any visible text. A tight cap starves
 * the answer, so leave headroom and switch thinking off below.
 */
const MAX_OUTPUT_TOKENS = 2048;

/**
 * The SDK sets no request timeout, and when Gemini is overloaded it can hold a
 * request open until the route hits its 60s maxDuration, which kills the
 * function before the offline fallback runs. Abort first instead. Together with
 * DESCRIPTION_TIMEOUT_MS in descriptions.ts this leaves room under 60s for
 * fetching the article.
 */
export const THEME_TIMEOUT_MS = 20_000;

export function resolveFreeTierModel(): string {
  const requested = process.env.GEMINI_MODEL?.trim();
  if (!requested) return DEFAULT_MODEL;
  if (!FREE_TIER_MODELS.has(requested)) {
    console.warn(
      `GEMINI_MODEL="${requested}" is not on the free-tier allowlist; using ${DEFAULT_MODEL}.`
    );
    return DEFAULT_MODEL;
  }
  return requested;
}

export function isGeminiEnabled(): boolean {
  if (process.env.GEMINI_DISABLED === "true") return false;
  return Boolean(process.env.GEMINI_API_KEY?.trim());
}

export async function extractThemes(input: {
  articleText: string;
  subIndustries: string[];
}): Promise<ThemeExtraction> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not set");
  }

  const modelName = resolveFreeTierModel();
  const ai = new GoogleGenAI({ apiKey });

  const subList = input.subIndustries.slice(0, 200).join(", ");
  const prompt = `You analyze news articles for equity market theme mapping.

Return ONLY valid JSON with this shape:
{
  "primary_theme": string,
  "gics_sectors": string[],
  "gics_sub_industries": string[],
  "etf_themes": string[],
  "article_published_date": string | null
}

Rules:
- primary_theme: short phrase (3-6 words) describing the core investment theme.
- gics_sectors: pick 1-3 values ONLY from this list: ${GICS_SECTORS.join(", ")}.
- gics_sub_industries: pick 0-4 values ONLY from this list: ${subList}.
- etf_themes: 1-4 short theme labels useful for ETF matching (e.g. "clean water", "semiconductors", "oil").
- article_published_date: ISO date YYYY-MM-DD if a publish/update date is clearly stated or strongly implied in the text; otherwise null. Do not guess today's date.
- Prefer precision over breadth.

Article:
"""
${input.articleText.slice(0, MAX_ARTICLE_CHARS)}
"""`;

  const result = await ai.models.generateContent({
    model: modelName,
    contents: prompt,
    config: {
      temperature: 0.2,
      responseMimeType: "application/json",
      maxOutputTokens: MAX_OUTPUT_TOKENS,
      thinkingConfig: { thinkingBudget: 0 },
      httpOptions: { timeout: THEME_TIMEOUT_MS },
    },
  });
  const text = result.text ?? "";
  if (!text.trim()) {
    const finishReason = result.candidates?.[0]?.finishReason ?? "unknown";
    throw new Error(`Gemini returned no text (finishReason: ${finishReason})`);
  }
  const parsed = extractJson(text) as Record<string, unknown>;

  const sectors = asStringArray(parsed.gics_sectors).filter((s) =>
    (GICS_SECTORS as readonly string[]).includes(s)
  );
  const allowedSubs = new Set(input.subIndustries);
  const subs = asStringArray(parsed.gics_sub_industries).filter((s) =>
    allowedSubs.has(s)
  );

  let date: string | null = null;
  if (typeof parsed.article_published_date === "string") {
    const d = parsed.article_published_date.trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(d)) {
      date = d.slice(0, 10);
    }
  }

  return {
    primary_theme:
      typeof parsed.primary_theme === "string" && parsed.primary_theme.trim()
        ? parsed.primary_theme.trim()
        : "unspecified theme",
    gics_sectors: sectors,
    gics_sub_industries: subs,
    etf_themes: asStringArray(parsed.etf_themes),
    article_published_date: date,
  };
}

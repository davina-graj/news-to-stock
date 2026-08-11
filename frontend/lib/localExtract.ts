import type { ThemeExtraction } from "@/lib/gemini";

/**
 * Deterministic, offline theme extraction. Makes zero API calls, so it is the
 * guaranteed-free path: used when no key is configured, when GEMINI_DISABLED
 * is set, or when the usage guard refuses a Gemini call.
 */

type Rule = {
  match: RegExp;
  theme: string;
  sectors: string[];
  etfThemes: string[];
};

const RULES: Rule[] = [
  {
    match: /\b(water|desalinat\w+|wastewater|aquifer|drinking water)\b/i,
    theme: "water infrastructure and treatment",
    sectors: ["Utilities", "Industrials"],
    etfThemes: ["clean water", "water scarcity", "utilities"],
  },
  {
    match: /\b(solar|wind (power|farm|energy)|renewable\w*|clean energy|photovoltaic)\b/i,
    theme: "renewable energy buildout",
    sectors: ["Utilities", "Energy", "Industrials"],
    etfThemes: ["clean energy", "solar", "wind", "renewable energy"],
  },
  {
    match: /\b(semiconductor\w*|chipmaker\w*|foundry|wafer|lithograph\w*|gpu)\b/i,
    theme: "semiconductor supply and demand",
    sectors: ["Information Technology"],
    etfThemes: ["semiconductors", "technology"],
  },
  {
    match: /\b(artificial intelligence|\bAI\b|machine learning|large language model)\b/,
    theme: "artificial intelligence adoption",
    sectors: ["Information Technology", "Communication Services"],
    etfThemes: ["artificial intelligence", "technology", "cloud computing"],
  },
  {
    match: /\b(oil|crude|opec|refiner\w*|natural gas|lng|drilling)\b/i,
    theme: "oil and gas market shift",
    sectors: ["Energy"],
    etfThemes: ["energy", "oil", "natural gas"],
  },
  {
    match: /\b(uranium|nuclear reactor|nuclear power|smr)\b/i,
    theme: "nuclear power expansion",
    sectors: ["Utilities", "Energy"],
    etfThemes: ["nuclear", "uranium", "utilities"],
  },
  {
    match: /\b(drug|pharmaceutical\w*|biotech\w*|fda|clinical trial|vaccine)\b/i,
    theme: "pharmaceutical and biotech developments",
    sectors: ["Health Care"],
    etfThemes: ["biotech", "pharmaceuticals", "healthcare"],
  },
  {
    match: /\b(bank\w*|interest rate\w*|federal reserve|fed\b|lending|mortgage rate\w*)\b/i,
    theme: "banking and interest rate policy",
    sectors: ["Financials"],
    etfThemes: ["banks", "financials"],
  },
  {
    match: /\b(defen[cs]e|missile|military|aerospace|fighter jet)\b/i,
    theme: "defense and aerospace spending",
    sectors: ["Industrials"],
    etfThemes: ["defense", "aerospace"],
  },
  {
    match: /\b(electric vehicle\w*|\bEV\b|battery|lithium|charging network)\b/,
    theme: "electric vehicle and battery supply chain",
    sectors: ["Consumer Discretionary", "Materials"],
    etfThemes: ["electric vehicles", "battery", "lithium"],
  },
  {
    match: /\b(retail\w*|e-commerce|consumer spending|holiday sales)\b/i,
    theme: "consumer spending and retail",
    sectors: ["Consumer Discretionary", "Consumer Staples"],
    etfThemes: ["retail", "e-commerce", "consumer discretionary"],
  },
  {
    match: /\b(mining|copper|steel|rare earth\w*|chemical\w*)\b/i,
    theme: "industrial materials and mining",
    sectors: ["Materials"],
    etfThemes: ["mining", "copper", "materials"],
  },
  {
    match: /\b(housing|real estate|reit\w*|home builder\w*|commercial property)\b/i,
    theme: "real estate and housing",
    sectors: ["Real Estate", "Financials"],
    etfThemes: ["real estate", "reits", "housing"],
  },
  {
    match: /\b(streaming|advertis\w+|social media|telecom\w*|broadband)\b/i,
    theme: "media and communications",
    sectors: ["Communication Services"],
    etfThemes: ["media", "streaming", "telecom"],
  },
  {
    match: /\b(cybersecurity|ransomware|data breach|hacking)\b/i,
    theme: "cybersecurity risk",
    sectors: ["Information Technology"],
    etfThemes: ["cybersecurity", "technology"],
  },
  {
    match: /\b(inflation|tariff\w*|recession|gdp|jobs report|unemployment)\b/i,
    theme: "macroeconomic conditions",
    sectors: ["Financials", "Industrials"],
    etfThemes: ["broad market", "bonds", "s&p 500"],
  },
];

const MONTHS = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];

/** Pulls an ISO date out of common article date formats. */
export function extractDateFromText(text: string): string | null {
  const iso = text.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;

  const longForm = text.match(
    /\b(january|february|march|april|may|june|july|august|september|october|november|december)\s+(\d{1,2}),?\s+(20\d{2})\b/i
  );
  if (longForm) {
    const month = MONTHS.indexOf(longForm[1].toLowerCase()) + 1;
    const day = Number(longForm[2]);
    if (month > 0 && day >= 1 && day <= 31) {
      return `${longForm[3]}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }
  }

  const slash = text.match(/\b(\d{1,2})\/(\d{1,2})\/(20\d{2})\b/);
  if (slash) {
    const month = Number(slash[1]);
    const day = Number(slash[2]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${slash[3]}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }
  }

  return null;
}

export function localExtractThemes(input: {
  articleText: string;
  subIndustries: string[];
}): ThemeExtraction {
  const text = input.articleText;
  const hits = RULES.filter((rule) => rule.match.test(text));

  const sectors = dedupe(hits.flatMap((h) => h.sectors)).slice(0, 3);
  const etfThemes = dedupe(hits.flatMap((h) => h.etfThemes)).slice(0, 4);
  const primaryTheme = hits.length
    ? hits[0].theme
    : "general market news";

  const lower = text.toLowerCase();
  const subIndustries = input.subIndustries
    .filter((sub) => sub.length > 4 && lower.includes(sub.toLowerCase()))
    .slice(0, 4);

  return {
    primary_theme: primaryTheme,
    gics_sectors: sectors.length ? sectors : ["Financials"],
    gics_sub_industries: subIndustries,
    etf_themes: etfThemes.length ? etfThemes : ["broad market"],
    article_published_date: extractDateFromText(text),
  };
}

function dedupe(values: string[]): string[] {
  return Array.from(new Set(values));
}

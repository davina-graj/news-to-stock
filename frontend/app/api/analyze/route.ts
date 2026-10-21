import { NextRequest, NextResponse } from "next/server";
import {
  loadEtfCategories,
  loadPriceCache,
  loadSp500,
  slicePricesForRange,
  toPctChangeSeries,
  uniqueSubIndustries,
} from "@/lib/data";
import { extractThemes, isGeminiEnabled } from "@/lib/gemini";
import { localExtractThemes } from "@/lib/localExtract";
import { reserveGeminiCall, usageSnapshot } from "@/lib/usageGuard";
import { resolveDescriptions, type TickerMeta } from "@/lib/descriptions";
import { matchTheme } from "@/lib/matchTheme";
import { fetchLivePrices, needsLiveRefetch } from "@/lib/livePrices";
import type { TickerSeries } from "@/lib/livePrices";
import { ArticleFetchError, fetchArticle } from "@/lib/fetchArticle";

export const runtime = "nodejs";
export const maxDuration = 60;

type AnalyzeBody = {
  /** Preferred input: a link to the article. */
  articleUrl?: string;
  /** Fallback for paywalled or script-rendered pages. */
  articleText?: string;
  range?: string;
  /** Optional manual override — ISO date or datetime */
  articleDateTime?: string | null;
  /**
   * Opt-in live refresh. Only honoured when the article exposes no date: with a
   * date, freshness is decided by comparing it against the cache instead.
   */
  forceLiveRefresh?: boolean;
};

const ALLOWED_RANGES = new Set(["1mo", "3mo", "6mo", "1yr", "1y"]);

function normalizeManualDate(value: string | null | undefined): string | null {
  if (!value || !value.trim()) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as AnalyzeBody;
    const articleUrl = (body.articleUrl ?? "").trim();
    const pastedText = (body.articleText ?? "").trim();
    const range = body.range === "1y" ? "1yr" : body.range ?? "3mo";

    if (!articleUrl && !pastedText) {
      return NextResponse.json(
        { error: "Provide an article link, or paste the article text." },
        { status: 400 }
      );
    }

    let articleText = pastedText;
    let sourceInfo: {
      mode: "url" | "text";
      url: string | null;
      resolvedUrl: string | null;
      title: string | null;
      siteName: string | null;
      wordCount: number;
      metadataDate: string | null;
    } = {
      mode: "text",
      url: null,
      resolvedUrl: null,
      title: null,
      siteName: null,
      wordCount: pastedText.split(/\s+/).filter(Boolean).length,
      metadataDate: null,
    };

    if (articleUrl) {
      try {
        const fetched = await fetchArticle(articleUrl);
        articleText = fetched.text;
        sourceInfo = {
          mode: "url",
          url: fetched.url,
          resolvedUrl: fetched.resolvedUrl,
          title: fetched.title,
          siteName: fetched.siteName,
          wordCount: fetched.wordCount,
          metadataDate: fetched.publishedDate,
        };
      } catch (err) {
        if (err instanceof ArticleFetchError) {
          // Let a pasted fallback rescue the request; otherwise surface the reason.
          if (!pastedText) {
            return NextResponse.json(
              { error: err.message, errorCode: err.code, canPasteInstead: true },
              { status: 422 }
            );
          }
        } else {
          throw err;
        }
      }
    }

    if (articleText.length < 40) {
      return NextResponse.json(
        { error: "That article text is too short to analyze." },
        { status: 400 }
      );
    }
    if (!ALLOWED_RANGES.has(range)) {
      return NextResponse.json({ error: "Invalid range." }, { status: 400 });
    }

    const [sp500, etfCategories, priceCache] = await Promise.all([
      loadSp500(),
      loadEtfCategories(),
      loadPriceCache(),
    ]);

    const subIndustries = uniqueSubIndustries(sp500);
    let themeSource: "gemini" | "local" = "local";
    let themeNote: string | null = null;
    let extraction;

    if (!isGeminiEnabled()) {
      themeNote =
        "Offline extraction (no Gemini key configured) — zero API usage.";
      extraction = localExtractThemes({ articleText, subIndustries });
    } else {
      const quota = reserveGeminiCall();
      if (!quota.allowed) {
        themeNote =
          quota.reason === "day"
            ? `Daily free-tier cap reached — using offline extraction for the next ${Math.ceil(quota.retryAfterSeconds / 3600)}h.`
            : `Per-minute cap reached — using offline extraction. Retry Gemini in ${quota.retryAfterSeconds}s.`;
        extraction = localExtractThemes({ articleText, subIndustries });
      } else {
        try {
          extraction = await extractThemes({ articleText, subIndustries });
          themeSource = "gemini";
        } catch (err) {
          console.error("Gemini extraction failed; using offline extraction", err);
          themeNote =
            "Gemini request failed (quota or network) — used offline extraction instead.";
          extraction = localExtractThemes({ articleText, subIndustries });
        }
      }
    }

    // Date precedence: what the user typed, then the page's own metadata (the
    // most reliable machine-readable source), then the model's reading of the text.
    const manualDate = normalizeManualDate(body.articleDateTime);
    const geminiDate = extraction.article_published_date
      ? `${extraction.article_published_date}T12:00:00.000Z`
      : null;
    const effectiveDate = manualDate ?? sourceInfo.metadataDate ?? geminiDate;
    const dateSource: "manual" | "metadata" | "gemini" | "local" | "none" =
      manualDate
        ? "manual"
        : sourceInfo.metadataDate
          ? "metadata"
          : geminiDate
            ? themeSource
            : "none";

    const matched = matchTheme({
      primaryTheme: extraction.primary_theme,
      gicsSectors: extraction.gics_sectors,
      gicsSubIndustries: extraction.gics_sub_industries,
      etfThemes: extraction.etf_themes,
      sp500,
      etfCategories,
    });

    if (matched.length === 0) {
      return NextResponse.json(
        {
          error: "No tickers matched this theme. Try a more market-relevant article.",
          theme: extraction,
        },
        { status: 422 }
      );
    }

    const hasArticleDate = effectiveDate != null;
    const liveServiceConfigured = Boolean(process.env.PRICE_API_URL?.trim());
    const forceLiveRefresh = body.forceLiveRefresh === true;
    const liveNeeded = hasArticleDate
      ? needsLiveRefetch(effectiveDate, priceCache.last_updated)
      : forceLiveRefresh && liveServiceConfigured;
    let usedLive = false;
    let priceNote: string | null = null;
    let series: TickerSeries[] = [];

    if (liveNeeded) {
      try {
        const live = await fetchLivePrices({
          tickers: matched.map((m) => m.symbol),
          range,
        });
        usedLive = Boolean(live.fetched_live);
        const bySymbol = new Map(live.data.map((d) => [d.symbol, d.prices]));
        series = matched.map((m) => {
          const prices = bySymbol.get(m.symbol) ?? [];
          const latest = prices[prices.length - 1];
          return {
            ...m,
            prices,
            latestClose: latest?.close ?? null,
            periodPctChange: latest?.pctChange ?? null,
          };
        });
      } catch (err) {
        console.error("Live refetch failed; falling back to cache", err);
        usedLive = false;
        priceNote = hasArticleDate
          ? "This article is newer than the price cache, but the live price service could not be reached — showing cached prices instead."
          : "The live price service could not be reached — showing cached prices instead.";
      }
    }

    if (!usedLive) {
      series = matched.map((m) => {
        const raw = priceCache.tickers[m.symbol] ?? {};
        const sliced = slicePricesForRange(raw, range);
        const prices = toPctChangeSeries(sliced);
        const latest = prices[prices.length - 1];
        return {
          ...m,
          prices,
          latestClose: latest?.close ?? null,
          periodPctChange: latest?.pctChange ?? null,
        };
      });
    }

    // Drop empty series
    series = series.filter((s) => s.prices.length > 0);

    const sp500BySymbol = new Map(sp500.map((c) => [c.Symbol, c]));
    const metas: TickerMeta[] = series.map((s) => {
      const company = sp500BySymbol.get(s.symbol);
      return {
        symbol: s.symbol,
        name: company?.Security ?? s.name,
        kind: s.kind,
        sector: company?.["GICS Sector"],
        subIndustry: company?.["GICS Sub-Industry"],
      };
    });

    const { descriptions } = await resolveDescriptions(metas);
    const tickersWithInfo = series.map((s) => ({
      ...s,
      description: descriptions[s.symbol] ?? null,
    }));

    return NextResponse.json({
      theme: {
        primaryTheme: extraction.primary_theme,
        gicsSectors: extraction.gics_sectors,
        gicsSubIndustries: extraction.gics_sub_industries,
        etfThemes: extraction.etf_themes,
        inferredPublishedDate: extraction.article_published_date,
        effectivePublishedDate: effectiveDate,
        dateSource,
        source: themeSource,
        note: themeNote,
      },
      article: sourceInfo,
      range,
      cacheLastUpdated: priceCache.last_updated,
      fetchedLive: usedLive,
      hasArticleDate,
      /** The UI offers a manual refresh only when freshness cannot be inferred. */
      canRequestRefresh: !hasArticleDate && liveServiceConfigured,
      priceNote,
      tickers: tickersWithInfo,
      usage: usageSnapshot(),
    });
  } catch (err) {
    console.error(err);
    const message = err instanceof Error ? err.message : "Analyze failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

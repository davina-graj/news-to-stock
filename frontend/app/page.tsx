"use client";

import { useState } from "react";
import ArticleInput, {
  type ArticleInputValues,
} from "@/components/ArticleInput";
import ThemeCard from "@/components/ThemeCard";
import LastUpdatedBadge, {
  type RefreshChoice,
} from "@/components/LastUpdatedBadge";
import PerformanceChart, {
  type ChartTicker,
} from "@/components/PerformanceChart";
import TickerGlossary from "@/components/TickerGlossary";
import ArticleSourceCard, {
  type ArticleSource,
} from "@/components/ArticleSourceCard";

type AnalyzeResponse = {
  error?: string;
  errorCode?: string;
  canPasteInstead?: boolean;
  article?: ArticleSource;
  theme?: {
    primaryTheme: string;
    gicsSectors: string[];
    gicsSubIndustries: string[];
    etfThemes: string[];
    inferredPublishedDate: string | null;
    effectivePublishedDate: string | null;
    dateSource: "manual" | "metadata" | "gemini" | "local" | "none";
    source: "gemini" | "local";
    note: string | null;
  };
  cacheLastUpdated?: string;
  fetchedLive?: boolean;
  hasArticleDate?: boolean;
  canRequestRefresh?: boolean;
  priceNote?: string | null;
  tickers?: ChartTicker[];
  usage?: {
    day: string;
    callsToday: number;
    maxPerDay: number;
    maxPerMinute: number;
  };
};

export default function HomePage() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needsPaste, setNeedsPaste] = useState(false);
  const [result, setResult] = useState<AnalyzeResponse | null>(null);
  const [lastValues, setLastValues] = useState<ArticleInputValues | null>(null);
  const [refreshChoice, setRefreshChoice] = useState<RefreshChoice>("cached");

  async function runAnalysis(
    values: ArticleInputValues,
    forceLiveRefresh = false
  ) {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          articleUrl: values.articleUrl || null,
          articleText: values.articleText || null,
          range: values.range,
          articleDateTime: values.articleDateTime || null,
          forceLiveRefresh,
        }),
      });
      const data = (await res.json()) as AnalyzeResponse;
      if (!res.ok) {
        setResult(null);
        setError(data.error || "Something went wrong.");
        if (data.canPasteInstead) setNeedsPaste(true);
        return;
      }
      setNeedsPaste(false);
      setResult(data);
    } catch {
      setError("Network error — try again.");
      setResult(null);
    } finally {
      setLoading(false);
    }
  }

  async function handleSubmit(values: ArticleInputValues) {
    setLastValues(values);
    setRefreshChoice("cached");
    await runAnalysis(values, false);
  }

  // Re-runs the analysis because prices are resolved alongside the extraction.
  async function handleRefreshChoiceChange(choice: RefreshChoice) {
    if (!lastValues) return;
    setRefreshChoice(choice);
    await runAnalysis(lastValues, choice === "live");
  }

  return (
    <main className="min-h-screen bg-atmosphere">
      <div className="mx-auto max-w-3xl px-5 pb-20 pt-14 md:pt-20">
        <header className="mb-10">
          <p className="animate-hero-brand font-display text-5xl tracking-tight text-ink md:text-6xl">
            NewsToStock
          </p>
          <p className="animate-hero-copy mt-4 max-w-xl text-lg leading-relaxed text-slate">
            Drop in a news article link. We extract the investment theme, map it
            to S&P 500 names and ETFs, and chart relative performance.
          </p>
        </header>

        <div className="animate-hero-form rounded-xl bg-white/45 p-5 shadow-[0_20px_60px_-40px_rgba(15,28,36,0.45)] ring-1 ring-ink/10 backdrop-blur-sm md:p-7">
          <ArticleInput
            loading={loading}
            pasteFallbackRequested={needsPaste}
            onSubmit={handleSubmit}
          />
        </div>

        {error && (
          <p
            role="alert"
            className="mt-6 rounded-md bg-copper/15 px-4 py-3 text-sm text-ink ring-1 ring-copper/30"
          >
            {error}
          </p>
        )}

        {result?.theme && (
          <div className="mt-10 space-y-8">
            {result.article && <ArticleSourceCard article={result.article} />}
            <ThemeCard {...result.theme} />
            {result.cacheLastUpdated != null && (
              <LastUpdatedBadge
                fetchedLive={Boolean(result.fetchedLive)}
                cacheLastUpdated={result.cacheLastUpdated}
                priceNote={result.priceNote}
                hasArticleDate={Boolean(result.hasArticleDate)}
                canRequestRefresh={Boolean(result.canRequestRefresh)}
                refreshChoice={refreshChoice}
                onRefreshChoiceChange={handleRefreshChoiceChange}
                busy={loading}
              />
            )}
            {result.tickers && result.tickers.length > 0 && (
              <>
                <PerformanceChart tickers={result.tickers} />
                <TickerGlossary tickers={result.tickers} />
              </>
            )}
            {result.usage && result.theme.source === "gemini" && (
              <p className="text-xs text-slate">
                Gemini calls today: {result.usage.callsToday} /{" "}
                {result.usage.maxPerDay} (self-imposed free-tier cap,{" "}
                {result.usage.maxPerMinute}/min)
              </p>
            )}
          </div>
        )}
      </div>
    </main>
  );
}

"use client";

import { useEffect, useRef, useState } from "react";

export type RangeOption = "1mo" | "3mo" | "6mo" | "1yr";

export type ArticleInputValues = {
  articleUrl: string;
  articleText: string;
  range: RangeOption;
  articleDateTime: string;
};

type Props = {
  loading: boolean;
  /** Set when a URL fetch failed, to reveal the paste fallback. */
  pasteFallbackRequested?: boolean;
  onSubmit: (values: ArticleInputValues) => void;
};

const RANGES: { value: RangeOption; label: string }[] = [
  { value: "1mo", label: "1 month" },
  { value: "3mo", label: "3 months" },
  { value: "6mo", label: "6 months" },
  { value: "1yr", label: "1 year" },
];

export default function ArticleInput({
  loading,
  pasteFallbackRequested = false,
  onSubmit,
}: Props) {
  const [articleUrl, setArticleUrl] = useState("");
  const [articleText, setArticleText] = useState("");
  const [range, setRange] = useState<RangeOption>("3mo");
  const [articleDateTime, setArticleDateTime] = useState("");
  const [showPaste, setShowPaste] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (pasteFallbackRequested) setShowPaste(true);
  }, [pasteFallbackRequested]);

  useEffect(() => {
    if (showPaste) textareaRef.current?.focus();
  }, [showPaste]);

  const canSubmit =
    !loading && (articleUrl.trim().length > 3 || articleText.trim().length >= 40);

  return (
    <form
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit({ articleUrl, articleText, range, articleDateTime });
      }}
    >
      <label className="block space-y-2">
        <span className="text-sm font-medium tracking-wide text-ink/80">
          Article link
        </span>
        <input
          type="url"
          inputMode="url"
          value={articleUrl}
          onChange={(e) => setArticleUrl(e.target.value)}
          placeholder="https://example.com/news/story"
          autoComplete="off"
          spellCheck={false}
          className="w-full rounded-md border border-ink/15 bg-white/70 px-4 py-3 text-[15px] text-ink shadow-sm outline-none backdrop-blur placeholder:text-slate/60 focus:border-tide focus:ring-2 focus:ring-tide/20"
        />
        <span className="block text-xs text-slate">
          We read the page and pull the publish date from its metadata.
        </span>
      </label>

      {!showPaste ? (
        <button
          type="button"
          onClick={() => setShowPaste(true)}
          className="text-sm text-tide underline decoration-tide/40 underline-offset-4 transition hover:decoration-tide"
        >
          Paywalled or blocked? Paste the text instead
        </button>
      ) : (
        <label className="block space-y-2">
          <span className="flex items-center justify-between text-sm font-medium tracking-wide text-ink/80">
            <span>
              Article text{" "}
              <span className="font-normal text-slate">
                (used if the link can&apos;t be read)
              </span>
            </span>
            <button
              type="button"
              onClick={() => {
                setShowPaste(false);
                setArticleText("");
              }}
              className="text-xs font-normal text-slate underline underline-offset-2 hover:text-ink"
            >
              hide
            </button>
          </span>
          <textarea
            ref={textareaRef}
            value={articleText}
            onChange={(e) => setArticleText(e.target.value)}
            rows={8}
            placeholder="Paste the full article or a substantial excerpt…"
            className="w-full resize-y rounded-md border border-ink/15 bg-white/70 px-4 py-3 text-[15px] leading-relaxed text-ink shadow-sm outline-none backdrop-blur placeholder:text-slate/60 focus:border-tide focus:ring-2 focus:ring-tide/20"
          />
        </label>
      )}

      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-ink/80">Lookback</legend>
          <div className="flex flex-wrap gap-2">
            {RANGES.map((r) => {
              const active = range === r.value;
              return (
                <button
                  key={r.value}
                  type="button"
                  onClick={() => setRange(r.value)}
                  className={`rounded-md px-3 py-1.5 text-sm transition ${
                    active
                      ? "bg-tide text-white"
                      : "bg-white/60 text-ink/80 ring-1 ring-ink/10 hover:bg-white"
                  }`}
                >
                  {r.label}
                </button>
              );
            })}
          </div>
        </fieldset>

        <label className="block min-w-[220px] space-y-2">
          <span className="text-sm font-medium text-ink/80">
            Article date &amp; time{" "}
            <span className="font-normal text-slate">(optional)</span>
          </span>
          <input
            type="datetime-local"
            value={articleDateTime}
            onChange={(e) => setArticleDateTime(e.target.value)}
            className="w-full rounded-md border border-ink/15 bg-white/70 px-3 py-2 text-sm text-ink outline-none focus:border-tide focus:ring-2 focus:ring-tide/20"
          />
          <span className="block text-xs text-slate">
            Overrides the date found on the page. Drives live refetch vs cache.
          </span>
        </label>
      </div>

      <button
        type="submit"
        disabled={!canSubmit}
        className="inline-flex items-center justify-center rounded-md bg-ink px-5 py-2.5 text-sm font-medium text-fog transition hover:bg-tideDark disabled:cursor-not-allowed disabled:opacity-50"
      >
        {loading ? "Reading article…" : "Map themes to markets"}
      </button>
    </form>
  );
}

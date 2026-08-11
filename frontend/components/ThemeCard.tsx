type Props = {
  primaryTheme: string;
  gicsSectors: string[];
  gicsSubIndustries: string[];
  etfThemes: string[];
  dateSource: "manual" | "metadata" | "gemini" | "local" | "none";
  effectivePublishedDate: string | null;
  inferredPublishedDate: string | null;
  source?: "gemini" | "local";
  note?: string | null;
};

export default function ThemeCard({
  primaryTheme,
  gicsSectors,
  gicsSubIndustries,
  etfThemes,
  dateSource,
  effectivePublishedDate,
  inferredPublishedDate,
  source = "gemini",
  note,
}: Props) {
  return (
    <section className="animate-fade-up border-t border-ink/10 pt-6">
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-tide">
          Extracted theme
        </p>
        <span className="rounded-full bg-white/70 px-2.5 py-0.5 text-xs text-slate ring-1 ring-ink/10">
          {source === "gemini" ? "Gemini free tier" : "Offline · no API usage"}
        </span>
      </div>
      <h2 className="mt-2 font-display text-3xl text-ink md:text-4xl">
        {primaryTheme}
      </h2>

      <div className="mt-5 grid gap-4 sm:grid-cols-3">
        <Meta label="GICS sectors" values={gicsSectors} />
        <Meta label="Sub-industries" values={gicsSubIndustries} />
        <Meta label="ETF themes" values={etfThemes} />
      </div>

      <p className="mt-4 text-sm text-slate">
        {dateSource === "manual" && effectivePublishedDate && (
          <>
            Using your article timestamp:{" "}
            <time dateTime={effectivePublishedDate}>
              {formatDate(effectivePublishedDate)}
            </time>
          </>
        )}
        {dateSource === "metadata" && effectivePublishedDate && (
          <>
            Publish date read from the page&apos;s metadata:{" "}
            <time dateTime={effectivePublishedDate}>
              {formatDate(effectivePublishedDate)}
            </time>
          </>
        )}
        {(dateSource === "gemini" || dateSource === "local") &&
          inferredPublishedDate && (
            <>
              Publish date inferred from text:{" "}
              <time dateTime={inferredPublishedDate}>{inferredPublishedDate}</time>
            </>
          )}
        {dateSource === "none" && (
          <>
            No publish date found — cached prices will be used. Add the article
            date above for a live price check.
          </>
        )}
      </p>

      {note && (
        <p className="mt-3 rounded-md bg-tide/10 px-3 py-2 text-xs text-ink ring-1 ring-tide/20">
          {note}
        </p>
      )}
    </section>
  );
}

function Meta({ label, values }: { label: string; values: string[] }) {
  return (
    <div>
      <p className="text-xs uppercase tracking-wider text-slate">{label}</p>
      <p className="mt-1 text-sm text-ink">
        {values.length ? values.join(" · ") : "—"}
      </p>
    </div>
  );
}

function formatDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat("en-US", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "America/New_York",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export type RefreshChoice = "cached" | "live";

type Props = {
  fetchedLive: boolean;
  cacheLastUpdated: string;
  priceNote?: string | null;
  hasArticleDate: boolean;
  canRequestRefresh?: boolean;
  refreshChoice?: RefreshChoice;
  onRefreshChoiceChange?: (choice: RefreshChoice) => void;
  busy?: boolean;
};

export default function LastUpdatedBadge({
  fetchedLive,
  cacheLastUpdated,
  priceNote,
  hasArticleDate,
  canRequestRefresh = false,
  refreshChoice = "cached",
  onRefreshChoiceChange,
  busy = false,
}: Props) {
  const asOf = formatEt(cacheLastUpdated);

  return (
    <div className="animate-fade-up space-y-2">
      {fetchedLive ? (
        <p className="inline-flex items-center gap-2 rounded-md bg-copper/15 px-3 py-1.5 text-sm text-ink ring-1 ring-copper/30">
          <span className="h-1.5 w-1.5 rounded-full bg-copper" aria-hidden />
          Live prices fetched just now
        </p>
      ) : (
        <p className="inline-flex items-center gap-2 rounded-md bg-tide/10 px-3 py-1.5 text-sm text-ink ring-1 ring-tide/25">
          <span className="h-1.5 w-1.5 rounded-full bg-tide" aria-hidden />
          Prices as of {asOf} (cached)
        </p>
      )}

      {/* With a priceNote the refresh was attempted and failed, and the note
          explains why; stating a different reason here would contradict it. */}
      {(fetchedLive || !priceNote) && (
        <p className="text-xs text-slate">
          {fetchedLive
            ? "Refreshed: these prices were pulled live, so they include today's moves."
            : hasArticleDate
              ? `Not refreshed: the article is dated before ${asOf}, so the cached closes already cover it.`
              : "Not refreshed: no publish date was found for this article, so freshness could not be checked."}
        </p>
      )}

      {canRequestRefresh && (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <label
            htmlFor="refresh-choice"
            className="text-xs font-medium text-ink"
          >
            Price data
          </label>
          <select
            id="refresh-choice"
            value={refreshChoice}
            disabled={busy}
            onChange={(e) =>
              onRefreshChoiceChange?.(e.target.value as RefreshChoice)
            }
            className="rounded-md border border-ink/15 bg-white/70 px-2.5 py-1.5 text-xs text-ink shadow-sm outline-none backdrop-blur focus:border-tide focus:ring-2 focus:ring-tide/20 disabled:opacity-60"
          >
            <option value="cached">Use cached prices (as of {asOf})</option>
            <option value="live">Fetch the latest prices</option>
          </select>
          {busy && <span className="text-xs text-slate">Updating…</span>}
        </div>
      )}

      {priceNote && <p className="text-xs text-slate">{priceNote}</p>}
    </div>
  );
}

function formatEt(iso: string): string {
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

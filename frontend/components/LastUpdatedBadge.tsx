type Props = {
  fetchedLive: boolean;
  cacheLastUpdated: string;
  priceNote?: string | null;
};

export default function LastUpdatedBadge({
  fetchedLive,
  cacheLastUpdated,
  priceNote,
}: Props) {
  if (fetchedLive) {
    return (
      <p className="animate-fade-up inline-flex items-center gap-2 rounded-md bg-copper/15 px-3 py-1.5 text-sm text-ink ring-1 ring-copper/30">
        <span className="h-1.5 w-1.5 rounded-full bg-copper" aria-hidden />
        Live prices fetched for this article (published after last cache update)
      </p>
    );
  }

  return (
    <div className="animate-fade-up space-y-2">
      <p className="inline-flex items-center gap-2 rounded-md bg-tide/10 px-3 py-1.5 text-sm text-ink ring-1 ring-tide/25">
        <span className="h-1.5 w-1.5 rounded-full bg-tide" aria-hidden />
        Prices as of {formatEt(cacheLastUpdated)} (cached)
      </p>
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

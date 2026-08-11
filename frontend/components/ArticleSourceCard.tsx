export type ArticleSource = {
  mode: "url" | "text";
  url: string | null;
  resolvedUrl: string | null;
  title: string | null;
  siteName: string | null;
  wordCount: number;
  metadataDate: string | null;
};

type Props = {
  article: ArticleSource;
};

export default function ArticleSourceCard({ article }: Props) {
  if (article.mode !== "url") {
    return (
      <p className="animate-fade-up text-sm text-slate">
        Analyzed from pasted text ({article.wordCount.toLocaleString()} words).
      </p>
    );
  }

  return (
    <section className="animate-fade-up rounded-lg bg-white/50 p-4 ring-1 ring-ink/10">
      <p className="text-xs uppercase tracking-wider text-slate">
        {article.siteName ?? "Source"}
      </p>
      <h2 className="mt-1 font-display text-lg leading-snug text-ink">
        {article.title ?? article.resolvedUrl}
      </h2>
      <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate">
        <span>{article.wordCount.toLocaleString()} words extracted</span>
        {article.metadataDate && (
          <span>
            Published{" "}
            <time dateTime={article.metadataDate}>
              {formatEt(article.metadataDate)}
            </time>{" "}
            (from page metadata)
          </span>
        )}
        {article.resolvedUrl && (
          <a
            href={article.resolvedUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-tide underline decoration-tide/40 underline-offset-2 hover:decoration-tide"
          >
            open original
          </a>
        )}
      </p>
    </section>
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

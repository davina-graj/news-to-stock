import { TICKER_COLORS, type ChartTicker } from "@/components/PerformanceChart";

type Props = {
  tickers: ChartTicker[];
};

export default function TickerGlossary({ tickers }: Props) {
  const described = tickers.filter((t) => t.description);
  if (described.length === 0) return null;

  return (
    <section className="animate-fade-up space-y-5 border-t border-ink/10 pt-6">
      <div>
        <h3 className="font-display text-2xl text-ink">What these are</h3>
        <p className="mt-1 text-sm text-slate">
          A short profile of every ticker in the chart above.
        </p>
      </div>

      <div className="space-y-3">
        {described.map((t) => {
          const index = tickers.findIndex((x) => x.symbol === t.symbol);
          const color = TICKER_COLORS[index % TICKER_COLORS.length];
          const description = t.description!;

          return (
            <article
              key={t.symbol}
              id={`about-${t.symbol}`}
              className="scroll-mt-24 rounded-lg bg-white/50 p-4 ring-1 ring-ink/10 transition-colors duration-500 md:p-5"
            >
              <header className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span
                  className="h-2.5 w-2.5 shrink-0 self-center rounded-full"
                  style={{ background: color }}
                  aria-hidden
                />
                <h4 className="font-display text-lg text-ink">{t.symbol}</h4>
                <span className="text-sm text-slate">{t.name}</span>
                <span className="rounded-full bg-ink/5 px-2 py-0.5 text-xs uppercase tracking-wide text-slate">
                  {description.kind}
                </span>
                {description.expenseRatio && (
                  <span className="rounded-full bg-tide/10 px-2 py-0.5 text-xs text-tideDark ring-1 ring-tide/20">
                    Expense ratio {description.expenseRatio}
                  </span>
                )}
                {description.source === "gemini" && (
                  <span className="rounded-full bg-copper/10 px-2 py-0.5 text-xs text-copper ring-1 ring-copper/20">
                    AI-written
                  </span>
                )}
              </header>

              <p className="mt-2 text-[15px] leading-relaxed text-ink/90">
                {description.detail}
              </p>

              <p className="mt-2 text-xs text-slate">
                Matched because — {t.reason}
              </p>
            </article>
          );
        })}
      </div>

      <p className="text-xs text-slate">
        Expense ratios and strategies are point-in-time reference notes, not
        investment advice. Fund holdings change over time and are deliberately
        not listed here.
      </p>
    </section>
  );
}

"use client";

import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

export type TickerDescription = {
  symbol: string;
  kind: "stock" | "etf";
  oneLiner: string;
  detail: string;
  expenseRatio: string | null;
  source: "curated" | "gemini" | "derived";
};

export type ChartTicker = {
  symbol: string;
  name: string;
  kind: "stock" | "etf";
  reason: string;
  prices: { date: string; pctChange: number; close: number }[];
  latestClose: number | null;
  periodPctChange: number | null;
  description?: TickerDescription | null;
};

export const TICKER_COLORS = [
  "#1a6b6b",
  "#c47a3a",
  "#2d5a87",
  "#8b4d6b",
  "#5a7a3a",
  "#6b5a8b",
  "#a65d3a",
  "#3a7a8b",
  "#4a6b5a",
  "#7a5a3a",
];

const COLORS = TICKER_COLORS;

type Props = {
  tickers: ChartTicker[];
};

function scrollToGlossaryEntry(symbol: string) {
  const target = document.getElementById(`about-${symbol}`);
  if (!target) return;
  target.scrollIntoView({ behavior: "smooth", block: "center" });
  target.classList.add("glossary-flash");
  window.setTimeout(() => target.classList.remove("glossary-flash"), 1400);
}

export default function PerformanceChart({ tickers }: Props) {
  const chartData = mergeSeries(tickers);

  return (
    <section className="animate-fade-up space-y-6 border-t border-ink/10 pt-6">
      <div>
        <h3 className="font-display text-2xl text-ink">Relative performance</h3>
        <p className="mt-1 text-sm text-slate">
          Normalized % change from the first trading day in the selected lookback.
        </p>
      </div>

      <div className="h-[360px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={chartData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
            <CartesianGrid stroke="rgba(15,28,36,0.08)" strokeDasharray="3 3" />
            <XAxis
              dataKey="date"
              tick={{ fill: "#5a6f7a", fontSize: 11 }}
              tickFormatter={(v) =>
                typeof v === "string" && v.length >= 10 ? v.slice(5) : v
              }
              minTickGap={28}
            />
            <YAxis
              tick={{ fill: "#5a6f7a", fontSize: 11 }}
              tickFormatter={(v) => `${v}%`}
              width={48}
            />
            <Tooltip
              contentStyle={{
                background: "rgba(255,255,255,0.95)",
                border: "1px solid rgba(15,28,36,0.12)",
                borderRadius: 8,
                fontSize: 12,
              }}
              formatter={(value: number, name: string) => [
                `${value.toFixed(2)}%`,
                name,
              ]}
            />
            <Legend />
            {tickers.map((t, i) => (
              <Line
                key={t.symbol}
                type="monotone"
                dataKey={t.symbol}
                name={t.symbol}
                stroke={COLORS[i % COLORS.length]}
                strokeWidth={t.symbol === "SPY" ? 2.5 : 1.75}
                strokeDasharray={t.symbol === "SPY" ? "5 4" : undefined}
                dot={false}
                connectNulls
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>

      <div>
        <ul className="flex flex-wrap gap-2">
          {tickers.map((t, i) => (
            <li key={t.symbol}>
              <button
                type="button"
                onClick={() => scrollToGlossaryEntry(t.symbol)}
                title={t.description?.oneLiner ?? `${t.name} (${t.kind})`}
                aria-label={`${t.symbol}: ${t.description?.oneLiner ?? t.name}. Jump to full description.`}
                className="flex items-center gap-2 rounded-md bg-white/50 px-3 py-2 text-sm ring-1 ring-ink/10 transition hover:bg-white hover:ring-tide/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-tide"
              >
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ background: COLORS[i % COLORS.length] }}
                />
                <span className="font-medium text-ink">{t.symbol}</span>
                <span className="text-slate">{t.kind}</span>
                {t.periodPctChange != null && (
                  <span
                    className={
                      t.periodPctChange >= 0 ? "text-tideDark" : "text-copper"
                    }
                  >
                    {t.periodPctChange >= 0 ? "+" : ""}
                    {t.periodPctChange.toFixed(2)}%
                  </span>
                )}
                {t.latestClose != null && (
                  <span className="text-slate">${t.latestClose.toFixed(2)}</span>
                )}
              </button>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-slate">
          Hover a ticker for a one-line summary, or click to jump to its full
          description below.
        </p>
      </div>
    </section>
  );
}

function mergeSeries(tickers: ChartTicker[]) {
  const dateSet = new Set<string>();
  for (const t of tickers) {
    for (const p of t.prices) dateSet.add(p.date);
  }
  const dates = Array.from(dateSet).sort();
  return dates.map((date) => {
    const row: Record<string, string | number | null> = { date };
    for (const t of tickers) {
      const point = t.prices.find((p) => p.date === date);
      row[t.symbol] = point ? point.pctChange : null;
    }
    return row;
  });
}

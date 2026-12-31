# NewsToStock

https://news-to-stock.vercel.app/

Paste a news article link → extract themes with Gemini → map to S&P 500 & ETFs → chart historical performance.

> **Disclaimer.** NewsToStock is an educational project, not financial advice. Theme-to-ticker matches are produced by an LLM and keyword rules, can be wrong, and are not recommendations to buy or sell any security. Past performance shown in the charts does not predict future results.

## Article input

The primary input is a **URL**. The server fetches the page, strips navigation and boilerplate, extracts the article body, and reads the publish date from the page's own metadata.

Publish-date precedence, most to least trusted:

1. **Manual** — the optional date/time field, which always wins
2. **Page metadata** — `article:published_time`, JSON-LD `datePublished`, `<time datetime>`, and similar tags
3. **Model inference** — Gemini or the offline extractor reading a date out of the text
4. **None** — cached prices are used

Metadata dates are exact timestamps, which makes the freshness check far more reliable than inferring a date from prose. That was a known limitation of the original text-paste design.

A **paste-text fallback** is available for pages that can't be read: hard paywalls, bot-blocked sites (many major outlets return HTTP 401/403 to automated readers), and pages rendered entirely client-side. When a URL fetch fails, the app explains why and reveals the textarea automatically.

### URL fetching safety

Fetching a user-supplied URL server-side is a server-side request forgery (SSRF) surface, so `lib/fetchArticle.ts` enforces:

| Control | Detail |
|---|---|
| Scheme allowlist | `http` and `https` only |
| DNS resolution check | Hostname is resolved and every returned address is checked |
| Private range blocking | Loopback, link-local (including cloud metadata at `169.254.169.254`), RFC1918, CGNAT, multicast, and reserved ranges, for both IPv4 and IPv6-mapped addresses |
| Manual redirects | Followed one hop at a time, max 4, revalidating the host at each hop |
| Response cap | 3 MB, enforced while streaming |
| Timeout | 15 seconds per hop |
| Content type | HTML or plain text only |

## Stack

| Layer | Tool |
|---|---|
| Frontend | Next.js 14 (App Router) + TypeScript + Tailwind + Recharts |
| Theme extraction | Google Gemini (`gemini-3.5-flash` by default) |
| S&P 500 list | Wikipedia via nightly script |
| Prices | `yfinance` cache (nightly) + FastAPI live fallback |
| Hosting | Vercel (frontend) + Render/Railway (backend) |

## Quick start

### 1. Data files

```bash
pip install pandas lxml html5lib yfinance
python scripts/refresh_sp500.py
python scripts/refresh_prices.py   # ~600 tickers; can take several minutes
```

Outputs land in `data/sp500.json` and `data/etf_prices_cache.json`.

### 2. FastAPI (live price fallback)

```bash
cd backend
pip install -r requirements.txt
uvicorn main:app --reload --port 8000
```

Set `CORS_ORIGINS` to your Vercel domain in production.

### 3. Frontend

```bash
cd frontend
cp .env.example .env.local
# fill GEMINI_API_KEY and PRICE_API_URL
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

> Do not run `npm run build` while `npm run dev` is running. Both write to `.next`, and the production build overwrites the dev server's chunks, causing 404s on `/_next/static/chunks/*` — the page loads unstyled with dead buttons. If that happens, stop the dev server, delete `.next`, and restart it.

### Optional article date/time

The form includes an optional **Article date & time** field. Use it when Gemini cannot infer a publish date from the pasted text. That timestamp drives the freshness check (live refetch vs nightly cache).

Priority: **manual date** → Gemini-inferred date → no date (cache only).

## Ticker descriptions

Every ticker in the chart carries a one-line summary (shown on hover) and a three-sentence profile in the **What these are** section below the chart. Clicking a ticker in the legend scrolls to its entry and briefly highlights it.

Descriptions live in `data/ticker_descriptions.json`, keyed by symbol:

| Field | Purpose |
|---|---|
| `oneLiner` | Hover tooltip, one sentence under ~90 characters |
| `detail` | Three sentences shown in the glossary section |
| `expenseRatio` | ETFs only; `null` for stocks or when unverified |
| `source` | `curated` (hand-written), `gemini` (auto-generated), `derived` (metadata placeholder) |
| `kind` | `etf` or `stock` |

All 131 ETFs in the universe ship with hand-written entries. When an unknown ticker appears — typically an S&P 500 stock or a newly added fund — the app asks Gemini for a description in a single batched call, appends it to the library, and reuses it on every later request. That generation counts against the same free-tier caps as theme extraction; if Gemini is disabled or capped, a metadata-derived placeholder is shown instead and is deliberately **not** persisted, so a real description can replace it later.

Two rules the library enforces:

- **Append-only.** Entries are never deleted or overwritten. A ticker that drops out of the S&P 500 or an ETF category today may return after a future refresh, and its description should survive.
- **No holdings named in ETF descriptions.** Holdings change over time, so ETF entries describe the index, strategy, asset class, cost, and structural quirks instead.

Expense ratios are point-in-time reference figures and worth re-verifying during the quarterly ETF review.

## Guaranteeing $0 cost

Every data source except the LLM is keyless and free (`yfinance`, Wikipedia, GitHub Actions on a public repo). Only theme extraction can touch a paid API, and there are two ways to make cost impossible.

### Option A — zero API calls (absolute guarantee)

Leave `GEMINI_API_KEY` empty, or set `GEMINI_DISABLED=true`. The app uses `lib/localExtract.ts`, a deterministic keyword matcher that maps article text to GICS sectors and ETF themes and parses the publish date by regex. No LLM request is ever sent, so there is nothing to bill. Theme quality is coarser than Gemini's, and the UI labels results **Offline · no API usage**.

### Option B — Gemini free tier with hard caps

The account-level protection matters most: **create the key in a Google Cloud project with no billing account linked.** Without Cloud Billing, the Gemini API cannot charge you — it rejects over-quota requests with HTTP 429 instead. Never click "Set up billing" in AI Studio.

On top of that, the app enforces its own limits:

| Guard | Where | Effect |
|---|---|---|
| Free-tier model allowlist | `lib/gemini.ts` | Only Flash-family models; Pro requests (no free quota) are rewritten to `gemini-3.5-flash` |
| `GEMINI_MAX_RPM` (default 8) | `lib/usageGuard.ts` | Refuses calls above 8/minute, under the free-tier RPM ceiling |
| `GEMINI_MAX_RPD` (default 150) | `lib/usageGuard.ts` | Daily ceiling; counters reset at UTC midnight |
| Input truncation | `lib/gemini.ts` | Article text capped at 12k characters per request |
| `maxOutputTokens: 512` | `lib/gemini.ts` | Bounds response size |
| Fail-safe fallback | `app/api/analyze/route.ts` | Any cap hit, quota error, or network failure falls back to offline extraction rather than retrying |

The UI shows `Gemini calls today: N / 150` after each Gemini-backed analysis.

Caveat: the usage counters are per-instance (stored in the OS temp directory), so a multi-instance Vercel deployment could exceed the app-level daily cap in aggregate. The unlinked-billing setting is what makes overage impossible regardless.

## Nightly refresh

`.github/workflows/refresh-data.yml` runs at 05:00 UTC and on `workflow_dispatch`. It refreshes `sp500.json` + `etf_prices_cache.json` and commits them back to the repo.

## Deploying to Vercel (free Hobby tier)

GitHub Pages cannot host this app: `app/api/analyze/route.ts` needs a server
runtime, the libs import Node built-ins (`fs`, `dns`, `net`), and a static build
would have to ship `GEMINI_API_KEY` to the browser.

1. Import the repo at vercel.com and set **Root Directory** to `frontend`.
   Vercel detects Next.js and turns the route handler into a Node function.
2. Add `GEMINI_API_KEY` (and any cap overrides) as Environment Variables. Never
   prefix them with `NEXT_PUBLIC_`, which would inline them into client JS.
3. Deploy. `PRICE_API_URL` and `DATA_CDN_BASE` are optional — without a hosted
   FastAPI service the live refetch path falls back to cached prices and reports
   that in the UI.

The data JSONs live outside `frontend/` and are opened through paths built at
runtime, which the file tracer cannot follow, so `next.config.js` sets
`outputFileTracingRoot` plus `outputFileTracingIncludes` to ship them with the
function. Without that, every load would fall through to `DATA_CDN_BASE`.

Pushes to `main` redeploy production automatically; other branches get preview
URLs. The nightly refresh commit therefore also triggers a deploy, which is what
publishes each day's prices. Changing an environment variable needs a redeploy
to take effect.

### Optional: price service on Render (free)

`render.yaml` is a Blueprint for the FastAPI service, pinned to the free plan
(no payment method required). In Render, choose **New → Blueprint**, point it at
this repo, then set `PRICE_API_URL` on Vercel to the resulting
`https://<name>.onrender.com`.

Treat the live refetch as best-effort on free tiers. Render spins the service
down after 15 minutes idle and takes about a minute to wake, and `yfinance`
fetches symbols serially, so requests often exceed `PRICE_API_TIMEOUT_MS`. When
that happens the analysis still succeeds with cached prices and says so in the
UI. The path only triggers at all when an article is newer than the cache.

## Environment variables

| Variable | Where | Purpose |
|---|---|---|
| `GEMINI_API_KEY` | frontend | Gemini API key; leave empty for offline extraction |
| `GEMINI_DISABLED` | frontend | `true` forces offline extraction (zero API calls) |
| `GEMINI_MODEL` | frontend | Free-tier Flash models only (default `gemini-3.5-flash`) |
| `GEMINI_MAX_RPM` | frontend | Self-imposed requests/minute cap (default 8) |
| `GEMINI_MAX_RPD` | frontend | Self-imposed requests/day cap (default 150) |
| `PRICE_API_URL` | frontend | FastAPI base URL for live refetch |
| `PRICE_API_TIMEOUT_MS` | frontend | Live price timeout before falling back to cache (default 6000) |
| `DATA_CDN_BASE` | frontend | Fallback URL prefix for JSON data; unused when the files are on disk |
| `CORS_ORIGINS` | backend | Comma-separated allowed origins |

## Known limitations

- Many major news sites block automated readers (HTTP 401/403) or paywall their content, so the URL path will not work everywhere; the paste fallback covers those cases.
- Article text extraction is heuristic. Pages that render entirely client-side may yield too little text to analyze.
- Model-inferred dates are only a third-tier fallback now, used when a page exposes no date metadata.
- `yfinance` is unofficial; nightly batch pulls may skip individual symbols.
- GitHub Actions cron can run a few minutes late; the badge shows actual `last_updated`, not the schedule.
- Render/Railway free-tier cold starts add latency only on the live refetch path.
- On serverless hosts the filesystem is read-only, so Gemini-written ticker
  descriptions cannot be appended to `data/ticker_descriptions.json`. Analysis
  still succeeds (the text is returned for that request), but the library only
  grows when the app runs somewhere writable.
- The Gemini usage counter is stored in the OS temp dir, so each serverless
  instance keeps its own tally and the effective ceiling scales with instance
  count. The per-request model allowlist and truncation still apply.
- Wikipedia occasionally rate-limits scrapers; the S&P refresh script sends a User-Agent.

## Data sources and disclaimer

This project is for educational and demonstration purposes only. Nothing it shows is investment, financial, legal, or tax advice, and no output should be relied on to make investment decisions.

| Data | Source | Notes |
|---|---|---|
| Daily closing prices (`data/etf_prices_cache.json`) | Yahoo Finance, via the unofficial [`yfinance`](https://github.com/ranaroussi/yfinance) library | Not affiliated with or endorsed by Yahoo. Data is provided as-is for personal, non-commercial use and is subject to [Yahoo's terms](https://legal.yahoo.com/us/en/yahoo/terms/otos/index.html). It may be delayed, incomplete, or inaccurate. |
| S&P 500 constituents and GICS classifications (`data/sp500.json`) | [Wikipedia: List of S&P 500 companies](https://en.wikipedia.org/wiki/List_of_S%26P_500_companies) | Licensed under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Membership can lag official index changes. |
| Theme extraction and ticker descriptions | Google Gemini API | Model output can be incorrect or out of date. |
| ETF categories, themes, and curated descriptions (`data/etf_categories.json`, `data/ticker_descriptions.json`) | Hand-written for this project | Expense ratios are point-in-time reference figures and may have changed. |

"S&P 500" is a trademark of S&P Dow Jones Indices LLC, and GICS is a trademark of MSCI and S&P. This project is not affiliated with, sponsored by, or endorsed by any of them, by Yahoo, or by the issuers of any ETF or security shown. Verify all figures with an official source before acting on them.

import dns from "dns/promises";
import net from "net";
import { load } from "cheerio";

/**
 * Fetches a news article by URL and extracts readable text plus publication
 * metadata.
 *
 * Because the URL comes from the user and the fetch runs on the server, this is
 * a server-side request forgery surface: without checks, a caller could point
 * it at internal services (the FastAPI backend on localhost) or a cloud
 * instance-metadata endpoint. Every hop is therefore validated against private
 * address ranges, redirects are followed manually, and the response is capped
 * in both size and time.
 */

const MAX_REDIRECTS = 4;
const MAX_BYTES = 3 * 1024 * 1024;
const TIMEOUT_MS = 15_000;
const MAX_TEXT_CHARS = 20_000;
const MIN_USABLE_CHARS = 200;

const USER_AGENT =
  "Mozilla/5.0 (compatible; NewsToStockBot/1.0; +https://github.com/newstostock)";

export type FetchedArticle = {
  url: string;
  resolvedUrl: string;
  title: string | null;
  siteName: string | null;
  publishedDate: string | null;
  text: string;
  wordCount: number;
};

export class ArticleFetchError extends Error {
  readonly code:
    | "invalid_url"
    | "blocked_host"
    | "timeout"
    | "http_error"
    | "not_html"
    | "too_short";

  constructor(code: ArticleFetchError["code"], message: string) {
    super(message);
    this.code = code;
    this.name = "ArticleFetchError";
  }
}

function ipv4ToLong(ip: string): number {
  return ip
    .split(".")
    .reduce((acc, octet) => (acc << 8) + Number(octet), 0) >>> 0;
}

function isBlockedIpv4(ip: string): boolean {
  const value = ipv4ToLong(ip);
  const ranges: [string, number][] = [
    ["0.0.0.0", 8], // "this network"
    ["10.0.0.0", 8], // private
    ["100.64.0.0", 10], // carrier NAT
    ["127.0.0.0", 8], // loopback
    ["169.254.0.0", 16], // link-local, incl. cloud metadata
    ["172.16.0.0", 12], // private
    ["192.0.0.0", 24], // IETF protocol assignments
    ["192.168.0.0", 16], // private
    ["198.18.0.0", 15], // benchmarking
    ["224.0.0.0", 4], // multicast
    ["240.0.0.0", 4], // reserved
  ];
  return ranges.some(([base, bits]) => {
    const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
    return (value & mask) === (ipv4ToLong(base) & mask);
  });
}

function isBlockedIpv6(ip: string): boolean {
  const lower = ip.toLowerCase();
  if (lower === "::" || lower === "::1") return true;
  // IPv4-mapped (::ffff:10.0.0.1) must be judged by its IPv4 value.
  const mapped = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isBlockedIpv4(mapped[1]);
  if (/^f[cd]/.test(lower)) return true; // unique local fc00::/7
  if (/^fe[89ab]/.test(lower)) return true; // link-local fe80::/10
  return false;
}

function isBlockedAddress(ip: string): boolean {
  const version = net.isIP(ip);
  if (version === 4) return isBlockedIpv4(ip);
  if (version === 6) return isBlockedIpv6(ip);
  return true;
}

function parseUrl(raw: string): URL {
  const trimmed = raw.trim();
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    throw new ArticleFetchError("invalid_url", "That does not look like a valid URL.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new ArticleFetchError("invalid_url", "Only http and https URLs are supported.");
  }
  if (!url.hostname || !url.hostname.includes(".")) {
    throw new ArticleFetchError("invalid_url", "That URL has no public hostname.");
  }
  return url;
}

async function assertPublicHost(url: URL): Promise<void> {
  const hostname = url.hostname;

  if (net.isIP(hostname)) {
    if (isBlockedAddress(hostname)) {
      throw new ArticleFetchError(
        "blocked_host",
        "That address is on a private or reserved network."
      );
    }
    return;
  }

  if (hostname === "localhost" || hostname.endsWith(".localhost")) {
    throw new ArticleFetchError("blocked_host", "Local addresses are not allowed.");
  }

  let records: { address: string }[];
  try {
    records = await dns.lookup(hostname, { all: true });
  } catch {
    throw new ArticleFetchError("invalid_url", `Could not resolve ${hostname}.`);
  }
  if (records.length === 0) {
    throw new ArticleFetchError("invalid_url", `Could not resolve ${hostname}.`);
  }
  if (records.some((r) => isBlockedAddress(r.address))) {
    throw new ArticleFetchError(
      "blocked_host",
      "That hostname resolves to a private or reserved address."
    );
  }
}

async function readCapped(res: Response): Promise<string> {
  const declared = Number(res.headers.get("content-length") ?? 0);
  if (declared && declared > MAX_BYTES) {
    throw new ArticleFetchError("http_error", "That page is too large to process.");
  }

  const reader = res.body?.getReader();
  if (!reader) return "";

  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > MAX_BYTES) {
      await reader.cancel();
      break;
    }
    chunks.push(value);
  }

  const merged = new Uint8Array(total > MAX_BYTES ? MAX_BYTES : total);
  let offset = 0;
  for (const chunk of chunks) {
    if (offset + chunk.byteLength > merged.length) {
      merged.set(chunk.subarray(0, merged.length - offset), offset);
      break;
    }
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder("utf-8", { fatal: false }).decode(merged);
}

/** Follows redirects manually so every hop can be re-validated. */
async function fetchHtml(startUrl: URL): Promise<{ html: string; finalUrl: string }> {
  let current = startUrl;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    await assertPublicHost(current);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

    let res: Response;
    try {
      res = await fetch(current.toString(), {
        redirect: "manual",
        signal: controller.signal,
        cache: "no-store",
        headers: {
          "User-Agent": USER_AGENT,
          Accept: "text/html,application/xhtml+xml",
          "Accept-Language": "en-US,en;q=0.9",
        },
      });
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        throw new ArticleFetchError("timeout", "That site took too long to respond.");
      }
      throw new ArticleFetchError("http_error", "Could not reach that URL.");
    } finally {
      clearTimeout(timer);
    }

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get("location");
      if (!location) {
        throw new ArticleFetchError("http_error", "That URL redirected without a target.");
      }
      current = parseUrl(new URL(location, current).toString());
      continue;
    }

    if (!res.ok) {
      const hint =
        res.status === 401 || res.status === 403
          ? " The site may be blocking automated readers or require a subscription."
          : "";
      throw new ArticleFetchError(
        "http_error",
        `That URL returned HTTP ${res.status}.${hint}`
      );
    }

    const contentType = res.headers.get("content-type") ?? "";
    if (contentType && !/text\/html|application\/xhtml|text\/plain/i.test(contentType)) {
      throw new ArticleFetchError(
        "not_html",
        "That link is not an HTML page. Paste the article text instead."
      );
    }

    return { html: await readCapped(res), finalUrl: current.toString() };
  }

  throw new ArticleFetchError("http_error", "That URL redirected too many times.");
}

function normalizeDate(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const value = raw.trim();
  if (!value) return null;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  // Reject implausible values (bad parses of unrelated numbers).
  const year = parsed.getUTCFullYear();
  if (year < 1990 || year > 2100) return null;
  return parsed.toISOString();
}

function extractJsonLdDate($: ReturnType<typeof load>): string | null {
  const blocks = $('script[type="application/ld+json"]').toArray();
  for (const block of blocks) {
    const raw = $(block).text();
    if (!raw.trim()) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      continue;
    }
    const queue: unknown[] = Array.isArray(parsed) ? [...parsed] : [parsed];
    while (queue.length) {
      const node = queue.shift();
      if (!node || typeof node !== "object") continue;
      const record = node as Record<string, unknown>;
      for (const key of ["datePublished", "dateCreated", "uploadDate"]) {
        const found = normalizeDate(
          typeof record[key] === "string" ? (record[key] as string) : null
        );
        if (found) return found;
      }
      if (Array.isArray(record["@graph"])) queue.push(...record["@graph"]);
    }
  }
  return null;
}

function extractPublishedDate($: ReturnType<typeof load>): string | null {
  const metaSelectors = [
    'meta[property="article:published_time"]',
    'meta[property="og:published_time"]',
    'meta[name="article:published_time"]',
    'meta[itemprop="datePublished"]',
    'meta[name="datePublished"]',
    'meta[name="publish-date"]',
    'meta[name="publishdate"]',
    'meta[name="pubdate"]',
    'meta[name="date"]',
    'meta[name="DC.date.issued"]',
    'meta[name="parsely-pub-date"]',
    'meta[property="article:modified_time"]',
  ];

  for (const selector of metaSelectors) {
    const found = normalizeDate($(selector).attr("content"));
    if (found) return found;
  }

  const jsonLd = extractJsonLdDate($);
  if (jsonLd) return jsonLd;

  const timeAttr = normalizeDate($("time[datetime]").first().attr("datetime"));
  if (timeAttr) return timeAttr;

  return null;
}

function extractText($: ReturnType<typeof load>): string {
  $(
    "script, style, noscript, iframe, svg, form, nav, aside, footer, header, " +
      "figure, figcaption, button, template, [aria-hidden='true']"
  ).remove();

  const candidates = [
    "article",
    "[role='main']",
    "main",
    ".article-body",
    ".articleBody",
    ".story-body",
    ".post-content",
    ".entry-content",
    "#article-body",
    "body",
  ];

  let best = "";
  for (const selector of candidates) {
    $(selector).each((_, element) => {
      const paragraphs = $(element)
        .find("p")
        .map((__, p) => $(p).text().trim())
        .toArray()
        .filter((t) => t.length > 40);
      const text = paragraphs.join("\n\n");
      if (text.length > best.length) best = text;
    });
    if (best.length > 1200) break;
  }

  if (!best) best = $("body").text();

  return best
    .replace(/\r/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, MAX_TEXT_CHARS);
}

export async function fetchArticle(rawUrl: string): Promise<FetchedArticle> {
  const url = parseUrl(rawUrl);
  const { html, finalUrl } = await fetchHtml(url);
  const $ = load(html);

  const text = extractText($);
  if (text.length < MIN_USABLE_CHARS) {
    throw new ArticleFetchError(
      "too_short",
      "Could not read enough article text from that page. It may be paywalled or script-rendered — paste the text instead."
    );
  }

  const title =
    $('meta[property="og:title"]').attr("content")?.trim() ||
    $("title").first().text().trim() ||
    $("h1").first().text().trim() ||
    null;

  const siteName =
    $('meta[property="og:site_name"]').attr("content")?.trim() ||
    new URL(finalUrl).hostname.replace(/^www\./, "");

  return {
    url: url.toString(),
    resolvedUrl: finalUrl,
    title: title || null,
    siteName: siteName || null,
    publishedDate: extractPublishedDate($),
    text,
    wordCount: text.split(/\s+/).filter(Boolean).length,
  };
}

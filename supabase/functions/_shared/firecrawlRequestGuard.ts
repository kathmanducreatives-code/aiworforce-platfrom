// WHAT THE BROWSER IS ALLOWED TO ASK FIRECRAWL TO FETCH.
//
// `firecrawl-scrape` runs with our credential, so the URL it is handed is a
// request made on our behalf by whoever is signed in. Two things follow:
//
//   * only http(s) — `file:`, `data:` and friends are not pages;
//   * never an address that is only meaningful from INSIDE our network.
//     Loopback, RFC-1918 ranges and the 169.254 link-local block (which is
//     where cloud metadata services live) are the classic SSRF targets. The
//     scraper is a third party, so the blast radius is smaller than an
//     in-process fetch — but a credentialled fetcher pointed at internal
//     addresses is a capability nobody asked for, and it costs nothing to
//     refuse.
//
// Pure, and exported on its own so the rules can be tested without starting a
// server.

/**
 * ADDRESSES FIRECRAWL ANSWERS THROUGH A PAID DATA PROVIDER instead of reading the page, by default
 * and at 1 to 40 credits each, charged again on every retry (docs.firecrawl.dev/billing, "Provider-
 * routed URLs", read 2026-12-30). An ordinary page costs 1. We never ask for one of these:
 * it would be a purchase of licensed personal data that nobody approved. LinkedIn's public job
 * pages are not routed and stay readable.
 */
export function providerRouted(raw: unknown): boolean {
  let u: URL;
  try { u = new URL(String(raw).trim()); } catch { return false; }
  const h = u.hostname.toLowerCase().replace(/\.$/, "");
  const on = (d: string) => h === d || h.endsWith(`.${d}`);
  if (on("linkedin.com")) return !/^\/jobs(\/|$)/i.test(u.pathname);
  return ["instagram.com", "tiktok.com", "x.com", "twitter.com"].some(on);
}
/** The refusal every caller reports, so a refused address never looks like an empty page. */
export const PROVIDER_ROUTED = "social_page_not_read";

export function allowedScrapeUrl(raw: unknown): URL | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  let u: URL;
  try { u = new URL(raw.trim()); } catch { return null; }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (h === "localhost" || h === "127.0.0.1" || h === "::1" || h.endsWith(".local")) return null;
  if (/^127\./.test(h)) return null;
  if (/^10\./.test(h)) return null;
  if (/^192\.168\./.test(h)) return null;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(h)) return null;
  if (/^169\.254\./.test(h)) return null;       // cloud metadata
  if (/^0\./.test(h) || h === "0.0.0.0") return null;
  if (providerRouted(u)) return null;
  return u;
}

/** The caller's prompt, bounded. A prompt is text, not a budget. */
export const MAX_PROMPT_CHARS = 1000;
export function boundedPrompt(raw: unknown): string | null {
  return typeof raw === "string" && raw.trim() ? raw.trim().slice(0, MAX_PROMPT_CHARS) : null;
}

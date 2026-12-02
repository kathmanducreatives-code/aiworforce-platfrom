// LISA · SOURCE QUALITY: what a source IS, and when two sources are really one (real-world engine,
// 2026-12-01). PURE, deterministic, no network.
//
//   normalizeUrl        the same page reached with tracking parameters, an AMP variant, a fragment,
//                       "www." or a trailing slash is ONE source
//   normalizeCompany    "Kestrel Fabrication, Inc." = "Kestrel Fabrication" = "The Kestrel Fabrication Co."
//   isWireService       PR Newswire, Business Wire, GlobeNewswire … carry the company's OWN release:
//                       an official announcement, never independent press
//   markSyndication     copies of the same text on several outlets are ONE origin: the first stays,
//                       later near-identical copies become `syndicated` and are never counted as
//                       independent corroboration (here AND in the database recount)
//   sourceClass         official_announcement · independent_reporting · provider_structured_data ·
//                       uncorroborated_third_party · ai_inference · synthetic_fixture

const TRACKING_PARAM = /^(utm_[a-z]+|fbclid|gclid|dclid|msclkid|mc_cid|mc_eid|_hsenc|_hsmi|hsctatracking|igshid|ref|ref_src|ref_url|cmpid|cmp|ncid|sr_share|share|src|source|output|outputtype|amp|s_kwcid|yclid|twclid|li_fat_id|trk|trkinfo|originalsubdomain)$/i;

/** A canonical form of a source URL: same page → same string. Null when it is not an http(s) URL. */
export function normalizeUrl(raw: string | null | undefined): string | null {
  let u: URL;
  try { u = new URL(String(raw ?? "").trim()); } catch { return null; }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  let host = u.hostname.toLowerCase().replace(/^www\./, "").replace(/^amp\./, "").replace(/^m\./, "");
  if (host.endsWith(".cdn.ampproject.org")) host = host.replace(/\.cdn\.ampproject\.org$/, "").replace(/-/g, ".");
  let path = u.pathname.replace(/\/+$/, "").replace(/\/amp$/i, "").replace(/\.amp(\.html?)?$/i, "$1") || "/";
  path = path.replace(/\/{2,}/g, "/");
  const kept = [...u.searchParams.entries()].filter(([k]) => !TRACKING_PARAM.test(k)).sort(([a], [b]) => a.localeCompare(b));
  const q = kept.length ? `?${kept.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("&")}` : "";
  return `https://${host}${path === "/" ? "" : path}${q}`;
}

const LEGAL_SUFFIX = /[,\s]+(incorporated|inc|llc|l\.l\.c|ltd|limited|corp|corporation|co|company|plc|gmbh|ag|sa|s\.a|bv|nv|pty|lp|llp)\.?$/i;
/** A company name as an identity: casing, punctuation, "&", leading "The" and legal suffixes removed. */
export function normalizeCompany(name: string | null | undefined): string {
  let s = String(name ?? "").normalize("NFKD").replace(/[̀-ͯ]/g, "").trim();
  s = s.replace(/^the\s+/i, "").replace(/&/g, " and ");
  for (let i = 0; i < 3; i++) s = s.replace(LEGAL_SUFFIX, "").trim();
  return s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, "-");
}

export const WIRE_SERVICES = [
  "prnewswire.com", "businesswire.com", "globenewswire.com", "accesswire.com", "einpresswire.com",
  "newswire.com", "prweb.com", "prnewswire.co.uk", "newsfilecorp.com", "issuewire.com", "openpr.com",
];
const WIRE_MARKER = /\((?:PR ?Newswire|BUSINESS WIRE|GLOBE ?NEWSWIRE|ACCESSWIRE|EIN Presswire|Newsfile Corp\.?)\)|\/PRNewswire\/|\/(?:GLOBE ?NEWSWIRE)\//i;

export function isWireService(domain: string): boolean {
  const d = domain.toLowerCase();
  return WIRE_SERVICES.some((w) => d === w || d.endsWith(`.${w}`));
}
/** A news page that is a reprint of a wire release (the dateline marks it). */
export function carriesWireMarker(text: string): boolean {
  return WIRE_MARKER.test(text);
}

function shingles(text: string, n = 3): Set<string> {
  const w = text.toLowerCase().replace(/\[test fixture\]/g, "").replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter(Boolean);
  const out = new Set<string>();
  for (let i = 0; i + n <= w.length; i++) out.add(w.slice(i, i + n).join(" "));
  return out;
}
/** Jaccard similarity of word 3-shingles (0..1). */
export function textSimilarity(a: string, b: string): number {
  const x = shingles(a), y = shingles(b);
  if (!x.size || !y.size) return 0;
  let inter = 0;
  for (const s of x) if (y.has(s)) inter++;
  return inter / (x.size + y.size - inter);
}
export const SYNDICATION_THRESHOLD = 0.6;
const words = (s: string) => s.split(/\s+/).filter(Boolean).length;

/**
 * Within ONE event's sources: a wire release is the company's official announcement
 * (`press_release`); a news page reprinting it (wire dateline, or near-identical text to a source
 * already kept) is `syndicated`. The first occurrence of a text keeps its class. Order matters:
 * official sources first, so a reprint is never preferred over the original.
 */
export function markSyndication<T extends { source_domain: string; source_type: string; excerpt: string; title?: string; description?: string }>(obs: T[]): T[] {
  const rank = (o: T) => (o.source_type === "company_site" ? 0 : isWireService(o.source_domain) ? 1 : 2);
  const ordered = [...obs].sort((a, b) => rank(a) - rank(b));
  const kept: T[] = [];
  return ordered.map((o) => {
    let source_type = o.source_type;
    const full = (x: T) => `${x.title ?? x.excerpt} ${x.description ?? ""}`;
    const text = full(o);
    if (source_type !== "company_site" && source_type !== "provider_structured" && source_type !== "job_board") {
      if (isWireService(o.source_domain)) source_type = "press_release";
      else if (carriesWireMarker(text)) source_type = "syndicated";
      // Whole text (headline + body), never the headline alone: outlets often reuse a release's
      // headline over their own reporting, which is still independent.
      else if (words(text) >= 12 && kept.some((k) => k.source_domain !== o.source_domain &&
        textSimilarity(full(k), text) >= SYNDICATION_THRESHOLD)) source_type = "syndicated";
    }
    const next = { ...o, source_type };
    kept.push(next);
    return next;
  });
}

export type SourceClass =
  | "official_announcement" | "independent_reporting" | "provider_structured_data"
  | "syndicated_copy" | "job_board_posting" | "synthetic_fixture" | "other";

export function sourceClass(sourceType: string, fixture: boolean): SourceClass {
  if (fixture) return "synthetic_fixture";
  switch (sourceType) {
    case "company_site": case "press_release": return "official_announcement";
    case "news": return "independent_reporting";
    case "provider_structured": return "provider_structured_data";
    case "job_board": return "job_board_posting";
    case "syndicated": return "syndicated_copy";
    default: return "other";
  }
}

export const SOURCE_CLASS_LABEL: Record<SourceClass, string> = {
  official_announcement: "Official company announcement",
  independent_reporting: "Independent reporting",
  provider_structured_data: "Structured provider data (job posting)",
  syndicated_copy: "Syndicated copy — not counted as independent",
  job_board_posting: "Job board posting",
  synthetic_fixture: "Synthetic test fixture — not market evidence",
  other: "Other source",
};

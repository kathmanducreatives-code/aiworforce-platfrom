// WHO A COMPANY SAYS IT SELLS TO, in its own words. PURE text work on untrusted input.
//
// This file gives QUOTATIONS, each with the page it stands on. It never says "this is a B2B company": businesses and private
// buyers can both be named on one site, and what that means for a customer's own rule is for ATLAS to decide. Lines about
// jobs, staff or giving name people without selling to them, and a line with a "not" in it can mean the opposite of its
// words: both are left out. Nothing found is not an answer either way.

import { statedFacets } from "../businessModelMatch.ts";
import { hostOf } from "./sites.ts";

/** `business`: the line names companies, trades or organisations as buyers. `private`: it names people who buy for themselves. */
export interface CustomerQuote { names: "business" | "private"; text: string }
/** One page, as it was read. `more`: pages of the same site that say more about its customers, by their address. */
export interface CustomerPage { url: string; host: string; quotes: CustomerQuote[]; more: string[]; seen_on: string; /** Its row in the evidence store. */ evidence_id?: string }

const MOST_PER_SIDE = 3, LINE = { min: 20, max: 320 };
const NOT_A_SALE = /\b(?:careers?|hiring|job openings?|apprentice\w*|internships?|(?:our|we have|team of) [\w ]{0,20}employees|scholarships?|donat\w*|charit\w*|non-?profits?|volunteer\w*|fundrais\w*|cookies?|privacy)\b/i;
const DENIES = /\b(?:not|no|never|without|nor|neither|cannot|isn't|aren't|don't|doesn't|won't|no longer)\b/i;
/** Words only, as a person would read them: no links, pictures, headings or table marks. */
const words = (markdown: string) => markdown.slice(0, 200_000).replace(/!\[[^\]]*\]\([^)]*\)/g, " ").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/<[^>]{0,500}>/g, " ").replace(/[*_`#>|]+/g, " ");

/** The lines of a page that name buyers, word for word. The first ones on the page, at most three for each kind of buyer. */
export function customerQuotes(markdown: string): CustomerQuote[] {
  const out: CustomerQuote[] = [], seen = new Set<string>();
  for (const line of words(markdown).split(/\n+|(?<=[.!?])\s+(?=[\p{Lu}"“])/u)) {
    const text = line.replace(/\s+/g, " ").trim(), key = text.toLowerCase();
    if (text.length < LINE.min || text.length > LINE.max || seen.has(key) || NOT_A_SALE.test(text) || DENIES.test(text.replace(/’/g, "'"))) continue;
    seen.add(key); const f = statedFacets([text]);
    for (const [facet, names] of [["business_customer", "business"], ["consumer_customer", "private"]] as const) if (f.has(facet) && out.filter((q) => q.names === names).length < MOST_PER_SIDE) out.push({ names, text });
  }
  return out;
}

const SAYS_WHO = ["who-we-serve", "customers", "clients", "industries", "markets", "sectors", "wholesale", "about", "who-we-are", "what-we-do", "our-story"];
const SAYS_NOTHING = /(?:^|[/-])(?:terms|privacy|policy|policies|customer-(?:service|support|care)s?|login|accounts?|cart|checkout|blogs?|news|press|careers?|jobs?|events?)(?=[/-]|$)|\.[a-z0-9]{2,5}$/;
/** Links of this page to pages of the SAME site whose address says that they are about its customers or about itself. Never another site. */
export function customerLinks(links: readonly unknown[], host: string): string[] {
  const found = new Map<string, number>();
  for (const l of links.slice(0, 2000)) {
    if (typeof l !== "string" || l.length > 300) continue;
    let u: URL; try { u = new URL(l); } catch { continue; }
    if (u.protocol !== "https:" || u.username || u.password || u.port || hostOf(u.hostname) !== host) continue;
    const path = u.pathname.toLowerCase().replace(/_/g, "-").replace(/\/+$/, ""), rank = SAYS_WHO.findIndex((w) => path.slice(path.lastIndexOf("/") + 1).includes(w));
    if (!path || rank < 0 || SAYS_NOTHING.test(path)) continue;
    const clean = `https://${u.hostname.toLowerCase()}${u.pathname.replace(/\/+$/, "")}`; if (!found.has(clean)) found.set(clean, rank);
  }
  return [...found].sort((a, b) => a[1] - b[1] || a[0].length - b[0].length || a[0].localeCompare(b[0])).slice(0, 4).map(([u]) => u);
}

export interface CustomerType {
  /** Word for word, each with the page it stands on and its stored statement. Both kinds are listed when both are named. */ quotes: (CustomerQuote & { url: string; seen_on: string; evidence_id: string | null })[];
  /** Pages that were read for it. A page without a quotation was read as well. */ read: string[];
  /** The site names businesses and private buyers. Nobody has decided what that means. */ both_named: boolean;
  /** How well it is known that this is the company's own site. */ site: string; site_status: "verified" | "supported";
}
/** What the settled site says. Null while it is open which site is theirs: then the words could be somebody else's. */
export function customerType(pages: readonly CustomerPage[], site: { value: string | null; status: string } | null | undefined, same: (a: string, b: string) => boolean): CustomerType | null {
  if (!site?.value || (site.status !== "verified" && site.status !== "supported")) return null;
  const mine = pages.filter((p) => same(p.host, site.value!)); if (!mine.length) return null;
  const quotes = mine.flatMap((p) => p.quotes.map((q) => ({ ...q, url: p.url, seen_on: p.seen_on, evidence_id: p.evidence_id ?? null }))), one = [...new Map(quotes.map((q) => [`${q.names}|${q.text.toLowerCase()}`, q])).values()];
  return { quotes: one, read: [...new Set(mine.map((p) => p.url))], both_named: new Set(one.map((q) => q.names)).size > 1, site: site.value, site_status: site.status };
}

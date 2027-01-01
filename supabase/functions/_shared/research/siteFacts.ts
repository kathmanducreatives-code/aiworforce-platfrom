// READ A PAGE FOR WHO OWNS IT. PURE text work on untrusted input: nothing here is run, followed or shown to a model.
// Two shapes of the same page: Firecrawl's answer (markdown, links, metadata) and plain HTML (a free read by a person).

import { isoCountry } from "../discoveryProviders/vocabulary.ts";
import { type SiteFacts, linkedinSlug } from "./identity.ts";

const MAX_TEXT = 200_000;
const plain = (s: string) => s.replace(/<(script|style|noscript|template)\b[\s\S]*?<\/\1\s*>/gi, " ").replace(/<!--[\s\S]*?-->/g, " ").replace(/<[^>]{0,2000}>/g, " ").replace(/&amp;/gi, "&").replace(/&(nbsp|#160);/gi, " ").replace(/&#0?39;|&rsquo;|&apos;/gi, "'").replace(/&quot;/gi, '"').replace(/\s+/g, " ").trim();
const uniq = (xs: (string | null | undefined)[]) => [...new Set(xs.map((x) => x?.replace(/\s+/g, " ").trim()).filter((x): x is string => !!x && x.length >= 2 && x.length <= 120))];
const str = (v: unknown): string | null => typeof v === "string" ? v : Array.isArray(v) && typeof v[0] === "string" ? v[0] : null;

/** "© 2026 Acme Inc. All rights reserved" → "Acme Inc". */
function copyrightHolders(text: string): string[] {
  return [...text.matchAll(/(?:©|\(c\)|copyright)\s*(?:©\s*)?(?:\d{4}\s*(?:[-–—]\s*(?:\d{4}|present))?\s*)?(?:by\s+)?([\p{L}\p{N}][^|©•·\n]{1,80}?)(?=\s*(?:[|•·\n©]|all rights|\.\s|,?\s*\d{4}|$))/giu)].slice(0, 5).map((m) => m[1].replace(/[\s.,]+$/, ""));
}
/** An address with a US state and ZIP code, or a UK postcode. Nothing looser: a country's name on a page is usually a market. */
function postalCountries(text: string): string[] {
  const out: string[] = [];
  if (/\b(?:A[LKZR]|C[AOT]|D[CE]|FL|GA|HI|I[ADLN]|K[SY]|LA|M[ADEINOST]|N[CDEHJMVY]|O[HKR]|PA|RI|S[CD]|T[NX]|UT|V[AT]|W[AIVY]),?\s+\d{5}(?:-\d{4})?\b/.test(text)) out.push("US");
  if (/\b[A-Z]{1,2}\d[A-Z\d]?\s\d[ABD-HJLNP-UW-Z]{2}\b/.test(text)) out.push("GB");
  return out;
}
const slugs = (links: readonly string[]) => uniq(links.map(linkedinSlug));

/** Organisations described by the page for search engines (schema.org). Only the page's own statement, read as data. */
function described(html: string): { names: string[]; countries: string[]; links: string[] } {
  const names: string[] = [], countries: string[] = [], links: string[] = [];
  const visit = (v: unknown, depth: number): void => {
    if (depth > 6 || !v || typeof v !== "object") return;
    if (Array.isArray(v)) { v.slice(0, 50).forEach((x) => visit(x, depth + 1)); return; }
    const o = v as Record<string, unknown>, type = [o["@type"]].flat().join(" ");
    if (/\b(Organization|Corporation|LocalBusiness|Store|Manufacturer|\w*Business)\b/.test(type)) {
      for (const k of ["name", "legalName", "alternateName"]) { const s = str(o[k]); if (s) names.push(s); }
      for (const a of [o.address].flat()) { const c = (a as Record<string, unknown> | null)?.addressCountry, code = isoCountry(str(c) ?? str((c as Record<string, unknown> | null)?.name) ?? ""); if (code) countries.push(code); }
      links.push(...[o.sameAs].flat().filter((x): x is string => typeof x === "string"));
    }
    if (o["@graph"]) visit(o["@graph"], depth + 1);
  };
  for (const m of [...html.matchAll(/<script\b[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script\s*>/gi)].slice(0, 10)) { try { visit(JSON.parse(m[1]), 0); } catch { /* not readable: nothing is taken from it */ } }
  return { names, countries, links };
}

export function factsFromHtml(i: { url: string; landed: string | null; status: number; html: string }): SiteFacts {
  const html = i.html.slice(0, 3_000_000), d = described(html), text = plain(html).slice(0, MAX_TEXT);
  const metas = [...html.slice(0, 200_000).matchAll(/<meta\b[^>]*>/gi)].map((m) => m[0]).filter((t) => /\b(?:property|name)=["']?(?:og:site_name|application-name)\b/i.test(t)).map((t) => /\bcontent=(?:"([^"]*)"|'([^']*)')/i.exec(t)).map((m) => m && plain(m[1] ?? m[2]));
  const title = plain(/<title\b[^>]*>([\s\S]{0,400}?)<\/title/i.exec(html)?.[1] ?? "");
  return { url: i.url, landed: i.landed, status: i.status, names: uniq([...d.names, ...metas, ...copyrightHolders(text)]), linkedin: slugs([...d.links, ...[...html.matchAll(/\bhref=["']([^"']{10,300})["']/gi)].map((m) => m[1])]), countries: uniq([...d.countries, ...postalCountries(text)]), text: `${title} ${text}`.trim() };
}

/** Firecrawl's `/v2/scrape` document with `formats: ["markdown", "links"]` and the whole page, footer included. */
export function factsFromDocument(url: string, doc: { markdown?: unknown; links?: unknown; metadata?: Record<string, unknown> | null } | null | undefined): SiteFacts {
  const m = doc?.metadata ?? {}, text = (str(doc?.markdown) ?? "").slice(0, MAX_TEXT), links = (Array.isArray(doc?.links) ? doc!.links as unknown[] : []).filter((x): x is string => typeof x === "string").slice(0, 2000);
  const status = Number(m.statusCode);
  return { url, landed: str(m.url), status: doc && Number.isFinite(status) ? status : doc ? 200 : 0, names: uniq([str(m.ogSiteName) ?? str(m["og:site_name"]), ...copyrightHolders(text)]), linkedin: slugs([...links, ...[...text.matchAll(/\]\((https?:\/\/[^)\s]{5,300})\)/g)].map((x) => x[1])]), countries: postalCountries(text), text: `${str(m.title) ?? ""} ${text}`.trim() };
}

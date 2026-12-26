// TWO-SOURCE INDUSTRY VERIFICATION (2026-12-26). Off unless LEAD_PIPELINE_TWO_SOURCE_INDUSTRY is on.
//
// A LinkedIn label alone proves no industry: of 75 recorded companies labelled "… Manufacturing", 16 make
// nothing (car dealers, a pharmacy hub). A sentence on a website alone may belong to another company. This
// rule needs BOTH, about the same company:
//
//   1. the company record (identity matched by its LinkedIn page) declares an industry on the reviewed
//      list for the requested sector; and
//   2. a page on the website THAT RECORD names says, in the company's own voice, that it does that work,
//      and the quote is a verbatim part of the page.
//
// Either one missing, or anything said against it → the company stays PENDING. Nothing here ever rejects
// a company, and no model is asked. Only the four plain sectors below are supported: a narrower request
// ("industrial distribution", "aerospace manufacturers") is not proven by a broad sector.
import type { EvidenceItem } from "../candidateObservation.ts";
import { authorityForEvidence, authorityRecord, statusForAuthority } from "../evidenceAuthority.ts";
import { canonicalDomain } from "./identity.ts";

export const TWO_SOURCE_INDUSTRY_FLAG = "LEAD_PIPELINE_TWO_SOURCE_INDUSTRY" as const;
export const TWO_SOURCE_INDUSTRY_VERSION = "two-source-industry-1" as const;
export type Sector = "manufacturing" | "distribution" | "field_services" | "contracting";
export type IndustryStatus = "verified" | "record_only" | "website_only" | "contradicted" | "unknown";

/** The whole phrase must BE the sector: "software for manufacturers" and "industrial distribution" are not. */
const REQUEST: Readonly<Record<Sector, RegExp>> = {
  manufacturing: /^(?:manufacturing|manufacturers?)$/,
  distribution: /^(?:distribution|distributors?|wholesale|wholesalers?|wholesale (?:and |& )?distribut(?:ion|ors?))$/,
  field_services: /^(?:commercial )?field[- ]services?(?: providers?)?$/,
  contracting: /^(?:contracting|contractors?|trade contract(?:ing|ors?))$/,
};
const TAIL = /\s+(?:companies|company|businesses|firms?|industry|sector)$/;

export function sectorOf(value: unknown): Sector | null {
  const v = String(value ?? "").trim().toLowerCase().replace(/\s+/g, " ").replace(TAIL, "");
  return (Object.keys(REQUEST) as Sector[]).find((s) => REQUEST[s].test(v)) ?? null;
}

const CONTRACTOR_LABELS = ["Construction", "Building Construction", "Nonresidential Building Construction", "Residential Building Construction",
  "Utility System Construction", "Highway, Street, and Bridge Construction", "Specialty Trade Contractors", "Building Structure and Exterior Contractors",
  "Building Equipment Contractors", "Building Finishing Contractors"];
const MAKER_LABELS = ["Fabricated Metal Products", "Metal Treatments", "Shipbuilding", "Computer Networking Products"];
const FIELD_LABELS = ["Facilities Services", "Commercial and Industrial Machinery Maintenance", "Electronic and Precision Equipment Maintenance",
  "Repair and Maintenance", "Building Equipment Contractors", "Specialty Trade Contractors", "Security Systems Services", "IT System Installation and Disposal"];

/** Does the record's declared industry agree with the sector? A reviewed list, never a guess. */
export function labelAgrees(sector: Sector, label: string | null | undefined): boolean {
  const l = String(label ?? "").trim();
  switch (sector) {
    case "manufacturing": return /(?:^| )Manufacturing$/.test(l) || MAKER_LABELS.includes(l);
    case "distribution": return /^Wholesale\b/.test(l);
    case "field_services": return FIELD_LABELS.includes(l);
    case "contracting": return CONTRACTOR_LABELS.includes(l);
  }
}

// ── the company's own words ─────────────────────────────────────────────────
const MAKE = "(?:manufactures?|fabricates?)";
/** What a "we are …" sentence calls the company, and what a "we …" sentence says it does. */
const NOUN: Readonly<Record<Sector, string>> = {
  manufacturing: "(?:manufacturers?|fabricators?|manufacturing company|(?:manufacture|production) of)",
  distribution: "(?:distributors?|wholesalers?)",
  field_services: "(?:field[- ]services? (?:company|provider|organi[sz]ation|contractor)|(?:mechanical|maintenance|repair|hvac|equipment)[\\w ,&/-]{0,30}services? (?:company|provider|contractor))",
  contracting: "(?:contractors?|contracting (?:company|firm)|construction (?:company|firm)|(?:general|commercial) builders?)",
};
const DOES: Readonly<Record<Sector, RegExp[]>> = {
  manufacturing: [new RegExp(`\\bWE (?:(?!not\\b|don['’]t\\b|help\\b)[\\w&'’-]+,? ){0,5}?${MAKE}\\b`, "i"), new RegExp(`\\bWE (?:(?:have been|['’]ve been|has been) (?:\\w+ ){0,2}?(?:manufactur|fabricat)ing|(?:have|has) (?:\\w+ ){0,1}?(?:manufactur|fabricat)ed)\\b`, "i"),
    /\bWE designs?,? (?:\w+,? ){0,2}?(?:and|&) (?:produces?|builds?|makes?)\b(?!.{0,60}\b(?:software|websites?|apps?|brands?|homes|teams|campaigns|experiences)\b)/i, new RegExp(`\\bOUR (?:[\\w,-]+ ){0,4}(?:manufacturing|production|fabrication) (?:facility|facilities|plants?)\\b`, "i"),
    new RegExp(`\\b(?:manufactured|fabricated|made|produced) (?:\\w+ ){0,2}(?:in|at) (?:OUR) `, "i")],
  distribution: [/\bWE (?:\w+,? ){0,3}?(?:distribute|wholesale)s?\b/i, /\bWE stocks? (?:and|&) distributes?\b/i],
  field_services: [/\bWE (?:\w+,? ){0,4}?(?:provides?|offers?|delivers?|performs?) (?:[\w,&/-]+ ){0,8}?(?:on-?site|field|preventive|emergency|24\/7|repair|maintenance) (?:[\w,&/-]+ ){0,4}?services?\b/i,
    /\bWE (?:\w+,? ){0,3}?(?:install|service|maintain|repair)s?,? (?:[\w,&/-]+ ){0,4}?(?:and|&) (?:install|service|maintain|repair)s?\b/i,
    /\bOUR (?:[\w,-]+ ){0,4}(?:field|service) technicians\b/i],
  contracting: [/\bWE (?:(?!to\b)\w+,? ){0,3}?(?:provides?|performs?|offers?) (?:[\w,&/-]+ ){0,10}?(?:construction|contracting|excavation|roofing|demolition) services\b(?!.{0,40}\b(?:software|staffing)\b)/i, /\bWE (?:(?!to\b)\w+,? ){0,3}?(?:self-perform|builds? and renovates?|constructs?)\b/i],
};
/** Words between "is a …" and the noun that make it about someone else ("a supplier TO manufacturers"). */
const ABOUT_OTHERS = /\b(?:to|for|serv(?:ing|es?)|help\w*|with|by|from|between|than|like|representing|represents?|representatives?|partner\w*|dealers?|dealership|authori[sz]ed|consult\w*|software|platform|insur\w*|staffing|recruit\w*|market\w*|not|former\w*)\b/i;
/** Right after the noun: "manufacturer's representative", "contractor software". */
const AFTER_NOUN = /^(?:['’]s?\b|s['’]|\s+(?:reps?\b|representatives?|software|insurance|marketing|staffing|directory|marketplace|platform|leads\b))/i;
/** The company says it is something else, or says it does not do this. */
const DENIES: Readonly<Record<Sector, RegExp>> = {
  manufacturing: /\b(?:SELF_IS (?:[\w,'’&-]+ ){0,6}(?:dealer(?:ship)?s?|manufacturers?['’]?s? rep(?:resentative)?s?|retailer|pharmacy|staffing (?:firm|agency|company)|software company|consult(?:ancy|ing firm))|WE (?:do not|don['’]t|does not|doesn['’]t) manufacture)\b/i,
  distribution: /\b(?:SELF_IS not (?:an? )?(?:distributor|wholesaler)|SELF_IS (?:[\w,'’&-]+ ){0,6}(?:software company|marketplace (?:for|that|where)|consult(?:ancy|ing firm))|WE (?:do not|don['’]t) (?:distribute|wholesale))\b/i,
  field_services: /\b(?:field service (?:management )?(?:software|platform|app)|SELF_IS (?:[\w,'’&-]+ ){0,6}(?:software company|staffing (?:firm|agency|company)))\b/i,
  contracting: /\b(?:(?:software|app|platform|insurance|marketing|leads) for (?:[\w-]+ ){0,2}contractors|SELF_IS (?:[\w,'’&-]+ ){0,6}(?:software company|staffing (?:firm|agency|company)|marketplace (?:for|that|where)|directory|(?:trade|industry) association|not-for-profit))\b/i,
};

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const LEGAL = /[,.]?\s+(?:inc|llc|l\.l\.c|ltd|corp|corporation|co|company|lp|llp|plc|gmbh)\.?$/i;
/** The company's name as a sentence would write it, or null when it is too short to recognise. */
function nameForm(name: string | null): string | null {
  let n = String(name ?? "").trim();
  for (let i = 0; i < 2; i++) n = n.replace(LEGAL, "").trim();
  return n.replace(/[^\p{L}\p{N}]/gu, "").length >= 3 ? n : null;
}

/** What a company also calls itself: "LFG" for LFG Manufacturing, "SMP" for Standard Motor Products. */
function shortForms(n: string | null): string[] {
  const w = (n ?? "").split(/\s+/).filter((x) => /[\p{L}\p{N}]/u.test(x));
  if (w.length < 2) return [];
  const initials = w.map((x) => x[0]).join("").toUpperCase();
  const GENERIC = /^(?:american?|united|national|general|advanced|precision|industrial|first|new|north|south|east|west|great|all|the|superior|custom|global|international|standard|quality|professional|metal|steel|electric|mechanical)$/i;
  return [...(w[0].length >= 3 && !GENERIC.test(w[0]) ? [w[0]] : []), ...(initials.length >= 3 && /^[A-Z]+$/.test(initials) ? [initials] : [])];
}

/** Sentences and lines of a page, each an exact piece of its text. */
function sentences(text: string): string[] {
  return text.split(/(?<=[.!?])\s+|\s*\n+\s*/).map((s) => s.trim()).filter((s) => s.length >= 12 && s.length <= 420);
}

export interface SitePage { url: string; text: string }
export interface OwnWords { says: "yes" | "no" | "silent"; quote: string | null; url: string | null }

/** What the company's own pages say about ONE sector. A denial anywhere wins over a claim. */
export function ownWords(sector: Sector, name: string | null, pages: readonly SitePage[]): OwnWords {
  const nf = nameForm(name);
  const short = shortForms(nf).map(esc);
  const self = nf ? `(?:we|(?:${[esc(nf), ...short].join("|")})(?:[,.]? (?:inc|llc|ltd|corp|co|company|corporation)\\b\\.?)?(?: \\([^)]{1,40}\\))?,?)` : "we";
  const is = `(?:${self}(?:,[^,]{2,60},)? (?:is|are|has been|have been|was founded as|began as|['’]re)|we['’]re)`;
  const our = nf ? `(?:our|${esc(nf)}['’]s?)` : "our";
  // One pass, so a company called "WEBER" is not itself read as a placeholder.
  const fill = (re: RegExp) => new RegExp(re.source.replace(/SELF_IS|\bWE\b|\bOUR\b|(?<=\\b)(?:WE|OUR)/g, (x) => x === "SELF_IS" ? is : x === "WE" ? self : our), "iu");
  const noun = new RegExp(`(?:\\b${is}|^(?:as|founded as|established as)) (?:proud(?:ly)? |now |also |today )?(?:an?|the|one of(?: the)?|(?:north )?america['’]s)?\\s?((?:[\\p{L}\\p{N}.,&/'’()-]+ ){0,12}?)${NOUN[sector]}`, "iu");
  const headline = new RegExp(`^((?:[\\p{L}&/-]+,? ){0,4}?)${NOUN[sector]} (?:of|since|in|serving)\\b`, "iu");
  const does = DOES[sector].map(fill), denies = fill(DENIES[sector]);
  let yes: { quote: string; url: string } | null = null;
  for (const p of pages) for (const s of sentences(p.text)) {
    if (denies.test(s)) return { says: "no", quote: s, url: p.url };
    if (yes || /\?$/.test(s)) continue;
    const m = noun.exec(s) ?? headline.exec(s);
    const named = !!m && !ABOUT_OTHERS.test(m[1] ?? "") && !AFTER_NOUN.test(s.slice(m.index + m[0].length));
    if (named || does.some((re) => re.test(s))) yes = { quote: s, url: p.url };
  }
  return yes ? { says: "yes", ...yes } : { says: "silent", quote: null, url: null };
}

/** The pages must name the company: a parked or unrelated site on the record's address proves nothing. */
function siteNamesCompany(name: string | null, domain: string, pages: readonly SitePage[]): boolean {
  const words = (nameForm(name) ?? "").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 3);
  if (!words.length) return false;
  const text = pages.map((p) => p.text).join(" ").toLowerCase();
  const label = domain.split(".")[0];
  return text.includes(words.join(" ")) || (text.includes(words[0]) && label.includes(words[0]));
}

export interface IndustryRecord {
  /** The record's industry item, as the shared normalizer made it. Its identity item must be proven. */
  item: EvidenceItem | null;
  identityProven: boolean;
  name: string | null;
  /** The website the record itself names. */
  domain: string | null;
}
export interface IndustryFinding {
  status: IndustryStatus;
  /** The requested phrases both sources support. */
  verified: string[];
  label: string | null; quote: string | null; url: string | null;
  reason: string;
  /** The record's industry item, lifted to proven. Null unless verified. */
  item: EvidenceItem | null;
}

/** Decide the requested sectors from the company record and the company's own pages. */
export function verifyIndustry(required: readonly string[], record: IndustryRecord, pages: readonly SitePage[], now: Date): IndustryFinding {
  const label = record.item?.value ? String(record.item.value) : null;
  const none = (status: IndustryStatus, reason: string, w?: OwnWords): IndustryFinding =>
    ({ status, verified: [], label, quote: w?.quote ?? null, url: w?.url ?? null, reason, item: null });
  const wanted = required.map((v) => ({ v, s: sectorOf(v) })).filter((x): x is { v: string; s: Sector } => !!x.s);
  if (!wanted.length) return none("unknown", "this industry has no reviewed two-source rule");
  if (!record.identityProven || !record.domain) return none("unknown", "the company record does not prove which company and website this is");
  // ONLY THE WEBSITE THE RECORD NAMES. A page from another address is not this company's own words.
  const own = pages.filter((p) => canonicalDomain(p.url) === canonicalDomain(record.domain!) && p.text.trim());
  const named = siteNamesCompany(record.name, canonicalDomain(record.domain) ?? "", own);
  let best: IndustryFinding | null = null;
  const verified: { v: string; w: OwnWords }[] = [];
  for (const { v, s } of wanted) {
    const agrees = labelAgrees(s, label);
    const w: OwnWords = named ? ownWords(s, record.name, own) : { says: "silent", quote: null, url: null };
    if (agrees && w.says === "yes") { verified.push({ v, w }); continue; }
    const f = w.says === "no" ? none("contradicted", `the company's own website argues against "${v}"; kept for review`, w)
      : agrees ? none("record_only", `the company record says "${label}", but ${!own.length ? "its website could not be read" : !named ? "the website does not name the company" : `its website does not say it does ${v.toLowerCase()} itself`}; one source is not enough`, w)
      : w.says === "yes" ? none("website_only", `the company's website supports "${v}", but its record says ${label ? `"${label}"` : "nothing"}; kept for review`, w)
      : none("unknown", `neither the company record nor its website supports "${v}"`, w);
    const rank = { contradicted: 3, record_only: 2, website_only: 1, unknown: 0, verified: 4 } as const;
    if (!best || rank[f.status] > rank[best.status]) best = f;
  }
  if (!verified.length || !record.item) return best!;
  const a = authorityForEvidence({ claim: "industry", source: record.item.source.actor, field: "industry_taxonomy", observed_at: record.item.observed_at,
    quality: { two_source_industry: true }, now });
  const { quote, url } = verified[0].w;
  const phrases = verified.map((x) => x.v);
  return { status: "verified", verified: phrases, label, quote, url,
    reason: `the company record says "${label}" and the company's own website says so too`,
    item: { ...record.item, value: `${phrases.join(", ")} (${label})`, status: statusForAuthority(a.authority), authority: authorityRecord(a),
      confidence: a.authority === "proven" ? "medium" : "low", source: { ...record.item.source, url, excerpt: quote!.slice(0, 280) } } };
}

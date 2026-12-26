// LISA V2.2 · CANDIDATE IDENTITY — is a headline-derived name a company, or something else?
//
// THE DEFECT (Brain TEST, 2026-12-09): headline parsing produced canonical "companies" named
// Group, Energy, Technology, Slated, Oobotic and Trump Administration. The extractor takes the
// capitalised words before an event verb; nothing asked whether those words NAME a company.
//
// THE RULE. A name is a `candidate` only when it looks like an organisation AND the hit itself
// supports it (it recurs, or the page is on a domain that spells it). Everything else is
// `unresolved` — with what it looks like (a government announcer, a publisher, a generic word).
// An unresolved name is NOT dropped here: a government announcement or a trade-press article
// may name a genuine prospect in its body, so the hit stays a candidate for bounded source
// reading. It simply can never become a canonical company identity without source evidence.
//
// General by construction: role words and grammar, never company names. PURE.

import type { CandidateIdentity } from "./types.ts";

/** Government bodies and officials announce projects; they are never the prospect. */
// "Federal" names a government body — except in a chartered institution's legal name ("Lakeshore Federal
// Credit Union", "First Federal Savings"), which is a commercial prospect, not the state.
/** "KPS Capital Partners", "Mill Point Capital": named in most funding news, and not the company that got the money. */
const INVESTOR = /\b(?:Equity|Capital|Venture|Growth)\s+(?:Partners|Management|Advisors|Group)$|\b(?:Private|Growth|Point|Hill|Bridge|Street|Creek|Lake|Ridge|River|Rock) Capital$|\bVentures$|\bPrivate Equity$/i;
const GOVERNMENT = /\b(administration|government|governor|governor's office|department|dept\.?|ministry|minister|agency|commission|authority|council|county|city of|state of|white house|congress|senate|legislature|mayor|municipality|economic development|development corporation|chamber of commerce|federal(?! (?:credit unions?|savings|bank|home loan bank))|officials?|lawmakers|regulators?)\b/i;
/** Words that describe a kind of business or a corporate division, not one organisation. */
const CATEGORY_WORDS = new Set([
  "group", "groups", "energy", "technology", "technologies", "tech", "industries", "industry", "holdings", "systems", "solutions",
  "manufacturing", "manufacturer", "manufacturers", "automotive", "aerospace", "logistics", "materials", "chemicals",
  "pharmaceuticals", "pharma", "semiconductors", "semiconductor", "electronics", "robotics", "steel", "foods", "food",
  "partners", "ventures", "capital", "international", "global", "worldwide", "americas", "north", "south", "east", "west",
  "company", "companies", "corp", "inc", "llc", "the", "unit", "division", "subsidiary", "plant", "factory", "facility",
]);
/** Sentence-initial words that are grammar, not names ("Slated to open", "Planned expansion …"). */
const NON_NAME_LEAD = /^(?:slated|planned|expected|proposed|announced|approved|located|scheduled|set|due|poised|plans|new|major|another|local|area|regional|sources|report|reports|analysis|opinion|exclusive|watch|video|photos?|update|breaking|today|this|these|those|its|their|our)$/i;
/** Publisher-like words: the article's outlet is not the company it reports on. */
const PUBLISHER = /\b(news|times|journal|post|herald|tribune|gazette|daily|weekly|magazine|review|wire|press|reuters|bloomberg|associated press|ap|insider|today|report|chronicle|observer|dispatch|courier|register|business (?:journal|times))\b/i;

/** Acronyms and surnames that announce appointments and projects without being a company. */
const AGENCY = /^(?:NASA|EPA|FDA|USDA|OSHA|DOE|DOD|DOT|DOL|GSA|SBA|NIST|NAM|FEMA|UAW|AFL|GOP|USA|TVA|Trump|Biden)$/i;

/** An article about many companies has no one subject: "5 Manufacturers Break Ground", "New Product Roundup". */
export const ROUNDUP = /^\W*(?:\d+|two|three|four|five|six|seven|eight|nine|ten|the \d+|top)\s+(?:\p{L}+\s+){0,3}(?:manufacturers|companies|firms|plants?|factories|openings|investments|projects|distributors|contractors|businesses|ways|things)\b|\bround-?up\b|\byear in review\b|\b(?:manufacturers|companies|firms) (?:launch|break|ramp|plan|expand|announce|invest|are)\b|\brecent (?:investments|expansions|news)\b|^\W*new (?:u\.?s\.? )?(?:manufacturing |industrial )?(?:plants|factories|facilities|operations) (?:announced|unveiled|opening|coming)\b/iu;

/** Grammar and leftovers no company is called: "We're", "Million Alabama Factory", two sentences run together. */
const NOT_A_NAME = /^(?:(?:we|i|you|they|it|he|she|who|what|that|there|here|let)['’](?:re|ve|ll|s|d|m)|we|our|they|you)\b|^(?:million|billion|trillion)\b|\p{L}{6,}\.\s+\p{L}/iu;
/** A trade body whose officers and reports make news. It is not a company to sell to. */
const TRADE_BODY = /\b(?:(?<!savings )association|federation|chamber of commerce|trade council|society of|institute of)\b/i;

const words = (s: string) => s.split(/\s+/).filter(Boolean);
const compact = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** The registrable label of a host ("www.bayer.com" → "bayer", "news.framery.fi" → "framery"). */
export function domainLabel(domain: string | null | undefined): string {
  const parts = String(domain ?? "").toLowerCase().replace(/^www\./, "").split(".").filter(Boolean);
  if (parts.length < 2) return parts[0] ?? "";
  // co.uk, com.au, …: the label before a two-part public suffix.
  const twoPart = parts.length >= 3 && /^(co|com|org|net|gov|ac)$/.test(parts[parts.length - 2]);
  return parts[parts.length - (twoPart ? 3 : 2)] ?? "";
}

/**
 * The company's own website, when the page it was reported on IS that website (bayer.com for "Bayer",
 * investors.lockheedmartin.com for "Lockheed Martin", jnj.com for "Johnson & Johnson"); else null.
 * Stricter than source typing on purpose: ATLAS uses a stored website to identify the company, so the
 * host must spell the WHOLE name (a first word alone — "future.com" for "Future Form" — is not enough;
 * initials only for an "&" name).
 */
export function ownSiteDomain(name: string | null | undefined, sourceDomain: string | null | undefined): string | null {
  const host = String(sourceDomain ?? "").toLowerCase().replace(/^www\./, "");
  const label = domainLabel(host);
  const n = String(name ?? "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/,?\s+(?:Inc|Ltd|LLC|Corp|Corporation|Co|Company|GmbH|plc)\.?$/i, "").trim();
  if (label.length < 3 || !n || !host.includes(".")) return null;
  const initials = /\s(?:&|and)\s/i.test(n) ? words(n).map((x) => (/^(?:&|and)$/i.test(x) ? "n" : compact(x)[0] ?? "")).join("") : "";
  if (compact(n) !== label && initials !== label) return null;
  return host.slice(host.lastIndexOf(`${label}.`));
}

/**
 * Assess a headline-derived name against the hit it came from. `text` is the hit's own title and
 * snippet; `sourceDomain` the page's host.
 */
export function assessCandidateName(name: string | null, ctx: { text: string; sourceDomain: string | null }): CandidateIdentity {
  const n = String(name ?? "").trim();
  if (!n) return { status: "unresolved", role_hint: "generic", reason: "no name before an event verb" };
  const w = words(n);
  if (NOT_A_NAME.test(n)) return { status: "unresolved", role_hint: "generic", reason: `"${n}" is part of a sentence, not a name` };
  if (TRADE_BODY.test(n)) return { status: "unresolved", role_hint: "generic", reason: `"${n}" is a trade body, not a company` };
  // "X acquires a majority stake in Y": X is the buyer; Y is the company the money went to.
  if (new RegExp(`(?:^|[.:]\\s+)${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:\\s*\\([^)]{1,40}\\))?\\s+(?:(?:has|have|to|agrees?|agreed|will|today)\\s+){0,3}(?:acquires?|acquired|buys?|bought|takes?|took|makes?|made)\\s+(?:an?\\s+)?(?:new\\s+|significant\\s+)?(?:majority|minority|controlling|strategic|equity)\\s+(?:stake|interest|investment)\\b`, "i").test(ctx.text)) {
    return { status: "unresolved", role_hint: "generic", reason: `"${n}" is the buyer of a stake; the company it invests in is the prospect` };
  }
  if (GOVERNMENT.test(n)) return { status: "unresolved", role_hint: "government", reason: "a government body or official announces projects; it is not the prospect" };
  if (INVESTOR.test(n)) return { status: "unresolved", role_hint: "generic", reason: `"${n}" reads as an investor announcing a deal or a fund; the company it backs is the prospect` };
  if (w.every((x) => CATEGORY_WORDS.has(x.toLowerCase().replace(/[^a-z]/g, "")))) {
    return { status: "unresolved", role_hint: "generic", reason: `"${n}" is a category or division word, not an organisation` };
  }
  if (NON_NAME_LEAD.test(w[0])) return { status: "unresolved", role_hint: "generic", reason: `"${w[0]}" is grammar at the start of a sentence, not a name` };
  const label = domainLabel(ctx.sourceDomain);
  const onOwnSite = label.length >= 3 && (compact(n) === label || compact(n).startsWith(label) || label.startsWith(compact(w[0])) && compact(w[0]).length >= 4);
  if (!onOwnSite && PUBLISHER.test(n) && w.length <= 4) return { status: "unresolved", role_hint: "publisher", reason: "looks like the publishing outlet, not the company reported on" };
  if (onOwnSite) return { status: "candidate", role_hint: "company", reason: null };
  // A single-word name must be supported by the hit itself: it recurs, or appears as a possessive/subject again.
  if (w.length === 1) {
    const re = new RegExp(`\\b${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "g");
    const hits = (ctx.text.match(re) ?? []).length;
    // A legal form is the text itself calling the word an organisation ("Westerman Inc. to create 135 jobs").
    const legal = new RegExp(`\\b${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")},?\\s+(?:Inc|LLC|Corp|Corporation|Ltd|GmbH)\\b`).test(ctx.text);
    // A brand spelled as one ("MetalTek", "ESAB") opening its own headline as the subject of a corporate act, or
    // any word that names a corporate officer ("Engel names … chief production officer"): only organisations do that.
    const e = n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), head = ctx.text.slice(0, 220), shouting = /^[^a-z]{25}/.test(head);
    const brand = !shouting && !AGENCY.test(n) && (/^\p{Lu}[\p{Ll}\d]+\p{Lu}[\p{L}\d]*$/u.test(n) || /^\p{Lu}{3,}$/u.test(n)) && new RegExp(`^${e}\\s+(?:names?|appoints?|promotes?|launches|introduces|unveils|debuts|announces|opens|expands|acquires|adds|invests|hires|raises|secures|completes|breaks|plans|to\\s+\\w+)\\b`, "i").test(head);
    const officer = !AGENCY.test(n) && new RegExp(`^${e}\\s+(?:names|appoints|promotes|hires|taps|announces)\\s+[^.]{3,80}?\\b(?:CEO|COO|CFO|chief (?:executive|operating|financial|commercial|production|manufacturing|revenue|supply chain|information|technology)(?: officer)?)\\b`, "i").test(head);
    if (hits < 2 && !legal && !brand && !officer) return { status: "unresolved", role_hint: "generic", reason: `single word "${n}" appears once and no source domain supports it` };
  }
  return { status: "candidate", role_hint: "company", reason: null };
}

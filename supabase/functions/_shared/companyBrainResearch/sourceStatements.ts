// WHAT A PAGE ACTUALLY SAYS, WITH THE SENTENCE THAT SAYS IT.
//
// The understanding pass turns pages into labels. To compare two sources, or to
// show a person where a value came from, the sentence and its page are needed as
// well. Each statement here is a value found verbatim in a quoted sentence; when
// no sentence carries it, there is no statement. Pure.

import type { FirecrawlPage } from "./types.ts";
import { classifyPage } from "./pageClassifier.ts";

export interface SourceStatement { value: string; quote: string; url: string }
export type StatementKey = "description" | "serves" | "location" | "founded" | "business_model" | "features" | "pricing" | "integrations" | "proof";
export type SourceStatements = Partial<Record<StatementKey, SourceStatement>>;

const MAX_QUOTE = 220;
const squash = (s: string) => s.replace(/\s+/g, " ").trim();

/** Sentences of a page's own prose: no code, images, link targets or markdown marks. */
export function pageSentences(text: string | null | undefined): string[] {
  return String(text ?? "")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[#*>`|_]/g, " ")
    .split(/(?<=[.!?])\s+|\n+/)
    .map(squash)
    .filter((s) => s.length >= 12 && s.length <= 400);
}

const AUDIENCE = "([A-Za-z][A-Za-z0-9&'’/ -]{2,58}?)";
const AUDIENCE_END = "(?=\\s+(?:who|that|which|with|to|across|worldwide|stay|run|grow|manage|find|get|save|keep|plan|build|need|before|and (?:their|the))\\b|[,.;:!?()]|$)";
const SERVES_RES = [
  new RegExp(`\\b(?:built|made|designed|created|software|platform|tools?|solutions?|app) (?:just |only |specially |especially )?for ${AUDIENCE}${AUDIENCE_END}`, "i"),
  new RegExp(`\\b(?:we|which|that) (?:help|serve|support)s? ${AUDIENCE}${AUDIENCE_END}`, "i"),
  new RegExp(`\\bhelp(?:s|ing) ${AUDIENCE}${AUDIENCE_END}`, "i"),
];
const NOT_AN_AUDIENCE = /^(?:you|your|yourself|them|it|this|that|these|those|all|any|every|free|more|less|a|an|the|our|us|everyone|anyone|people|teams?|companies|businesses|customers?|work|life|today|tomorrow|now|good|example|instance|go|sale|use)\b(?:\s*$|\s+(?:one|day|time|month|year|work)\b)/i;

/** Who a text says it is for, in its own words. */
export function audienceIn(text: string): { value: string; quote: string } | null {
  for (const re of SERVES_RES) {
    for (const s of pageSentences(text)) {
      const v = squash(s.match(re)?.[1] ?? "").replace(/^(?:the|our|your|busy|modern|small|growing)\s+(?=\w+\s+\w)/i, "");
      if (v && !NOT_AN_AUDIENCE.test(v) && v.split(" ").length <= 8) return { value: v[0].toUpperCase() + v.slice(1), quote: s.slice(0, MAX_QUOTE) };
    }
  }
  return null;
}

const PLACE = "([A-Z][\\p{L}'’.-]+(?:[ ,]+(?:(?:and|of|the|upon) )?[A-Z][\\p{L}'’.-]+){0,3})";
const LOCATION_RES = [
  new RegExp(`\\b[Hh]eadquarter(?:s|ed)(?: is| are)?(?: in|:) ${PLACE}`, "u"),
  new RegExp(`\\b(?:[Ww]e(?: are|'re|’re)|[Tt]eam is|[Cc]ompany is|[Oo]ur office is) based in ${PLACE}`, "u"),
  new RegExp(`^${"(?:Based)"} in ${PLACE}`, "u"),
];
const FOUNDED_RE = /\b(?:founded|started|established|launched|since)\s+(?:in\s+)?((?:19|20)\d{2})\b/i;
const MODEL_RES: Array<[string, RegExp]> = [
  ["Marketplace", /\bmarketplace\b/i],
  ["Agency or services", /\b(?:our agency|we are an? [\w\s-]{0,24}agency|consulting (?:firm|services)|done-for-you)\b/i],
  ["Software, monthly subscription", /(?:[$£€]\s?\d[\d,.]*|\d+\s?(?:usd|eur|gbp))[^.]{0,30}\b(?:per|a|\/)\s?month\b|\/mo\b/i],
  ["Software subscription", /\b(?:saas|subscription software|software as a service|per (?:seat|user))\b/i],
  ["E-commerce", /\b(?:add to (?:cart|basket)|free shipping|online store)\b/i],
];
const PRICE_RE = /(?:[$£€]\s?\d[\d,.]*|\d[\d,.]*\s?(?:usd|eur|gbp))/i;
const INTEGRATES_RE = /\b(?:integrates?|connects?|works|syncs?) with ([A-Z][\w .&'’-]*(?:,\s*[A-Z][\w .&'’-]*)*(?:,?\s+and\s+[A-Z][\w .&'’-]*)?)/;
const PROOF_NUMBER_RE = /\b\d+(?:[.,]\d+)?\s?(?:x\b|%|hours?|days?|weeks?|minutes?)/i;
const PROOF_VERB_RE = /\b(?:cut|saved?|reduced|increased|grew|boosted|halved|doubled|faster|fewer|more)\b/i;

/** The statements a set of already-read pages makes about the company. */
export function extractStatements(pages: FirecrawlPage[], homepage: string): SourceStatements {
  const typed = pages.map((p) => ({ url: p.url, type: classifyPage(p, homepage), lines: pageSentences(p.markdown), summary: squash(p.description ?? "") }));
  const of = (...types: string[]) => types.flatMap((t) => typed.filter((p) => p.type === t));
  const out: SourceStatements = {};
  const set = (k: StatementKey, value: string, quote: string, url: string) => {
    if (!out[k] && value) out[k] = { value: value.slice(0, 200), quote: quote.slice(0, MAX_QUOTE), url };
  };
  const scan = (from: typeof typed, f: (line: string, url: string) => void) => { for (const p of from) for (const l of [p.summary, ...p.lines]) if (l) f(l, p.url); };

  const home = of("homepage")[0];
  if (home) { const d = home.summary || home.lines.find((l) => l.length >= 25); if (d) set("description", d, d, home.url); }
  for (const p of of("homepage", "use_cases", "about", "features")) {
    if (out.serves) break;
    const a = audienceIn([p.summary, ...p.lines].join("\n"));
    if (a) set("serves", a.value, a.quote, p.url);
  }
  scan([...of("about", "homepage"), ...typed.filter((p) => /\/contact/i.test(p.url))], (l, url) => {
    for (const re of LOCATION_RES) { const m = l.match(re); if (m) set("location", m[1].replace(/[.,\s]+$/, ""), l, url); }
    const y = l.match(FOUNDED_RE); if (y) set("founded", y[1], l, url);
  });
  scan(of("pricing"), (l, url) => { if (PRICE_RE.test(l)) set("pricing", l, l, url); });
  scan(of("pricing", "homepage", "about", "features"), (l, url) => { const hit = MODEL_RES.find(([, re]) => re.test(l)); if (hit) set("business_model", hit[0], l, url); });
  scan(of("features"), (l, url) => set("features", l, l, url));
  scan(of("features", "homepage", "docs"), (l, url) => { const m = l.match(INTEGRATES_RE); if (m) set("integrations", m[1].replace(/\s+and\s+/, ", ").replace(/,\s*,/g, ",").replace(/[.\s]+$/, ""), l, url); });
  scan(of("customers", "case_study"), (l, url) => { if (PROOF_NUMBER_RE.test(l) && PROOF_VERB_RE.test(l)) set("proof", l, l, url); });
  return out;
}

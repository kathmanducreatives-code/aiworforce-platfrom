// FROM WEB SEARCH INTEREST TO SOMETHING WORTH WRITING. PURE. No model, no network.
//
// The rule: THE COMPANY BRAIN GIVES THE REASON, A SOURCE OR YOUR OWN EXPERIENCE GIVES THE FACTS, AND SEARCH
// INTEREST ONLY EVER GIVES THE TIMING. So:
//   * nothing is suggested because it is popular. It must touch a problem your buyers have, a goal, what you
//     sell or a point of your own; what the Brain rules out stays out;
//   * a search trend is never evidence for a claim. Without a sourced event or your own point, the suggestion
//     is a question to answer from experience, and says what to ask you first;
//   * it is web search, in one place, over stated dates. It is never called a LinkedIn trend, and no number of
//     searches is ever given, because none is known;
//   * a person decides, and a draft goes through the usual checks and approval.
//
// It adds to the weekly report (report.ts): it can say "why now" about an idea that is already there, or offer a
// question of its own. It never changes the order, the evidence or the wording of the existing ideas.

import { exclusionMatches, phraseMatches } from "../exclusionPhrase.ts";
import { geographyMatch } from "../lisa/relevance.ts";
import { type BrainForContent, type ContentInputs, type Item } from "./inputs.ts";
import { type Opportunity, type Reason, touches } from "./report.ts";
import { type RelatedSearches, says, type SearchInterest } from "./searchInterest.ts";
import { ageInDays, termsOf } from "./topics.ts";

/** Search data older than this is no longer "now". */
export const MAX_AGE_DAYS = 14;
export const MAX_QUESTIONS = 3;

export interface SearchEvidence { supports: "timing" | "event" | "own_point"; says: string; url: string | null; date: string | null }
export interface SearchIdea {
  key: string;
  /** What people type. Shown as a search, never as a headline or a fact. */
  search: string; place: string;
  title: string;
  why_us: Reason[];
  why_now: string;
  evidence: SearchEvidence[];
  /** supported: a sourced event or your own point carries the facts. question: nothing does yet. */
  basis: "supported" | "question";
  ask_first: string | null;
  say_only: string[]; never_say: string[];
  start: { source: "idea"; idea: string; surface: "linkedin_post" };
  requires_approval: true;
}
export interface SearchTiming { idea: string; says: string; url: string | null }
export interface SearchAdvice { timing: SearchTiming[]; questions: SearchIdea[]; not_offered: { what: string; why: string }[]; coverage: string }

const NEVER = ["that this is trending on LinkedIn", "how many people search for it", "that more searches mean more buyers", "that the search data proves the point being made"];
/** What somebody looking for a job, a share price or a login types. They are not your buyers' questions. */
const NOT_A_QUESTION = /\b(jobs?|careers?|salar(y|ies)|hiring|internships?|stocks?|share price|ipo|log ?in|sign ?in|near me|meaning|definition|wikipedia|reddit|pdf|ppt|free download|crossword)\b/i;

/** Is this search about that phrase? Both ways round, because a search is short and a Company Brain sentence is long. */
export function about(search: string, phrase: string): boolean {
  const q = termsOf(search), p = termsOf(phrase), hit = q.filter((w) => p.includes(w)).length;
  if (!q.length || !p.length) return false;
  if (p.length === 1) return hit === 1;
  // One general word ("automation") is about everything, so on its own it is about nothing.
  return hit >= 2 && hit / Math.min(q.length, p.length) >= 0.5;
}

function whyUs(search: string, b: BrainForContent): Reason[] {
  const find = (xs: readonly string[]) => xs.find((x) => about(search, x)), out: Reason[] = [];
  const pain = find(b.problems), goal = b.goals.filter((g) => !g.about_content).find((g) => about(search, g.text)), offer = find(b.offers), point = find(b.our_points);
  if (pain) out.push({ from: "your buyers' problems", says: `Your buyers struggle with “${pain}”.`, weight: 3 });
  if (goal) out.push({ from: "your goals", says: `It serves your goal: “${goal.text}”.`, weight: 2 });
  if (offer) out.push({ from: "what you sell", says: `It is close to what you sell: “${offer}”.`, weight: 2 });
  if (point) out.push({ from: "your own point", says: `You already have something to say here: “${point}”.`, weight: 2 });
  return out;
}
const US = /^(us|usa|u\.s\.a?\.?|united states( of america)?|america|north america)$/i, UK = /^(uk|u\.k\.|united kingdom|great britain|britain)$/i;
/** No market in the Brain: nothing to compare with, and we say so. */
function ourMarket(geo: string, place: string, markets: readonly string[]): boolean | null {
  if (!markets.length) return null;
  const c = geo.slice(0, 2);
  return markets.some((m) => { const x = m.trim(); return !geo || /^(global|worldwide|anywhere|international)$/i.test(x) || phraseMatches(x, place) || phraseMatches(place, x) || !!geographyMatch(place, [x]) || (c === "US" && US.test(x)) || (c === "GB" && UK.test(x)); });
}

export function searchAdvice(i: ContentInputs, ideas: readonly Opportunity[], s: { interest: readonly SearchInterest[]; related: readonly RelatedSearches[]; markets: readonly string[] }): SearchAdvice {
  const b = i.brain, not_offered: SearchAdvice["not_offered"] = [], timing: SearchTiming[] = [], found: (SearchIdea & { rank: number })[] = [];
  const consider = (search: string, geo: string, place: string, checked_on: string, why_now: string, strength: number, url: string | null, timely: boolean) => {
    const no = (why: string) => { not_offered.push({ what: search, why }); };
    const age = ageInDays(checked_on, i.now)!;
    if (age > MAX_AGE_DAYS || age < -1) return no(`the search data is from ${checked_on}, too old to say "now"`);
    const out = b.exclusions.find((e) => exclusionMatches(search, e));
    if (out) return no(`ruled out by your Company Brain: ${out}`);
    if (b.competitors.some((c) => phraseMatches(search, c))) return no("people are looking for a competitor by name");
    if (NOT_A_QUESTION.test(search)) return no("people typing this usually want a job, a share price, a page or a definition, not advice");
    const market = ourMarket(geo, place, s.markets);
    if (market === false) return no(`the data is about ${place}, which is not one of your markets`);
    const why = whyUs(search, b);
    if (!why.length) return no("nothing connects it to your buyers' problems, your goals or what you sell");
    if (!timely) return no("no rise in searches, so there is no reason to write it now rather than later");
    const already = ideas.filter((o) => touches(new Set(termsOf(`${o.title} ${o.what_happened}`)), search));
    if (already.length) { for (const o of already) if (!timing.some((t) => t.idea === o.key)) timing.push({ idea: o.key, says: why_now, url }); return; }
    const said = i.recent.find((r) => about(search, `${r.title}`));
    if (said) return no(`you already covered it: “${said.title}”`);
    const key = `search:${geo || "world"}:${search.toLowerCase()}`;
    if (i.dismissed.includes(key)) return no("you turned this idea down");
    const words = new Set(termsOf(search)), event = i.items.find((x: Item) => x.origin === "public_web" && x.url && x.date && (x.support === "corroborated" || x.support === "self_reported") && (ageInDays(x.date, i.now) ?? 99) < 35
      && !b.exclusions.some((e) => exclusionMatches(`${x.text} ${x.who.name ?? ""}`, e)) && [...words].filter((w) => termsOf(x.text).includes(w)).length >= Math.min(2, words.size));
    const point = b.our_points.find((p) => about(search, p));
    const evidence: SearchEvidence[] = [{ supports: "timing", says: why_now, url, date: checked_on }];
    if (event) evidence.push({ supports: "event", says: event.text.slice(0, 240), url: event.url, date: event.date });
    if (point) evidence.push({ supports: "own_point", says: point, url: null, date: null });
    found.push({
      key, search, place, title: `Answer what people search for: “${search}”`, why_us: why, why_now: market === null ? `${why_now} Your Company Brain names no market, so check that ${place} matters to you.` : why_now,
      evidence, basis: event || point ? "supported" : "question", ask_first: point ? null : `What have you seen yourself about ${search}? One or two sentences are enough.`,
      say_only: [event ? "facts from the linked source, with its name" : "", point ? `your own point: “${point}”` : "what you have seen yourself"].filter(Boolean), never_say: NEVER,
      start: { source: "idea", idea: `Answer a question people type into web search: “${search}”. ${why[0].says}`.slice(0, 500), surface: "linkedin_post" }, requires_approval: true,
      rank: why.reduce((a, r) => a + r.weight, 0) + strength + (event ? 2 : 0) + (point ? 1 : 0),
    });
  };
  for (const t of s.interest) {
    if (!t.direction) { not_offered.push({ what: t.term, why: says(t) }); continue; }
    consider(t.term, t.geo, t.place, t.checked_on, says(t), 2, t.source_url, t.direction === "rising");
  }
  for (const r of s.related) for (const q of r.queries) {
    // A list position is not a change. Only a query that grew gives a reason to write now.
    const how = !q.rising ? "" : q.rising.breakout ? "grew very fast, which often means it started from almost nothing" : q.rising.growth_percent !== null ? "grew compared with the twelve months before" : "is listed as growing";
    consider(q.query, r.geo, r.place, r.checked_on, `Web searches for “${q.query}” in ${r.place} ${how}, among people who also searched for “${r.term}” (checked ${r.checked_on}).`, q.rising?.breakout ? 0 : 1, r.source_url, !!q.rising);
  }
  found.sort((a, z) => z.rank - a.rank || a.search.localeCompare(z.search));
  // Two searches for one thing are one idea.
  const kept = found.filter((f, n) => { const twin = found.slice(0, n).find((g) => about(f.search, g.search) && about(g.search, f.search)); if (twin) not_offered.push({ what: f.search, why: `the same question as “${twin.search}”` }); return !twin; });
  for (const f of kept.slice(MAX_QUESTIONS)) not_offered.push({ what: f.search, why: "weaker than the questions above" });
  const places = [...new Set([...s.interest, ...s.related].map((x) => x.place))];
  return {
    timing, questions: kept.slice(0, MAX_QUESTIONS).map(({ rank: _, ...f }) => f), not_offered,
    coverage: s.interest.length + s.related.length ? `From web search interest in ${places.join(" and ")}. It is not LinkedIn data and does not show how many people search.` : "No web search data was read.",
  };
}

/** What a draft must not say about search data. Null when it says nothing wrong. */
export function misstatesSearch(text: string): string | null {
  if (/\btrend(?:s|ing|ed)?\b[^.!?\n]{0,40}\b(?:on|across)\s+linkedin\b|\blinkedin\b[^.!?\n]{0,25}\b(?:trend(?:s|ing)?|is talking about)\b/i.test(text)) return "It presents web searches as a LinkedIn trend.";
  if (/\b\d[\d,.]*\s*(?:k|m|thousand|million|billion)?\s*(?:people|users|buyers|companies|professionals)?\s*(?:web |online |monthly |weekly |daily )*search(?:es|ed|ing)?\b/i.test(text)) return "It gives a number of searches. None is known.";
  if (/\bsearch(?:es|ed)?\b[^.!?\n]{0,60}\b(?:up|rose|risen|grew|grown|increased|jumped|doubled|tripled|down|fell)\b[^.!?\n]{0,20}\b\d[\d,.]*\s*(?:%|percent|x\b|times)/i.test(text)) return "It gives a percentage. The data only shows higher or lower.";
  return null;
}

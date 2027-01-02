// WHAT COULD WE SAY, AND WHOM COULD WE ANSWER? Two lists, never one: a post of our own needs news and a point of view,
// an answer needs somebody's post and a reason for us to respond. Everything else here is reused:
//
//   what to look up     from the Company Brain (this file), asked through the SHARED research service (research/service.ts)
//   what was found      LISA's events, shared research, posts a person added (inputs.ts)
//   what to write       judge() in report.ts
//   what to answer      assessPost() in postOpportunity.ts
//
// This file calls no provider and keeps no store, cache or spending record of its own. Nothing here starts a draft.
// PURE.

import { exclusionMatches, phraseMatches } from "../exclusionPhrase.ts";
import type { SuppliedPost } from "../suppliedPost.ts";
import { type BrainForContent, cleanText, type ContentInputs, hostOf, type Item, type Taken } from "./inputs.ts";
import { assessPost, type PostAssessment } from "./postOpportunity.ts";
import { judge, type Judged, type Opportunity, touches } from "./report.ts";
import { termsOf } from "./topics.ts";

// ── what to look up ──────────────────────────────────────────────────────────

export interface ResearchQuestion {
  /** Exactly what researchService.plan() and .run() take. A person approves the plan; nothing is sent before that. */
  ask: { agent: "lyra"; terms: string[]; geo: string | null };
  from: "your buyers' problems" | "what you sell";
  because: string;
  /** A goal of yours that this would serve. Shown to you, and never part of what is searched for. */
  serves: string | null;
}

/**
 * The customer's own problems and offers as search terms. Their goals only decide the order: a goal can hold a number or a
 * plan that no search provider should see. Company names, theirs or a competitor's, are never searched for here.
 */
export function researchQuestions(b: BrainForContent, geo: string | null = null, max = 3): ResearchQuestion[] {
  const names = [b.company, ...b.competitors].filter((x): x is string => !!x), seen: string[][] = [], out: ResearchQuestion[] = [];
  const add = (from: ResearchQuestion["from"], phrase: string) => {
    const term = phrase.replace(/\s+/g, " ").trim(), words = termsOf(term);
    if (term.length < 4 || term.length > 80 || !words.length || /\d{3,}|@|https?:/.test(term) || names.some((n) => phraseMatches(term, n)) || b.exclusions.some((e) => exclusionMatches(term, e))) return;
    if (seen.some((s) => words.filter((w) => s.includes(w)).length / words.length >= 0.6)) return;
    seen.push(words);
    const industry = b.industries.find((x) => x.length <= 80 && !phraseMatches(term, x)) ?? null, goal = b.goals.find((g) => !g.about_content && touches(new Set(termsOf(g.text)), term));
    out.push({ ask: { agent: "lyra", terms: industry ? [term, industry] : [term], geo }, from, serves: goal?.text ?? null, because: from === "what you sell" ? `It is what you sell: “${term}”.` : `Your buyers struggle with “${term}”.` });
  };
  b.problems.forEach((p) => add("your buyers' problems", p));
  b.offers.forEach((p) => add("what you sell", p));
  return out.sort((x, y) => Number(!!y.serves) - Number(!!x.serves)).slice(0, max);
}

// ── what shared research found ───────────────────────────────────────────────

/** The part of shared research's answer read here. Nothing is imported from there: this file is not a way in. */
export interface ResearchPages { topics: readonly { title: string; url: string; excerpt: string; published_on: string | null; published_about?: string | null; evidence_id?: string }[]; objective: string; missing: readonly { fact: string; state: string }[] }

/**
 * Publishers' pages from shared research. Each is ONE source, whatever it claims, and a page without a date stays undated:
 * "3 weeks ago" from a search result (`published_about`) is said beside the ideas and never used as a date.
 * The id is the stored statement's (`research_evidence:<id>`), so a draft can point to what was read.
 * Licence, expiry and disputes were applied by the evidence store before this result existed.
 */
export function fromResearch(r: ResearchPages, b: BrainForContent): Taken {
  const out: Taken = { items: [], left_out: [] };
  for (const t of r.topics) {
    const text = cleanText(`${t.title}. ${t.excerpt}`), host = hostOf(t.url), id = t.evidence_id ? `research_evidence:${t.evidence_id}` : `research:${t.url}`;
    const no = !host || !/^https:\/\//.test(t.url) ? "no source that can be opened" : /(^|\.)linkedin\.com$/.test(host) ? "LinkedIn is not read" : text.length < 40 ? "too little text to go on" : null;
    if (no) { out.left_out.push({ id, why: no }); continue; }
    const rival = b.competitors.find((c) => phraseMatches(host!.split(".")[0].replace(/-/g, " "), c) || host!.split(".")[0] === c.toLowerCase().replace(/[^a-z0-9]/g, ""));
    out.items.push({ id, origin: "public_web", signal_id: null, url: t.url, host, date: /^\d{4}-\d{2}-\d{2}/.test(t.published_on ?? "") ? t.published_on!.slice(0, 10) : null, text: text.slice(0, 600), who: { name: rival ?? host, role: rival ? "competitor" : "publisher" }, support: "single_source", independent_sources: 1 });
  }
  return out;
}

// ── the two lists ────────────────────────────────────────────────────────────

export type SignalKind = "buyer problem" | "industry trend" | "industry news" | "commercial goal" | "your offer" | "your viewpoint" | "competitor news" | "qualified companies" | "ORION recommendation";
export interface ContentIdea extends Opportunity { kind: "publish"; signals: SignalKind[]; /** Said beside the idea, always. */ unsure: string[]; confidence: "high" | "medium" | "low" }
export interface AnswerIdea extends PostAssessment { post_id: string; url: string | null }
export interface Opportunities {
  write: ContentIdea[]; answer: AnswerIdea[];
  /** Nothing is left out silently. */ not_offered: Judged["not_offered"]; posts_not_worth_answering: AnswerIdea[]; left_out: Judged["left_out"];
  unsure: string[];
}

const KIND: Partial<Record<Opportunity["why_us"][number]["from"], SignalKind>> = {
  "your buyers' problems": "buyer problem", "what you sell": "your offer", "your goals": "commercial goal", "your own point": "your viewpoint", ORION: "ORION recommendation", "your qualified companies": "qualified companies",
};

export function contentOpportunities(i: ContentInputs, posts: readonly { id: string; post: SuppliedPost }[], research: readonly ResearchPages[] = []): Opportunities {
  const found = research.map((r) => fromResearch(r, i.brain)), have = new Set(i.items.map((x) => x.url).filter(Boolean)), extra: Item[] = [];
  for (const x of found.flatMap((f) => f.items)) if (!have.has(x.url)) { have.add(x.url); extra.push(x); }
  const j = judge({ ...i, items: [...i.items, ...extra], left_out: [...i.left_out, ...found.flatMap((f) => f.left_out)] });
  const write = j.opportunities.filter((o) => o.kind === "publish").map((o): ContentIdea => {
    const hosts = new Set(o.sources.map((s) => s.host ?? s.id)).size, moving = o.trend.movement === "growing" || o.trend.movement === "new", unsure: string[] = [];
    if (!o.confirmed.length) unsure.push(hosts > 1 ? "Several sources cover it, and none of their claims has been confirmed." : "It rests on one source. Say who reports it, or check it first.");
    if (o.sources.some((s) => !s.date)) unsure.push("One of the sources has no date.");
    if (o.ask_first) unsure.push("Your Company Brain holds no point of your own on this, so the draft would need one from you.");
    if (!moving) unsure.push("We cannot say that interest in this is growing.");
    const strong = o.why_us.filter((r) => r.weight >= 2).length;
    return { ...o, kind: "publish", unsure, confidence: o.confirmed.length && strong >= 2 && !o.ask_first ? "high" : o.confirmed.length || (hosts > 1 && strong >= 2) ? "medium" : "low",
      signals: [...new Set([...o.why_us.map((r) => KIND[r.from]).filter((x): x is SignalKind => !!x), o.about.role === "competitor" ? "competitor news" as const : o.trend.movement === "growing" ? "industry trend" as const : "industry news" as const])] };
  });
  const judged = posts.map(({ id, post }): AnswerIdea => ({ ...assessPost(post, i.brain, i.now), post_id: id, url: post.url ?? null })).sort((a, z) => z.score - a.score || a.post_id.localeCompare(z.post_id));
  const unsure = ["LinkedIn itself is not read, so nothing here says what is popular there."];
  if (!i.brain.fingerprint) unsure.push("There is no Company Brain yet, so nothing can be called relevant to you.");
  for (const r of research) for (const m of r.missing) unsure.push(`Research on “${r.objective === "content_evidence" ? "your topics" : r.objective}” is incomplete: ${m.fact.replace(/_/g, " ")} (${m.state.replace(/_/g, " ")}).`);
  const about = research.flatMap((r) => r.topics.filter((t) => !t.published_on && t.published_about));
  // Without a date a page cannot be this week's news, so a person is told why it may be missing from the list.
  for (const t of about.slice(0, 3)) unsure.push(`“${t.title.slice(0, 80)}” shows no date of its own. The search result says ${t.published_about}.`);
  return { write, answer: judged.filter((a) => a.verdict !== "skip"), posts_not_worth_answering: judged.filter((a) => a.verdict === "skip"), not_offered: j.not_offered, left_out: j.left_out, unsure: [...new Set(unsure)] };
}

// COMPANY BRAIN · STRATEGIC INTELLIGENCE — business understanding (proposal; NOT wired).
//
// The canonical Brain (getCompiledCompanyBrainForWorkspace) already carries the pieces of a business
// model: what the company sells (company_summary, positioning), who buys (target_customer, buyer
// personas), the problems it solves (pain_points), and the events that make someone buy (`triggers`:
// declared / hiring / funding / technology / competitor / workflow_pain). Today almost none of it
// reaches an agent's DECISIONS: LISA reads only `triggers.hiring` (as role words) and plans the same
// plant-shaped expansion queries for every business; ORION never sees the triggers at all.
//
// This module compiles those fields into ONE business understanding the workforce can act on:
//   · buying triggers TYPED as event types (concepts.triggerTypesIn), each with the phrase and the
//     Brain field it came from, and whether LISA can collect that type today;
//   · the problems and value drivers, for "why it matters" and for LYRA;
//   · the anti-signals (disqualifiers, negative examples) — ranking context, never a filter here;
//   · gaps: every missing section with the agent capability that degrades because of it.
// Nothing is inferred beyond the Brain's own words: no trigger is invented for a business that
// declared none (the gap says so instead). PURE, deterministic, no model.

import { SAAS_FUNDING_TRIGGERS, SAAS_HIRING_TRIGGERS } from "../companyBrainCompiler.ts";
import { COLLECTED_TRIGGERS, triggerTypesIn, type TriggerType } from "./concepts.ts";

type Rec = Record<string, unknown>;
const rec = (v: unknown): Rec => (v && typeof v === "object" && !Array.isArray(v) ? v as Rec : {});
const strs = (v: unknown): string[] => Array.isArray(v) ? v.map((x) => typeof x === "string" ? x.trim() : rec(x).label ? String(rec(x).label).trim() : "").filter(Boolean) : typeof v === "string" && v.trim() ? [v.trim()] : [];
const str = (v: unknown): string | null => typeof v === "string" && v.trim() ? v.trim() : null;

export interface BuyingTrigger { type: TriggerType; phrase: string; source: string; collected: boolean }
export interface UnderstandingGap { section: string; impact: string }

export interface BusinessUnderstanding {
  offer: { summary: string | null; products: string[]; use_cases: string[]; differentiators: string[] };
  buyers: { industries: string[]; segments: string[]; personas: string[]; geography: string[] };
  problems: string[];
  buying_triggers: BuyingTrigger[];
  /** Trigger phrases the Brain declared that name no recognisable event type: shown, not used. */
  untyped_triggers: Array<{ phrase: string; source: string }>;
  watch_roles: string[];
  anti_signals: string[];
  motion: string | null;
  gaps: UnderstandingGap[];
  /** none: no offer and no buyer; partial: one of them, or no triggers; working: offer + buyer + ≥1 typed trigger. */
  level: "none" | "partial" | "working";
}

const TRIGGER_FIELDS = ["declared", "hiring", "funding", "technology", "competitor", "workflow_pain"] as const;
const FIELD_DEFAULT: Partial<Record<typeof TRIGGER_FIELDS[number], TriggerType>> = { hiring: "hiring", funding: "funding", technology: "technology" };

/**
 * `canonical` is the CanonicalCompanyBrain (SharedBrainContext.canonical); `facts` are servable
 * memory facts (products are category "products"). Both are read defensively.
 */
export function businessUnderstanding(canonical: unknown, facts: ReadonlyArray<{ category: string; value: unknown; fact_key: string }> = []): BusinessUnderstanding {
  const c = rec(canonical);
  const summary = rec(c.company_summary);
  const positioning = rec(c.positioning);
  const target = rec(c.target_customer);
  const personas = rec(c.buyer_personas);
  // The compiler adds search defaults for a software seller (raised funding, SDR roles). They widen a
  // search; they are not events this business said make its customers buy, so they are left out here.
  const compiled = rec(c.triggers), stated = new Set([...strs(compiled.declared), ...strs(c.jobs_to_watch)]);
  const own = (field: string, defaults: readonly string[]) => strs(compiled[field]).filter((p) => stated.has(p) || !defaults.includes(p));
  const triggers: Rec = { ...compiled, hiring: own("hiring", SAAS_HIRING_TRIGGERS), funding: own("funding", SAAS_FUNDING_TRIGGERS) };

  // Canonical shapes: company_summary {product_name, category, description, value_prop, target_outcome};
  // positioning {promise, proof_themes, …}; the richer V2 positioning (offer, use_cases,
  // differentiators) lives on `normalized`.
  const norm = rec(c.normalized);
  const npos = rec(norm.positioning);
  const products = [...strs(summary.product_name), ...strs(npos.offer),
    ...facts.filter((f) => f.category === "products").map((f) => typeof f.value === "string" ? f.value : str(rec(f.value).text) ?? f.fact_key)].filter(Boolean);
  const offerSummary = str(summary.value_prop) ?? str(summary.description) ?? str(positioning.promise) ?? str(npos.promise);

  const typed: BuyingTrigger[] = [];
  const untyped: BusinessUnderstanding["untyped_triggers"] = [];
  for (const field of TRIGGER_FIELDS) {
    for (const phrase of strs(triggers[field])) {
      const kinds = triggerTypesIn(phrase);
      const types = kinds.length ? kinds : FIELD_DEFAULT[field] ? [FIELD_DEFAULT[field]!] : [];
      if (!types.length) { untyped.push({ phrase, source: `triggers.${field}` }); continue; }
      for (const type of types) {
        if (!typed.some((t) => t.type === type && t.phrase === phrase)) typed.push({ type, phrase, source: `triggers.${field}`, collected: COLLECTED_TRIGGERS.includes(type) });
      }
    }
  }

  const u: BusinessUnderstanding = {
    offer: { summary: offerSummary, products: [...new Set(products)], use_cases: strs(npos.use_cases), differentiators: [...new Set([...strs(npos.differentiators), ...strs(positioning.proof_themes)])] },
    buyers: { industries: strs(target.industries), segments: strs(target.segments), personas: strs(personas.titles), geography: strs(target.geography) },
    problems: strs(c.pain_points),
    buying_triggers: typed, untyped_triggers: untyped,
    watch_roles: [...new Set([...strs(c.jobs_to_watch), ...strs(triggers.hiring)])],
    anti_signals: [...strs(rec(c.disqualifiers).industries), ...strs(rec(c.disqualifiers).keywords), ...strs(c.negative_examples)],
    motion: str(rec(norm.gtm).motion) ?? str(rec(rec(norm.legacy).gtm).motion) ?? null,
    gaps: [], level: "none",
  };

  const gap = (section: string, impact: string) => u.gaps.push({ section, impact });
  if (!u.offer.summary && !u.offer.products.length) gap("offer (what you sell)", "ORION cannot explain product fit; LYRA has no offer to write about; D2 product fit stays not assessed");
  if (!u.buyers.industries.length && !u.buyers.segments.length) gap("target industries", "ATLAS and LISA fall back to the request alone; preferred alignment is unknown for every company");
  if (!u.buyers.personas.length) gap("buyer personas", "decision-maker search and buyer fit have no roles to look for");
  if (!u.problems.length) gap("problems you solve", "why-it-matters can cite eligibility and goals only, never the customer's problem");
  if (!u.buying_triggers.length) gap("buying triggers", "LISA watches generic event categories, not the events that make YOUR customers buy");
  else if (u.buying_triggers.every((t) => !t.collected)) gap("collectable buying triggers", `declared triggers (${[...new Set(u.buying_triggers.map((t) => t.type))].join(", ")}) are not collected by LISA yet`);
  if (!u.buyers.geography.length) gap("geography", "relevance cannot tell a target market from an out-of-scope one");

  const offer = !!(u.offer.summary || u.offer.products.length), buyer = !!(u.buyers.industries.length || u.buyers.segments.length || u.buyers.personas.length);
  u.level = !offer && !buyer ? "none" : offer && buyer && u.buying_triggers.length ? "working" : "partial";
  return u;
}

/** The trigger types LISA should prioritise for this business, collected ones only, most declared first. */
export function triggerPriorities(u: BusinessUnderstanding): Array<{ type: TriggerType; because: string[] }> {
  const by = new Map<TriggerType, string[]>();
  for (const t of u.buying_triggers) if (t.collected) by.set(t.type, [...(by.get(t.type) ?? []), t.phrase]);
  return [...by.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0])).map(([type, because]) => ({ type, because }));
}

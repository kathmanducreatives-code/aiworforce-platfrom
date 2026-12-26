// LISA — CONTEXT-AWARE RESEARCH PLANNING (lisa-research-1, 2026-12-24).
//
// ── WHY ──────────────────────────────────────────────────────────────────────────────────────
// collectors.ts asks every customer the same questions ("manufacturer announces new manufacturing
// plant", "selects ERP OR WMS", "appoints new COO"). A dental-software company, a credit-union
// security firm and a restaurant-POS vendor need different questions, and LISA's extractor only
// recognised industrial sites, so "opens a second clinic" was dropped even when found.
//
// ── WHAT ─────────────────────────────────────────────────────────────────────────────────────
// A research plan is drafted WITH the monitoring plan, from the Company Brain, and stored on it:
//   1. OBJECTIVES (deterministic): for each watched category, what event to look for and why —
//      the Brain's own declared triggers, hiring roles, buyer titles, tools, offer, pains and goals.
//      Every objective lists the Brain fields it came from; none is invented.
//   2. QUERIES (deterministic): one industry-agnostic event phrasing per objective, using the
//      Brain's vocabulary (its trigger phrase, its site words, its buyer titles, its tools). There
//      is no per-industry branch anywhere in this file.
//   3. OPTIONAL MODEL REFINEMENT: the existing structured-model client (gptStructured, strict
//      schema, routed `execution_plan` stage) may rephrase each objective's queries in the
//      customer's domain language. Code validates every query (anchored to the ICP or the
//      objective's trigger, no excluded term, no operators, bounded length) and the model can only
//      REPLACE queries, never add: the drafted count — the bound the user approves and the
//      estimate is costed from — never grows. Anything rejected falls back to step 2.
//   4. SITE TERMS: the place-of-business nouns the Brain's triggers use ("clinic", "branch",
//      "restaurant") extend the expansion extractor for THIS plan only (extract.ts).
//
// The run executes exactly the stored queries (collectors.planQueries); no model is called at scan
// time. A plan drafted before this version has no research block and runs the legacy templates,
// unchanged — an approved plan never silently changes what it searches for.
//
// ── GOALS (unified with W5, 2026-12-25) ─────────────────────────────────────────────────────
// The Company Brain's GOALS are one more objective source, read at DRAFT time only (behind
// AGENTORY_LISA_GOAL_RESEARCH, off): the soonest goal that names a place or segment INSIDE the
// Brain's own scope narrows the queries of the categories it links to (its own trigger words, else
// the Brain's declared triggers, else every watched category) — "logistics company opening a new
// warehouse Midwest". Precedence per dimension: the plan's own words > the goal (inside the Brain,
// never wider, never an excluded term) > the Brain's ICP. It changes WORDS of the same objectives:
// the drafted count is unchanged. A goal outside the Brain's scope is recorded (goal_scope.left_out),
// never searched. W5's scan-time rewriting is retired: the run executes the stored queries exactly.
//
// PURE except `gptResearchGenerate` (the injected production generator).

import type { CompanyBrainContext } from "../companyBrainCompiler.ts";
import { gptStructured } from "../gptProvider.ts";
import { routeModel } from "../gptModelRouter.ts";
import { categoriesFrom } from "../monitoringInstructions.ts";
import { collectorFor, industryNoun, maxFor, MAX_QUERIES_PER_PLAN, smallExpansionQueries, smallTarget } from "./collectors.ts";
import { LISA_CATEGORIES, type LisaCategory } from "./types.ts";
import { daysLeft, parseGoals, type GoalInput } from "../brainStrategy/goalModel.ts";
import { geoRelation, industryRelation } from "../brainStrategy/concepts.ts";
import { placePhrase } from "../brainStrategy/placePhrases.ts";

export const RESEARCH_PLAN_VERSION = "lisa-research-1";
export const MAX_QUERY_CHARS = 160;
export const MAX_SITE_TERMS = 6;

/** What the planner reads. Built from the compiled Brain plus the plan's own target. */
export interface ResearchContext {
  kind: "market" | "company";
  subject?: { name: string; domain: string | null } | null;
  offer: { product: string | null; category: string | null; value_prop: string | null; outcome: string | null };
  pains: string[];
  industries: string[];
  segments: string[];
  geographies: string[];
  company_size: { min: number | null; max: number | null } | null;
  goals: string[];
  triggers: { declared: string[]; hiring: string[]; funding: string[]; technology: string[]; workflow_pain: string[] };
  buyer_titles: string[];
  tools: string[];
  /** Industries and keywords the workspace excluded: never searched for. */
  excluded_terms: string[];
  /** Roles the user asked to watch hiring for (they win over the Brain's titles). */
  roles: string[];
  categories: LisaCategory[];
  facility_types: string[] | null;
  /** The goal that narrows some objectives (draft time, flag-gated). Null = no goal source. */
  goal: GoalScope | null;
  /** Draft one wording per target industry, used in turn (switch, default off). */
  rotate_industries?: boolean;
}

/** What one Brain goal does to a plan: where it narrows the search, and what it could not. */
export interface GoalScope {
  goal_id: string;
  text: string;
  source: string;
  /** True when the goal narrows at least one query; false = recorded only (everything left out). */
  applied: boolean;
  /** One of the Brain's OWN industries the goal names (its label), or null (keep the ICP subject). */
  segment: string | null;
  /** The goal's place as a search phrase ("Midwest", "Ohio"), or null (keep the ICP geography). */
  place: string | null;
  /** The watched categories whose queries it narrows. */
  categories: LisaCategory[];
  link: "goal_trigger" | "declared_trigger" | "all_watched";
  left_out: Array<{ what: "place" | "industry"; value: string; reason: "plan_states_it" | "outside_brain_scope" | "excluded" }>;
}

export interface BasisRef { field: string; value: string }
export interface ResearchObjective {
  id: string;
  category: LisaCategory;
  /** The event phrase searched for ("opens a new clinic", "hiring practice manager"). */
  event: string;
  /** One sentence: what this finds and why it matters to THIS customer. */
  intent: string;
  basis: BasisRef[];
  /** Set when a goal narrowed this objective: the words its queries must keep. */
  scope?: { goal_id: string; segment: string | null; place: string | null };
}
export interface ResearchQuery {
  objective_id: string; category: LisaCategory; query: string; source: "brain_template" | "model";
  /**
   * INDUSTRY ROTATION (2026-12-26): the same search worded for each OTHER target industry, approved with
   * the plan. Every run still makes one search for this entry; the turn decides which wording.
   */
  industry?: string; variants?: Array<{ industry: string; query: string }>;
}
export interface ResearchPlanV1 {
  version: typeof RESEARCH_PLAN_VERSION;
  basis: "brain_template" | "model" | "mixed";
  model: string | null;
  objectives: ResearchObjective[];
  queries: ResearchQuery[];
  site_terms: string[];
  /** Model proposals refused, with the reason (shown, never silent). */
  rejected: Array<{ objective_id: string | null; query: string; reason: string }>;
  /** The goal source, when one was read (applied or not) — shown in the plan and the inspector. */
  goal_scope?: GoalScope;
  /** The industries the searches take turns through (only when more than one). */
  rotation?: { industries: string[] };
}

// ── CONTEXT ────────────────────────────────────────────────────────────────────────────────

const clean = (v: unknown) => typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "";
const list = (v: unknown) => Array.isArray(v) ? [...new Set(v.map(clean).filter(Boolean))] : [];

export function researchContextFromBrain(brain: CompanyBrainContext | null, o: {
  kind: "market" | "company"; categories: readonly string[];
  subject?: { name: string; domain: string | null } | null;
  industries?: string[]; geographies?: string[]; company_size?: { min: number | null; max: number | null } | null;
  roles?: string[]; goals?: string[]; facility_types?: string[] | null;
  goal?: GoalScope | null; rotate_industries?: boolean;
}): ResearchContext {
  const b = brain;
  const cats = LISA_CATEGORIES.filter((c) => o.categories.includes(c));
  const size = o.company_size ?? (b && (b.icp.company_size_min != null || b.icp.company_size_max != null)
    ? { min: b.icp.company_size_min ?? null, max: b.icp.company_size_max ?? null } : null);
  return {
    kind: o.kind,
    subject: o.subject ?? null,
    offer: {
      product: clean(b?.company_summary.product_name) || null, category: clean(b?.company_summary.category) || null,
      value_prop: clean(b?.company_summary.value_prop) || null, outcome: clean(b?.company_summary.target_outcome) || null,
    },
    pains: list(b?.buying_triggers.workflow_pain),
    industries: list(o.industries?.length ? o.industries : b?.icp.industries),
    segments: list([...(b?.icp.target_customer_segments ?? []), ...(b?.icp.categories ?? [])]),
    geographies: list(o.geographies?.length ? o.geographies : b?.icp.locations),
    company_size: size,
    goals: list([...(o.goals ?? []), ...(b?.company_summary.target_outcome ? [b.company_summary.target_outcome] : [])]),
    triggers: {
      declared: list(b?.buying_triggers.declared), hiring: list(b?.buying_triggers.hiring), funding: list(b?.buying_triggers.funding),
      technology: list(b?.buying_triggers.technology), workflow_pain: list(b?.buying_triggers.workflow_pain),
    },
    buyer_titles: list(b?.buyer_personas.titles),
    tools: list([...(b?.competitors_and_tools.adjacent_tools ?? []), ...(b?.competitors_and_tools.integration_tools ?? [])]),
    excluded_terms: list([...(b?.disqualifiers.industries ?? []), ...(b?.disqualifiers.keywords ?? [])]),
    roles: list(o.roles),
    categories: cats,
    facility_types: o.facility_types?.length ? [...o.facility_types] : null,
    goal: o.kind === "market" ? o.goal ?? null : null,
    ...(o.rotate_industries && o.kind === "market" ? { rotate_industries: true } : {}),
  };
}

// ── GOAL SOURCE (draft time) ───────────────────────────────────────────────────────────────

export const GOAL_RESEARCH_FLAG = "AGENTORY_LISA_GOAL_RESEARCH";
/** Off unless explicitly on. Off = no goal source: plans are drafted exactly as before. */
export function goalResearchEnabled(read: (k: string) => string | undefined): boolean {
  return /^(true|1|on)$/i.test(String(read(GOAL_RESEARCH_FLAG) ?? "").trim());
}

/** The goals a profile states (the same fields the shared loader reads; memory goals need the loader). */
export function goalInputsFromProfile(profile: Record<string, unknown> | null | undefined): GoalInput[] {
  const out: GoalInput[] = [];
  const g = profile?.goals;
  if (g && typeof g === "object" && !Array.isArray(g)) {
    for (const [k, v] of Object.entries(g as Record<string, unknown>)) if (typeof v === "string" && v.trim()) out.push({ text: v.trim(), source: `profile goals.${k}` });
  }
  const f = (profile?.founder as Record<string, unknown> | undefined)?.first_help_goal;
  if (typeof f === "string" && f.trim()) out.push({ text: f.trim(), source: "profile founder.first_help_goal" });
  return out;
}

/** Every LISA category a text names (the one LISA vocabulary; `triggerCategory` is its first). */
export function triggerCategories(t: string): LisaCategory[] {
  const out = new Set<LisaCategory>();
  for (const [cat, re] of EVENT_CLASSES) if (re.test(t)) out.add(cat);
  return [...out];
}

const NOT_RESEARCH = new Set(["build_pipeline_content", "hire", "monitor_competitors"]);
const overlaps = (a: string, b: string) => { const x = stems(a), y = stems(b); return [...x].some((w) => w.length > 2 && y.has(w)); };

/**
 * The goal source for one market plan. `stated`: which dimensions the plan's own words fixed (they
 * win). `brain`: the Brain's industries and geographies (a goal only narrows inside them). Picks the
 * soonest goal (by deadline; undated next; past last) that narrows anything; otherwise the first goal
 * that names a target, recorded with what was left out. Null when no goal names a place or industry.
 */
export function goalScopeFor(goals: readonly GoalInput[], o: {
  categories: readonly LisaCategory[]; declared: readonly string[]; excluded_terms: readonly string[];
  brain: { industries: readonly string[]; geographies: readonly string[] };
  stated: { industries: boolean; geographies: boolean }; now: Date;
}): GoalScope | null {
  const parsed = parseGoals(goals, o.now).filter((g) => !NOT_RESEARCH.has(g.objective) && (g.targets.places.length || g.targets.industries.length));
  const rank = (d: number | null) => d == null ? 1e8 : d < 0 ? 1e9 - d : d;
  parsed.sort((a, b) => rank(daysLeft(a, o.now)) - rank(daysLeft(b, o.now)));
  let first: GoalScope | null = null;
  for (const g of parsed) {
    const left_out: GoalScope["left_out"] = [];
    let segment: string | null = null, place: string | null = null;
    for (const ind of g.targets.industries) {
      if (o.stated.industries) { left_out.push({ what: "industry", value: ind.label, reason: "plan_states_it" }); continue; }
      if (o.excluded_terms.some((e) => overlaps(ind.label, e))) { left_out.push({ what: "industry", value: ind.label, reason: "excluded" }); continue; }
      const inside = o.brain.industries.find((b) => industryRelation(ind.label, b) === "within");
      if (inside) { segment ??= inside; continue; }
      left_out.push({ what: "industry", value: ind.label, reason: "outside_brain_scope" });
    }
    for (const p of g.targets.places) {
      if (o.stated.geographies) { left_out.push({ what: "place", value: placePhrase(p), reason: "plan_states_it" }); continue; }
      const inside = !o.brain.geographies.length || o.brain.geographies.some((b) => geoRelation(p, b) === "within");
      if (inside) { place ??= placePhrase(p); continue; }
      left_out.push({ what: "place", value: placePhrase(p), reason: "outside_brain_scope" });
    }
    // Which watched categories it narrows: its own trigger words, else the Brain's declared triggers, else all.
    const own = triggerCategories(g.text).filter((c) => o.categories.includes(c));
    const declared = [...new Set(o.declared.map(triggerCategory).filter((c): c is LisaCategory => !!c && o.categories.includes(c)))];
    const [categories, link] = own.length ? [own, "goal_trigger" as const] : declared.length ? [declared, "declared_trigger" as const] : [[...o.categories], "all_watched" as const];
    const scope: GoalScope = { goal_id: g.id, text: g.text, source: g.source, applied: !!(segment || place), segment, place,
      categories: LISA_CATEGORIES.filter((c) => categories.includes(c)), link, left_out };
    if (scope.applied) return scope;
    first ??= scope;
  }
  return first;
}

// ── VOCABULARY (industry-agnostic) ─────────────────────────────────────────────────────────

const STOP = new Set(["the", "and", "for", "with", "into", "from", "that", "this", "their", "our", "new", "company", "companies",
  "business", "businesses", "of", "a", "an", "in", "on", "to", "or", "by", "at", "its", "is", "are", "be", "who", "when"]);
export const tokens = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").split(/[^a-z0-9]+/)
  .filter((w) => w.length >= 3 && !STOP.has(w));
/** Crude stem so "clinics"/"clinic", "manufacturers"/"manufacturing" anchor each other. */
const stem = (w: string) => w.replace(/(ing|ers|er|es|s|al)$/i, "").slice(0, 7);
const stems = (s: string) => new Set(tokens(s).map(stem));

// The generic words a headline uses for a place of business. Only words the BRAIN uses become
// site terms: this list decides what is a site word, the Brain decides which ones are searched.
const SITE_NOUN = /\b(clinic|practice|office|branch|location|store|shop|restaurant|cafe|hotel|school|campus|plant|factory|warehouse|facility|site|hub|center|centre|studio|gym|salon|dealership|lab|laboratory|hospital|pharmacy|depot|yard|showroom|kitchen|franchise|outlet|terminal|data cent(?:er|re))s?\b/i;
export function siteTermsFrom(texts: readonly string[]): string[] {
  const out: string[] = [];
  for (const t of texts) {
    const m = t.toLowerCase().match(new RegExp(SITE_NOUN.source, "gi")) ?? [];
    for (const w of m) { const s = w.replace(/s$/i, "").replace(/centre$/, "center"); if (!out.includes(s)) out.push(s); }
  }
  return out.slice(0, MAX_SITE_TERMS);
}

const FACILITY_WORD: Record<string, string> = { plant: "plant", distribution_center: "distribution center", office: "office", store: "store", r_and_d: "R&D center" };

/** A declared trigger reduced to a searchable event phrase ("Opening a new clinic." → "opening a new clinic"). */
const eventPhrase = (t: string) => clean(t).replace(/[."“”'’!?]+$/g, "").replace(/^(when|if|after)\s+(they|a company|companies)\s+/i, "").toLowerCase();

// ── OBJECTIVES (deterministic) ─────────────────────────────────────────────────────────────

/**
 * The ONE event a trigger names, by the class of its verb or noun — never by industry. Order matters:
 * "Raises funding to expand" is a funding event (its verb), not an expansion; "Hiring a new CISO" is
 * hiring, "Appointing a new CISO" is a leadership change. Falls back to the shared keyword reader.
 */
const SITE_EVENT = new RegExp(String.raw`\b(open\w*|expan\w*|new|build\w*|relocat\w*|acquir\w*)\b[^.]{0,40}` + SITE_NOUN.source, "i");
const EVENT_CLASSES: Array<[LisaCategory, RegExp]> = [
  ["funding", /\b(rais\w*|funding|funded|series [a-h]\b|seed round|investment round|secur\w* (?:investment|capital|financing)|financing|venture capital)\b/i],
  ["hiring", /\b(hir\w*|recruit\w*|job openings?|headcount|staffing up|vacanc\w*)\b/i],
  ["leadership_change", /\b(appoint\w*|names? (?:a |its )?new|named|new (?:chief|ceo|cfo|coo|cto|cio|ciso|cmo|president|vp|vice president|head of|director|executive)|(?:ceo|cfo|coo|cto|cio|ciso|cmo) (?:change|transition))\b/i],
  ["product_launch", /\b(launch\w*|unveil\w*|introduc\w* (?:a |an )?new (?:product|service|line)|new products?)\b/i],
  ["expansion", SITE_EVENT],
  ["technology", /\b(implement\w*|adopt\w*|deploy\w*|migrat\w*|conver(?:t|sion)\w*|switch\w*|upgrad\w*|replac\w*|select\w*|moderni[sz]\w*|system|software|platform|digital transformation|automation|cloud)\b/i],
  ["expansion", /\b(expan\w*|market entry|new markets?|new locations?)\b/i],
];
export function triggerCategory(t: string): LisaCategory | null {
  for (const [cat, re] of EVENT_CLASSES) if (re.test(t)) return cat;
  const kw = categoriesFrom([t]).find((x) => (LISA_CATEGORIES as readonly string[]).includes(x));
  return (kw as LisaCategory | undefined) ?? null;
}

/** How a headline names the target companies: a plural industry is already a noun ("Credit unions"). */
export function subjectPhrase(industry: string): string {
  const i = clean(industry);
  if (!i) return "";
  if (/manufacturing$/i.test(i)) return industryNoun(i);
  // An activity becomes the word headlines use for who does it: nobody writes "contracting company opens".
  const doer = /^(?:.* )?(distribution|contracting)$/i.exec(i)?.[1].toLowerCase();
  if (doer) return i.toLowerCase().replace(/(distribution|contracting)$/, doer === "distribution" ? "distributor" : "contractor");
  if (/^field services?$/i.test(i)) return "field service company";
  const last = i.split(" ").pop() ?? "";
  // A plural noun names the companies ("Credit unions"); a mass noun in -ics does not ("Logistics").
  return /[a-z]{3,}s$/i.test(last) && !/(ss|us|is|ics)$/i.test(last) ? i.toLowerCase() : `${i.toLowerCase()} company`;
}
const subjectNoun = (c: ResearchContext) => c.industries[0] ? subjectPhrase(c.industries[0]) : (c.segments[0]?.toLowerCase() ?? "");
const geo = (c: ResearchContext) => c.geographies[0] ?? "";
/** The goal's narrowing for one category, when it applies. */
const goalFor = (c: ResearchContext, cat: LisaCategory) => c.goal?.applied && c.kind === "market" && c.goal.categories.includes(cat) ? c.goal : null;
const nounFor = (c: ResearchContext, cat: LisaCategory) => { const g = goalFor(c, cat); return g?.segment ? subjectPhrase(g.segment) : subjectNoun(c); };
const geoFor = (c: ResearchContext, cat: LisaCategory) => goalFor(c, cat)?.place ?? geo(c);
const forCategory = (c: ResearchContext, cat: LisaCategory) => c.triggers.declared.filter((t) => triggerCategory(t) === cat);

function whyFor(c: ResearchContext, cat: LisaCategory, event: string, basis: BasisRef[]): string {
  const offer = c.offer.value_prop ?? c.offer.category ?? c.offer.product;
  const declared = basis.some((x) => x.field === "buying_triggers.declared");
  const pain = c.pains[0];
  const g = goalFor(c, cat);
  const goal = g ? g.text : c.goals[0];
  const parts = [declared ? `you declared "${event}" as a buying trigger` : `a ${cat.replace("_", " ")} event is a moment ${nounFor(c, cat) || "a target company"} re-evaluates suppliers`];
  if (offer) parts.push(`and your offer (${offer.slice(0, 90)}) addresses what that change creates${pain ? ` — e.g. ${pain.slice(0, 60)}` : ""}`);
  if (goal) parts.push(`(goal: ${goal.slice(0, 70)})`);
  return parts.join(" ");
}

/** The objectives for every watched category, from the Brain's own words. Deterministic. */
export function researchObjectives(c: ResearchContext): ResearchObjective[] {
  const out: ResearchObjective[] = [];
  const sameEvent = (a: string, b: string) => { const x = stems(a), y = stems(b); return x.size === y.size && [...x].every((w) => y.has(w)); };
  const add = (cat: LisaCategory, event: string, basis: BasisRef[]) => {
    const e = clean(event);
    if (!e || out.some((o) => o.category === cat && sameEvent(o.event, e))) return;
    const scope = c.kind === "company" && c.subject ? c.subject.name : `${nounFor(c, cat) || "target companies"}${geoFor(c, cat) ? ` in ${geoFor(c, cat)}` : ""}`;
    const g = goalFor(c, cat);
    out.push({ id: `${cat}:${out.filter((o) => o.category === cat).length + 1}`, category: cat, event: e,
      intent: `Find ${scope} where ${e}: ${whyFor(c, cat, e, basis)}.`,
      basis: g ? [...basis, { field: `goals (${g.source})`, value: g.text }] : basis,
      ...(g ? { scope: { goal_id: g.goal_id, segment: g.segment, place: g.place } } : {}) });
  };
  const brainSites = siteTermsFrom(c.triggers.declared);
  for (const cat of c.categories) {
    const max = maxFor(cat);
    // PRECEDENCE: what the user asked for in THIS plan, then the Brain's declared triggers, then the
    // Brain's other fields. Each list is already in the workspace's own order.
    const asked: Array<{ e: string; b: BasisRef[] }> = [];
    const declared = forCategory(c, cat).map((t) => ({ e: eventPhrase(t), b: [{ field: "buying_triggers.declared", value: t }] }));
    const fromBrain: Array<{ e: string; b: BasisRef[] }> = [];
    if (cat === "hiring") {
      asked.push(...c.roles.map((r) => ({ e: `hiring ${r}`, b: [{ field: "plan.roles", value: r }] })));
      if (!c.roles.length) fromBrain.push(...c.triggers.hiring.map((r) => ({ e: /hir/i.test(r) ? eventPhrase(r) : `hiring ${eventPhrase(r)}`, b: [{ field: "buying_triggers.hiring", value: r }] })));
    }
    if (cat === "funding") fromBrain.push(...c.triggers.funding.map((t) => ({ e: eventPhrase(t), b: [{ field: "buying_triggers.funding", value: t }] })));
    if (cat === "technology") {
      fromBrain.push(...c.triggers.technology.map((t) => ({ e: eventPhrase(t), b: [{ field: "buying_triggers.technology", value: t }] })));
      fromBrain.push(...c.tools.slice(0, 2).map((t) => ({ e: `implements ${t}`, b: [{ field: "competitors_and_tools", value: t }] })));
    }
    if (cat === "leadership_change") fromBrain.push(...c.buyer_titles.slice(0, 2).map((t) => ({ e: `appoints new ${t}`, b: [{ field: "buyer_personas.titles", value: t }] })));
    if (cat === "expansion") {
      for (const f of c.facility_types ?? []) if (FACILITY_WORD[f]) asked.push({ e: `opens new ${FACILITY_WORD[f]}`, b: [{ field: "plan.facility_types", value: f }] });
      // The kind of site THIS customer's buyers open, in the Brain's own word ("branch", "clinic").
      if (brainSites[0] && !declared.length) fromBrain.push({ e: `opens new ${brainSites[0]}`, b: [{ field: "buying_triggers.declared", value: brainSites[0] }] });
    }
    for (const x of [...asked, ...declared, ...fromBrain]) { if (out.filter((o) => o.category === cat).length >= max) break; add(cat, x.e, x.b); }
    // Nothing in the Brain for this category: one generic, industry-agnostic event (basis says so).
    if (!out.some((o) => o.category === cat)) add(cat, GENERIC_EVENT[cat], [{ field: "category_default", value: cat }]);
  }
  return out;
}

// The words trade headlines use for each event (quality phase 2026-12-26): "raises funding" is a start-up's
// phrase; an established small company "receives an investment" or sells a stake.
const GENERIC_EVENT: Record<LisaCategory, string> = {
  expansion: "expands OR opens new location adds jobs", funding: "receives investment OR funding", hiring: "to hire workers OR hiring new jobs",
  product_launch: "launches OR introduces new product line OR service", leadership_change: "names new president OR chief executive",
  technology: "selects OR implements new software OR ERP system",
};

// ── QUERIES ────────────────────────────────────────────────────────────────────────────────

/** At most this many industries take turns: with a weekly scan every one is searched at least monthly or so. */
const MAX_ROTATION = 5;
const squash = (s: string) => s.replace(/\s+/g, " ").trim();
// A TRIGGER THAT IS ONLY A CATEGORY NAME ("Market expansion", "Hiring growth") is a label, not something
// a headline says: searched verbatim it returns market reports, not companies (quality audit 2026-12-26).
// It is searched as the event it stands for; a trigger in the customer's own words is kept as written.
const LABEL_WORDS = new Set(["market", "expansion", "growth", "hiring", "funding", "leadership", "change", "changes", "product", "products",
  "launch", "launches", "technology", "adoption", "recent", "business", "company"]);
const isLabel = (e: string) => tokens(e).every((w) => LABEL_WORDS.has(w));
const LABEL_EVENT: Record<LisaCategory, string> = {
  expansion: "opens new facility adds jobs", funding: "receives investment OR \"growth equity\" OR \"majority stake\" OR funding", hiring: "to hire workers OR \"create jobs\" OR \"hiring event\"",
  product_launch: "launches OR introduces new product line", leadership_change: "names new president OR CEO", technology: "selects OR implements ERP OR software OR automation system",
};
/** The same category's earlier objectives that use the small-company expansion wording (one phrasing each). */
const PLANT_OR_LABEL = (o: ResearchObjective) => isLabel(o.event) || o.event === "opens new plant";
function templateQuery(c: ResearchContext, o: ResearchObjective, objectives: readonly ResearchObjective[]): string {
  if (c.kind === "company" && c.subject) {
    const named = c.subject.domain ? `"${c.subject.name}" OR ${c.subject.domain}` : `"${c.subject.name}"`;
    return squash(`${named} ${o.event}`);
  }
  const noun = nounFor(c, o.category), place = geoFor(c, o.category), label = isLabel(o.event);
  // D1 (2026-12-19) tuned these for a ≤ 500-employee target, but a plan drafted from the Brain skipped
  // them: national press releases, hence large enterprises, came first again.
  if (smallTarget(c) && noun) {
    if (o.category === "expansion" && PLANT_OR_LABEL(o)) {
      const nth = objectives.filter((x) => x.category === "expansion" && PLANT_OR_LABEL(x)).indexOf(o);
      const small = smallExpansionQueries(noun, place)[nth];
      if (small) return small;
    }
    if (label) return squash(`family-owned OR privately held ${noun} ${LABEL_EVENT[o.category]} ${place}`);
  }
  return squash(`${noun} ${label ? LABEL_EVENT[o.category] : o.event} ${place}`);
}

/** The plan with no model: Brain objectives, one query each, within the category and plan caps. */
export function deterministicResearchPlan(c: ResearchContext, cap = MAX_QUERIES_PER_PLAN): ResearchPlanV1 {
  const objectives = researchObjectives(c);
  const queries: ResearchQuery[] = [];
  // The industries searches take turns through: the target's own, minus anything excluded. A goal that
  // chose one industry keeps it: only its place and wording stand.
  const turns = c.rotate_industries ? c.industries.filter((i) => !c.excluded_terms.some((e) => overlaps(i, e))).slice(0, MAX_ROTATION) : [];
  const rotates = turns.length > 1;
  for (const o of objectives) {
    if (queries.length >= cap) break;
    if (rotates && !o.scope?.segment) {
      // Each search starts at a different industry, so even a single run covers several.
      const k = queries.length % turns.length, order = [...turns.slice(k), ...turns.slice(0, k)];
      const all = order.map((industry) => ({ industry, query: templateQuery({ ...c, industries: [industry] }, o, objectives) }))
        .filter((x) => x.query && !queries.some((y) => y.query === x.query));
      if (all.length) { queries.push({ objective_id: o.id, category: o.category, query: all[0].query, source: "brain_template", industry: all[0].industry, variants: all.slice(1) }); }
      continue;
    }
    const q = templateQuery(c, o, objectives);
    if (q && !queries.some((x) => x.query === q)) queries.push({ objective_id: o.id, category: o.category, query: q, source: "brain_template" });
  }
  return { version: RESEARCH_PLAN_VERSION, basis: "brain_template", model: null, objectives, queries,
    site_terms: siteTermsFrom([...objectives.filter((o) => o.category === "expansion").map((o) => o.event), ...c.triggers.declared]), rejected: [],
    ...(c.goal ? { goal_scope: c.goal } : {}), ...(rotates ? { rotation: { industries: turns } } : {}) };
}

// ── MODEL REFINEMENT (optional; injected generator) ────────────────────────────────────────

export interface ResearchModelInput {
  offer: ResearchContext["offer"]; industries: string[]; segments: string[]; geographies: string[];
  company_size: ResearchContext["company_size"]; goals: string[]; pains: string[]; excluded_terms: string[];
  subject: ResearchContext["subject"];
  objectives: Array<{ id: string; category: string; event: string; intent: string; max_queries: number; must_include?: string[] }>;
}
export type ResearchGenerate = (input: ResearchModelInput) => Promise<{ ok: true; value: unknown; model: string } | { ok: false; code: string }>;

export const RESEARCH_SYSTEM_PROMPT = [
  "You write web-search queries that find NEWS of business events for a B2B company's market research.",
  "For each objective, write at most max_queries short search queries (under 120 characters) in the target customers' own domain language.",
  "Each query must be about the objective's event, for companies in the stated industries or segments (or the named subject), and may include the geography.",
  "Never name a specific company unless a subject is given. Never use search operators other than OR, quotes or minus signs. Never include an excluded term.",
  "When an objective lists must_include, every query for it must contain those words (the segment and the place a goal chose).",
  "Return only queries; do not explain.",
].join("\n");

export const RESEARCH_SCHEMA = {
  type: "object", additionalProperties: false, required: ["queries"],
  properties: { queries: { type: "array", maxItems: MAX_QUERIES_PER_PLAN, items: {
    type: "object", additionalProperties: false, required: ["objective_id", "query"],
    properties: { objective_id: { type: "string" }, query: { type: "string" } } } } },
} as const;

/** The production generator: the routed planning model, strict schema. Tests inject their own. */
export function gptResearchGenerate(deps: Parameters<typeof gptStructured>[1] = {}): ResearchGenerate {
  return async (input) => {
    const route = routeModel("execution_plan");
    const r = await gptStructured<Record<string, unknown>>({
      purpose: route.stage, system: RESEARCH_SYSTEM_PROMPT, user: JSON.stringify(input),
      schema: { name: "lisa_research_queries_v1", schema: RESEARCH_SCHEMA as unknown as Record<string, unknown> },
      model: route.model, reasoningEffort: route.reasoning_effort, tier: route.tier, routing_reason: route.reason, temperature: 0, maxTokens: 1200,
    }, deps);
    return r.ok ? { ok: true, value: r.value, model: route.model } : { ok: false, code: String(r.code) };
  };
}

export function modelInputFor(c: ResearchContext, plan: ResearchPlanV1): ResearchModelInput {
  const perObjective = (id: string) => plan.queries.filter((q) => q.objective_id === id).length;
  return { offer: c.offer, industries: c.industries, segments: c.segments, geographies: c.geographies, company_size: c.company_size,
    goals: c.goals.slice(0, 3), pains: c.pains.slice(0, 3), excluded_terms: c.excluded_terms, subject: c.subject ?? null,
    objectives: plan.objectives.filter((o) => perObjective(o.id) > 0)
      .map((o) => ({ id: o.id, category: o.category, event: o.event, intent: o.intent, max_queries: perObjective(o.id),
        ...(o.scope ? { must_include: [o.scope.segment, o.scope.place].filter((x): x is string => !!x) } : {}) })) };
}

/** Why a proposed query is refused, or null when it may be used. */
export function queryProblem(raw: string, c: ResearchContext, o: ResearchObjective): string | null {
  const q = squash(raw);
  if (q.length < 8) return "too_short";
  if (q.length > MAX_QUERY_CHARS) return "too_long";
  if (/https?:|www\.|\bsite:|\b(inurl|intitle|filetype|before|after):/i.test(q)) return "operator_or_url";
  const qs = stems(q);
  const hits = (terms: readonly string[]) => terms.some((t) => tokens(t).some((w) => qs.has(stem(w))));
  for (const ex of c.excluded_terms) if (tokens(ex).length && tokens(ex).every((w) => qs.has(stem(w)))) return `excluded_term:${ex}`;
  if (c.kind === "company" && c.subject) {
    const named = q.toLowerCase().includes(c.subject.name.toLowerCase()) || (!!c.subject.domain && q.toLowerCase().includes(c.subject.domain.toLowerCase()));
    return named ? null : "subject_missing";
  }
  // A goal's narrowing is part of the approved plan: a rephrasing may not drop its segment or place.
  if (o.scope) {
    if (o.scope.place && !q.toLowerCase().includes(o.scope.place.toLowerCase())) return "goal_scope_dropped:place";
    if (o.scope.segment && !tokens(o.scope.segment).some((w) => qs.has(stem(w)))) return "goal_scope_dropped:segment";
  }
  // ANCHORED: about the ICP (industry / segment words) or the objective's own event words.
  const icp = hits([...c.industries, ...c.segments]);
  // A label objective ("Market expansion") is searched as its event, so either wording is on it.
  const anchors = o.category === "expansion" && PLANT_OR_LABEL(o) || isLabel(o.event) ? `${o.event} ${LABEL_EVENT[o.category]}` : o.event;
  const event = tokens(anchors).filter((w) => !["opens", "new", "hiring", "appoints", "implements", "raises", "launches"].includes(w));
  const onEvent = event.length ? event.some((w) => qs.has(stem(w))) : true;
  if (!icp && !onEvent) return "not_anchored";
  if (!onEvent && o.basis.some((b) => b.field !== "category_default")) return "off_objective";
  return null;
}

/**
 * Refine the deterministic plan with the model. The model REPLACES an objective's queries, never adds
 * (the drafted count is the approved bound). A failed call, invalid shape or refused query keeps the
 * deterministic query for that objective. Never throws.
 */
export async function refineResearchPlan(c: ResearchContext, base: ResearchPlanV1, generate: ResearchGenerate): Promise<ResearchPlanV1> {
  let g: Awaited<ReturnType<ResearchGenerate>>;
  try { g = await generate(modelInputFor(c, base)); } catch { g = { ok: false, code: "generator_threw" }; }
  if (!g.ok) return { ...base, rejected: [{ objective_id: null, query: "", reason: `model_unavailable:${g.code}` }] };
  const proposed = Array.isArray((g.value as { queries?: unknown })?.queries) ? (g.value as { queries: unknown[] }).queries : null;
  if (!proposed) return { ...base, rejected: [{ objective_id: null, query: "", reason: "invalid_shape" }] };
  const rejected: ResearchPlanV1["rejected"] = [];
  const byObjective = new Map<string, string[]>();
  for (const p of proposed) {
    const id = clean((p as Record<string, unknown>)?.objective_id), q = squash(clean((p as Record<string, unknown>)?.query));
    const o = base.objectives.find((x) => x.id === id);
    if (!o) { rejected.push({ objective_id: id || null, query: q, reason: "unknown_objective" }); continue; }
    const allowed = base.queries.filter((x) => x.objective_id === id).length;
    const have = byObjective.get(id) ?? [];
    if (have.length >= allowed) { rejected.push({ objective_id: id, query: q, reason: "over_objective_bound" }); continue; }
    const why = queryProblem(q, c, o);
    if (why) { rejected.push({ objective_id: id, query: q, reason: why }); continue; }
    if (have.includes(q) || base.queries.some((x) => x.objective_id !== id && x.query === q)) { rejected.push({ objective_id: id, query: q, reason: "duplicate" }); continue; }
    byObjective.set(id, [...have, q]);
  }
  const queries: ResearchQuery[] = [];
  for (const o of base.objectives) {
    const det = base.queries.filter((x) => x.objective_id === o.id);
    const mod = byObjective.get(o.id) ?? [];
    det.forEach((d, i) => queries.push(mod[i] && !d.variants?.length ? { objective_id: o.id, category: o.category, query: mod[i], source: "model" } : d));
  }
  const used = queries.filter((q) => q.source === "model").length;
  return { ...base, queries, rejected, model: used ? g.model : null,
    basis: used === 0 ? "brain_template" : used === queries.length ? "model" : "mixed" };
}

// ── STORAGE ────────────────────────────────────────────────────────────────────────────────

/** A stored research block, validated; null when absent or not this version (legacy plan). */
export function storedResearch(v: unknown, categories: readonly string[]): { queries: ResearchQuery[]; site_terms: string[] } | null {
  const r = v as Partial<ResearchPlanV1> | null;
  if (!r || r.version !== RESEARCH_PLAN_VERSION || !Array.isArray(r.queries)) return null;
  const queries = r.queries.filter((q): q is ResearchQuery => !!q && typeof q.query === "string" && !!q.query.trim()
    && typeof q.category === "string" && categories.includes(q.category) && !!collectorFor(q.category))
    .map((q) => ({ objective_id: String(q.objective_id ?? ""), category: q.category, query: squash(q.query).slice(0, MAX_QUERY_CHARS), source: q.source === "model" ? "model" as const : "brain_template" as const,
      ...(Array.isArray(q.variants) ? { variants: q.variants.filter((v) => !!v && typeof v.query === "string" && !!v.query.trim()).slice(0, MAX_ROTATION - 1)
        .map((v) => ({ industry: clean(v.industry), query: squash(v.query).slice(0, MAX_QUERY_CHARS) })) } : {}) }));
  if (!queries.length) return null;
  const site_terms = Array.isArray(r.site_terms) ? r.site_terms.map(clean).filter((t) => SITE_NOUN.test(t)).slice(0, MAX_SITE_TERMS) : [];
  return { queries, site_terms };
}

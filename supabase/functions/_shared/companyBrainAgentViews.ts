// COMPANY BRAIN V1 — WHAT EACH AGENT RECEIVES.
//
// One SharedBrainContext (companyBrainContextLoader.ts) → four narrow,
// deterministic views. Every value in a view comes from the effective profile
// or from a SERVABLE memory item; nothing is inferred here, nothing is filled.
// Every memory-derived line carries its provenance tag so a prompt can say
// "you said" versus "an approved LISA suggestion".
//
// ATLAS's view is the published interface contract for the lead track
// (docs/plans/company-brain/ATLAS_BRAIN_CONTRACT.md): this module produces it;
// ATLAS-owned code decides when to consume it.
//
// PURE.

import type { SharedBrainContext } from "./companyBrainContextLoader.ts";
import { decidedAgainst, matchExclusion, provenanceTag, type MemoryItem } from "./brainMemoryModel.ts";
import { companyRuleMatch, type ExclusionKind, type ExclusionRef, placeRuleMatch } from "./atlasExclusionScreen.ts";
import { normalizePhrase } from "./exclusionPhrase.ts";
import { emptyStrategy, type BrainStrategy } from "./brainStrategy/strategy.ts";
import type { StrategicGoal } from "./brainStrategy/goalModel.ts";
import { triggerPriorities } from "./brainStrategy/businessModel.ts";
import { compileAgentContext, lisaResearchIntents, type AgentTask, type ResearchIntent } from "./brainStrategy/agentContext.ts";
import type { TriggerType } from "./brainStrategy/concepts.ts";

export type BrainAgent = "orion" | "atlas" | "lyra" | "lisa";

const textOf = (m: MemoryItem): string => {
  if (typeof m.value === "string") return m.value;
  if (Array.isArray(m.value)) return m.value.join(", ");
  if (m.value_type === "number_range") {
    const v = m.value as { min?: number | null; max?: number | null };
    return v.min != null && v.max != null ? `${v.min}–${v.max}` : v.min != null ? `${v.min}+` : `up to ${v.max}`;
  }
  const v = (m.value ?? {}) as Record<string, unknown>;
  if (typeof v.outcome === "string") {
    const subj = (v.subject ?? {}) as Record<string, unknown>;
    return `${v.outcome}${typeof subj.label === "string" ? ` — ${subj.label}` : ""}${typeof v.note === "string" ? ` (${v.note})` : ""}`;
  }
  if (typeof v.name === "string") return `${v.name}${typeof v.domain === "string" ? ` (${v.domain})` : ""}`;
  if (typeof v.value === "string") return `${typeof v.type === "string" ? `${v.type}: ` : ""}${v.value}`;
  return JSON.stringify(v);
};

// ───────────────────────────────────────────────────────────────── ATLAS ────

/** The ATLAS interface contract, v1. Additive fields only; never remove one. */
export interface AtlasBrainContract {
  contract_version: "atlas-brain-v1";
  workspace_id: string;
  status: SharedBrainContext["status"];
  fingerprint: string;
  industries: string[];
  company_size: { min: number | null; max: number | null };
  geography: string[];
  exclusions: { industries: string[]; companies: string[]; geographies: string[]; keywords: string[] };
  /**
   * EVERY exclusion ATLAS screens against, with its provenance: the canonical profile's ICP
   * disqualifiers and the approved, servable memory exclusions (memory_id). Additive (2026-12-01):
   * `exclusions` above carried memory only, so a profile exclusion never reached qualification.
   */
  exclusion_refs: ExclusionRef[];
  /** Lead / account refs a person rejected. Scoped: NOT an industry or company rule. */
  rejected_lead_refs: string[];
  rejected_account_refs: string[];
  /** When the ICP last changed (profile section or preference), ISO, or null. */
  icp_changed_at: string | null;
}

export function atlasView(ctx: SharedBrainContext, now: Date = new Date()): AtlasBrainContract {
  const t = ctx.canonical.target_customer;
  const icpChanges = ctx.recent_changes.filter((c) =>
    (c.kind === "profile" && (c.key === "target_customer" || c.key === "icp")) ||
    (c.kind === "memory" && c.key.startsWith("icp.")));
  const all = [...ctx.decisions];
  return {
    contract_version: "atlas-brain-v1",
    workspace_id: ctx.workspace_id,
    status: ctx.status,
    fingerprint: ctx.fingerprint,
    industries: t.industries,
    company_size: { min: t.company_size.min ?? null, max: t.company_size.max ?? null },
    geography: t.geography,
    exclusions: {
      industries: ctx.exclusions.industries, companies: ctx.exclusions.companies,
      geographies: ctx.exclusions.geographies, keywords: ctx.exclusions.keywords,
    },
    exclusion_refs: exclusionRefsOf(ctx),
    rejected_lead_refs: [...decidedAgainst(all, "lead", now)],
    rejected_account_refs: [...decidedAgainst(all, "account", now)],
    icp_changed_at: icpChanges[0]?.at ?? null,
  };
}

// ───────────────────────────────────────────────────────────────── ORION ────

export interface OrionBrainView {
  goals: Array<{ text: string; source: string }>;
  exclusions: SharedBrainContext["exclusions"];
  competitors: SharedBrainContext["competitors"];
  rejected_lead_refs: Set<string>;
  dismissed_signal_refs: Set<string>;
  rejected_recommendation_refs: Set<string>;
  recent_changes: SharedBrainContext["recent_changes"];
  /** Preferences ORION may cite ("sales priority: Nordic logistics — you"). */
  cited_preferences: Array<{ memory_id: string; text: string; source: string }>;
  needs_review: number;
  pending_proposals: number;
  /** W2: the same goals, parsed (objective, targets, triggers, metric, horizon). `goals` is unchanged. */
  strategic_goals: StrategicGoal[];
  strategy_id: string;
}

export function orionView(ctx: SharedBrainContext, now: Date = new Date()): OrionBrainView {
  const all = [...ctx.decisions];
  return {
    goals: ctx.goals,
    exclusions: ctx.exclusions,
    competitors: ctx.competitors,
    rejected_lead_refs: decidedAgainst(all, "lead", now),
    dismissed_signal_refs: decidedAgainst(all, "signal", now),
    rejected_recommendation_refs: decidedAgainst(all, "recommendation", now),
    recent_changes: ctx.recent_changes,
    cited_preferences: ctx.preferences.filter((p) => p.category !== "exclusions").map((p) => ({
      memory_id: p.id, text: `${p.fact_key}: ${textOf(p)}`, source: provenanceTag(p),
    })),
    needs_review: ctx.needs_review.length,
    pending_proposals: ctx.pending_proposals,
    strategic_goals: strategyOf(ctx).goals,
    strategy_id: strategyOf(ctx).strategy_id,
  };
}

// ────────────────────────────────────────────────────────────────── LYRA ────

export interface LyraBrainView {
  products: Array<{ text: string; source: string }>;
  positioning: SharedBrainContext["canonical"]["positioning"];
  audiences: string[];
  brand_voice: { tone: string | null; voice_notes: string[]; avoid: string[] };
  content_preferences: Array<{ text: string; source: string }>;
  /** The ONLY company claims content may make beyond the profile text. */
  claimable_facts: Array<{ text: string; source: string }>;
  competitors_not_us: string[];
}

export function lyraView(ctx: SharedBrainContext): LyraBrainView {
  const n = ctx.canonical.normalized;
  return {
    products: ctx.facts.filter((f) => f.category === "products").map((f) => ({ text: textOf(f), source: provenanceTag(f) })),
    positioning: ctx.canonical.positioning,
    audiences: [...ctx.canonical.target_customer.segments, ...ctx.canonical.buyer_personas.titles ?? []].filter(Boolean),
    brand_voice: { tone: n.brand_voice.tone || null, voice_notes: ctx.canonical.brand_voice.voice_notes, avoid: n.brand_voice.avoid },
    content_preferences: ctx.preferences.filter((p) => p.category === "content" || p.category === "brand_voice")
      .map((p) => ({ text: `${p.fact_key.replace(/^content\./, "")}: ${textOf(p)}`, source: provenanceTag(p) })),
    claimable_facts: ctx.facts.filter((f) => f.category !== "competitors")
      .map((f) => ({ text: `${f.fact_key}: ${textOf(f)}`, source: provenanceTag(f) })),
    competitors_not_us: ctx.competitors.map((c) => c.name),
  };
}

// ────────────────────────────────────────────────────────────────── LISA ────

export interface LisaBrainView {
  industries: string[];
  geography: string[];
  competitors: SharedBrainContext["competitors"];
  /** Domains a person asked to watch (monitoring_subjects), passed in by the caller. */
  monitored_accounts: string[];
  priorities: string[];
  exclusions: SharedBrainContext["exclusions"];
  dismissed_signal_refs: string[];
  /** W2: parsed goals (`priorities` keeps the raw text). */
  strategic_goals: StrategicGoal[];
  /** W2: the collectable buying triggers this business declared, most-declared first. */
  watch_triggers: Array<{ type: TriggerType; because: string[] }>;
  /** W2: goal-driven research intents (empty when nothing is known; LISA keeps its templates). Not used for collection yet. */
  research_intents: ResearchIntent[];
  strategy_id: string;
}

export function lisaView(ctx: SharedBrainContext, monitored: string[] = [], now: Date = new Date()): LisaBrainView {
  return {
    industries: ctx.canonical.target_customer.industries,
    geography: ctx.canonical.target_customer.geography,
    competitors: ctx.competitors,
    monitored_accounts: monitored,
    priorities: ctx.goals.map((g) => g.text),
    exclusions: ctx.exclusions,
    dismissed_signal_refs: [...decidedAgainst([...ctx.decisions], "signal", now)],
    strategic_goals: strategyOf(ctx).goals,
    watch_triggers: triggerPriorities(strategyOf(ctx).understanding),
    research_intents: lisaResearchIntents(strategyOf(ctx).goals, strategyOf(ctx).understanding, now),
    strategy_id: strategyOf(ctx).strategy_id,
  };
}

// ─────────────────────────────────────────────────────── prompt rendering ────

/**
 * The MEMORY block an agent prompt appends after its existing COMPANY BRAIN
 * block. Deterministic: same context → same text. Bounded: lowest-priority
 * lines are dropped first until it fits `maxChars`, and the block says so.
 */
export function renderBrainMemoryBlock(ctx: SharedBrainContext, agent: BrainAgent, maxChars = 1800): string {
  if (ctx.status === "missing") {
    return "COMPANY MEMORY: none — this workspace has no Company Brain yet. Do not assume anything about the company; say what is missing.";
  }
  // [priority, line] — lower number = more important, kept longest.
  const lines: Array<[number, string]> = [];
  const ex = ctx.exclusions;
  const exParts = [
    ex.industries.length ? `industries: ${ex.industries.join(", ")}` : "",
    ex.companies.length ? `companies: ${ex.companies.join(", ")}` : "",
    ex.geographies.length ? `geographies: ${ex.geographies.join(", ")}` : "",
    ex.keywords.length ? `keywords: ${ex.keywords.join(", ")}` : "",
  ].filter(Boolean);
  if (exParts.length) lines.push([0, `- Never target or recommend (explicit exclusions, set by the team): ${exParts.join("; ")}.`]);
  for (const g of ctx.goals.slice(0, 4)) lines.push([1, `- Goal: ${g.text} [${g.source}]`]);
  const prefs = ctx.preferences.filter((p) => p.category !== "exclusions");
  for (const p of prefs) {
    const relevant = agent === "lyra" ? true : !(p.category === "content" || p.category === "brand_voice");
    if (relevant) lines.push([2, `- Preference ${p.fact_key}: ${textOf(p)} [${provenanceTag(p)}]`]);
  }
  if (agent === "lyra" || agent === "orion") {
    for (const f of ctx.facts.filter((f) => f.category !== "competitors")) {
      // B2.3: a correction says what is true AND what to stop believing.
      const v = f.value as { wrong?: unknown; right?: unknown } | null;
      if (f.category === "corrections" && v && typeof v.right === "string") {
        lines.push([1, `- Correction (the team corrected this; it overrides anything else you saw): ${v.right}${typeof v.wrong === "string" ? ` — NOT "${v.wrong}"` : ""} [${provenanceTag(f)}]`]);
      } else {
        lines.push([3, `- Fact ${f.fact_key}: ${textOf(f)} [${provenanceTag(f)}]`]);
      }
    }
  }
  if (ctx.competitors.length) {
    lines.push([2, `- Competitors (not us): ${ctx.competitors.map((c) => c.domain ? `${c.name} (${c.domain})` : c.name).join(", ")}`]);
  }
  const decisions = ctx.decisions.filter((d) =>
    agent === "atlas" ? d.scope === "lead" || d.scope === "account"
    : agent === "lisa" ? d.scope === "signal"
    : agent === "lyra" ? d.scope === "content" || d.category === "brand_preference"
    : true);
  for (const d of decisions.slice(0, 8)) {
    lines.push(d.scope === "workspace"
      // B2.3: a standing business decision the team recorded (workspace-wide categories only).
      ? [2, `- Business decision (${d.category.replace(/_/g, " ")}): ${textOf(d)} — a standing decision by the team [${provenanceTag(d)}]`]
      : [4, `- Decision ${d.category}${d.scope_ref ? ` on ${d.scope} ${d.scope_ref}` : ""}: ${textOf(d)} — applies to that ${d.scope} only`]);
  }
  if (ctx.needs_review.length) {
    lines.push([5, `- ${ctx.needs_review.length} memory item(s) are stale or disputed and are NOT included above.`]);
  }

  const head = "COMPANY MEMORY (confirmed by the team unless tagged otherwise; anything not listed here or in the Company Brain is unknown — do not assert it):";
  if (!lines.length) return `${head}\n- (no preferences, decisions or approved facts recorded yet)`;
  const ordered = lines.map((l, i) => ({ p: l[0], i, t: l[1] }));
  let kept = [...ordered];
  const size = (xs: typeof kept) => head.length + xs.reduce((a, x) => a + x.t.length + 1, 0);
  let dropped = 0;
  while (kept.length && size(kept) > maxChars) {
    const worst = kept.reduce((w, x) => (x.p > w.p || (x.p === w.p && x.i > w.i) ? x : w));
    kept = kept.filter((x) => x !== worst);
    dropped++;
  }
  kept.sort((a, b) => a.i - b.i);
  return [head, ...kept.map((x) => x.t), ...(dropped ? [`- (${dropped} lower-priority memory line(s) omitted to fit)`] : [])].join("\n");
}

// ───────────────────────────────────────── B2.4: one Brain, every agent ────

/** What an agent output records about the Brain it was given (stamped on briefs, drafts, scans, replies). */
export interface AgentBrainStamp {
  agent: BrainAgent;
  brain_context_id: string | null;
  brain_fingerprint: string | null;
  brain_status: SharedBrainContext["status"] | "unavailable";
}

export function agentBrainStamp(ctx: SharedBrainContext | null, agent: BrainAgent): AgentBrainStamp {
  return {
    agent,
    brain_context_id: ctx?.context_id ?? null,
    brain_fingerprint: ctx?.fingerprint ?? null,
    brain_status: ctx ? ctx.status : "unavailable",
  };
}

// ─────────────────────────────────────────── W2: strategic context (shadow) ────
//
// What each agent WOULD receive from the strategic layer. Nothing appends these to a prompt yet
// (that is W9); the Company Brain inspector shows them so people can review them first.

/** The context's strategy; an empty one for a context built without it (old fixtures, fakes). */
export function strategyOf(ctx: SharedBrainContext): BrainStrategy {
  return (ctx as Partial<SharedBrainContext>).strategy ?? emptyStrategy(ctx.context_id);
}

/** The strategic block for one agent task. Ranking and explanation context only. */
export function strategicContextBlock(ctx: SharedBrainContext, task: AgentTask, now: Date = new Date(), maxChars?: number): string {
  if (ctx.status === "missing") return `STRATEGIC CONTEXT (${task}): none — this workspace has no Company Brain yet.`;
  const s = strategyOf(ctx);
  return compileAgentContext(task, { goals: s.goals, understanding: s.understanding, learned: s.learned, now, maxChars }).text;
}

/**
 * What an output would record about the strategy it was given. Separate from AgentBrainStamp on
 * purpose: that stamp is a stored, tested contract (B2.4) and is not changed.
 */
export interface AgentStrategyStamp {
  task: AgentTask;
  strategy_id: string | null;
  strategy_version: string | null;
  strategic_context_id: string | null;
  goals_parsed: number;
  understanding_level: "none" | "partial" | "working" | "unavailable";
}
export function agentStrategyStamp(ctx: SharedBrainContext | null, task: AgentTask, now: Date = new Date()): AgentStrategyStamp {
  if (!ctx) return { task, strategy_id: null, strategy_version: null, strategic_context_id: null, goals_parsed: 0, understanding_level: "unavailable" };
  const s = strategyOf(ctx);
  const block = compileAgentContext(task, { goals: s.goals, understanding: s.understanding, learned: s.learned, now });
  return {
    task, strategy_id: s.strategy_id, strategy_version: s.version, strategic_context_id: block.context_id,
    goals_parsed: s.goals.filter((g) => g.confidence !== "low").length, understanding_level: s.understanding.level,
  };
}

/**
 * The Company Brain inspector's view of the strategic layer (W2 shadow mode): what each agent task
 * WOULD receive, the parsed goals, the business understanding level and its gaps. Display only.
 */
export interface StrategicInspection {
  strategy_id: string;
  strategy_version: string;
  understanding_level: "none" | "partial" | "working";
  gaps: Array<{ section: string; impact: string }>;
  goals: Array<{ text: string; source: string; objective: string; confidence: string; deadline: string | null; deadline_anchor: string | null }>;
  learned: number;
  research_intents: ResearchIntent[];
  /**
   * R6 (honesty): what research_intents are. They explain the strategy; LISA does NOT search them.
   * What a plan searches is its stored research block (`target.scope.research`: objectives, queries and,
   * when the goal source is on, goal_scope), drafted once and approved.
   */
  research_intents_use: "explanation_only";
  research_intents_note: string;
  blocks: Record<"orion" | "atlas" | "lyra" | "lisa", string>;
}
export function strategicInspection(ctx: SharedBrainContext, now: Date = new Date()): StrategicInspection {
  const s = strategyOf(ctx);
  return {
    strategy_id: s.strategy_id, strategy_version: s.version,
    understanding_level: s.understanding.level, gaps: s.understanding.gaps,
    goals: s.goals.map((g) => ({ text: g.text, source: g.source, objective: g.objective, confidence: g.confidence,
      deadline: g.horizon?.deadline ?? null, deadline_anchor: g.horizon?.anchor ?? null })),
    learned: s.learned.length,
    research_intents: lisaResearchIntents(s.goals, s.understanding, now),
    research_intents_use: "explanation_only",
    research_intents_note: "Not used for searching. A monitoring plan searches the queries stored on it when it was drafted (its research objectives); goals shape those only when the goal research source is on.",
    blocks: {
      orion: strategicContextBlock(ctx, "orion.brief", now),
      atlas: strategicContextBlock(ctx, "atlas.sourcing", now),
      lyra: strategicContextBlock(ctx, "lyra.draft", now),
      lisa: strategicContextBlock(ctx, "lisa.monitoring", now),
    },
  };
}

/** The radar's preference shape (run-radar-scan readPrefs). */
export interface RadarPreferences {
  competitors: string[];
  disqualifiers: string[];
  industries: string[];
  geographies: string[];
  [key: string]: unknown;
}

/**
 * LISA's radar preferences from the SHARED context — the one rule the manual
 * radar scan applies (it used to merge memory by hand in its handler):
 *   · competitors: the profile's list plus approved competitor facts, minus any
 *     a person retracted after the profile listed them;
 *   · disqualifiers: the profile's plus every explicit exclusion (industries,
 *     companies, keywords) — exclusions only narrow;
 *   · industries / geography: the canonical ICP whenever an approved memory
 *     preference changed them (newest-wins, the loader's fold rule).
 * Pure. Stale, disputed, expired and unapproved memory never reaches here.
 */
export function lisaRadarPreferences<T extends RadarPreferences>(ctx: SharedBrainContext, base: T): T {
  const lc = (x: string) => x.trim().toLowerCase();
  const uniq = (xs: string[]) => [...new Map(xs.filter((x) => typeof x === "string" && x.trim()).map((x) => [lc(x), x.trim()])).values()];
  const retracted = new Set(ctx.retracted_competitors.map(lc));
  const applied = new Set(ctx.applied.map((a) => a.effect));
  return {
    ...base,
    competitors: uniq([...base.competitors, ...ctx.competitors.map((c) => c.name)]).filter((c) => !retracted.has(lc(c))),
    disqualifiers: uniq([...base.disqualifiers, ...ctx.exclusions.industries, ...ctx.exclusions.companies, ...ctx.exclusions.keywords]),
    industries: applied.has("target industries") ? [...ctx.canonical.target_customer.industries] : base.industries,
    geographies: applied.has("target geography") ? [...ctx.canonical.target_customer.geography] : base.geographies,
  };
}

/**
 * Does the Company Brain exclude this company? One answer for every reader of a stored company:
 *   text      free text about it (a lead's reason, a signal): approved exclusion memory only, as before;
 *   industry  its STORED account industry, and location its stored place: approved memory AND the
 *             exclusions stated in the profile (industries, company types, domains, keywords).
 * Acceptance 2026-12-26: ORION matched the text alone, so a hospital whose lead text did not say
 * "hospital" was recommended although the Brain excludes hospitals.
 *
 * WHAT THE MATCH RESTS ON decides what it does (owner rule, 2026-12-27):
 *   stated    the company itself, its website, a keyword in its name, or its VERIFIED headquarters: EXCLUDED;
 *   reported  an industry or keyword found only in a provider's label or in free text: NOT PROOF (16 of
 *             75 labels were wrong), so the company is verified first. ATLAS's own current check of
 *             that exclusion (`ruled_out`, see `ruledOutByAtlas`) settles it. Pure.
 */
export interface ExclusionHit { label: string; basis: "stated" | "reported" }
const exclusionKey = (v: string) => normalizePhrase(v).split(" ").filter((w) => w !== "and").join(" ");
/** What is known about the company. `location_verified`: ATLAS's company record proved it is the headquarters. */
export interface ExclusionFacts {
  name: string | null; domain: string | null; text?: string | null; industry?: string | null;
  location?: string | null; location_verified?: boolean; ruled_out?: readonly string[];
}
export function brainExclusionFor(
  ctx: SharedBrainContext, c: ExclusionFacts,
): ExclusionHit | null {
  const refs = exclusionRefsOf(ctx);
  const of = (...kinds: ExclusionKind[]) => refs.filter((r) => kinds.includes(r.kind)).map((r) => r.value);
  const none = { industries: [], companies: [], keywords: [], geographies: [], items: [] };
  const self = companyRuleMatch(of("company", "domain"), c), place = placeRuleMatch(of("geography"), c.location, c.location_verified === true);
  const inName = matchExclusion({ ...none, keywords: of("keyword") }, { name: c.name });
  if (self?.basis === "stated") return { label: `company ${self.value}`, basis: "stated" };
  if (place?.basis === "stated") return { label: `geography ${place.value}`, basis: "stated" };
  if (inName) return { label: inName, basis: "stated" };
  if (self) return { label: `company ${self.value}`, basis: "reported" };
  if (place) return { label: `geography ${place.value}`, basis: "reported" };
  const settled = new Set((c.ruled_out ?? []).map(exclusionKey));
  const open = (xs: readonly string[]) => xs.filter((x) => !settled.has(exclusionKey(x)));
  const reported = (c.text ? matchExclusion({ ...none, industries: open(ctx.exclusions.industries), keywords: open(ctx.exclusions.keywords) }, { industry: c.text }) : null)
    ?? matchExclusion({ ...none, industries: open(of("industry", "company_type")), keywords: open(of("keyword")) }, { industry: c.industry });
  return reported ? { label: reported, basis: "reported" } : null;
}

/**
 * The excluded industries a lead's CURRENT ATLAS verification checked and ruled out, from the ids of its
 * stored checks (missionContract/brain.ts `…exclusion:industry:<slug>`). A rule added after that
 * verification has no check, so a "qualified" verdict alone never settles it.
 */
export function ruledOutByAtlas(e: { atlas?: { verdict: string | null; stale?: boolean } | null; d2?: { verification_checks: unknown } | null }): string[] {
  if (!e.atlas?.verdict || e.atlas.stale) return [];
  let checks = e.d2?.verification_checks;
  if (typeof checks === "string") { try { checks = JSON.parse(checks); } catch { return []; } }
  return (Array.isArray(checks) ? checks : []).flatMap((c: { criterion_id?: unknown; result?: unknown } | null) => {
    const m = /exclusion:industry:(.+)$/.exec(String(c?.criterion_id ?? ""));
    return m && c?.result === "pass" ? [m[1]] : [];
  });
}

/**
 * A lead's place, and whether it is proven: the headquarters on a CURRENT ATLAS verification, else the
 * stored place, which may be only a provider's claim.
 */
export function placeOf(e: { atlas?: { verdict: string | null; stale?: boolean } | null; d2?: { location?: string | null; verification_facts?: unknown } | null }): { location: string | null; location_verified: boolean } {
  let f = e.d2?.verification_facts;
  if (typeof f === "string") { try { f = JSON.parse(f); } catch { f = null; } }
  const hq = (f as { headquarters?: { value?: unknown; status?: unknown } } | null | undefined)?.headquarters;
  if (e.atlas?.verdict && !e.atlas.stale && hq?.status === "verified" && typeof hq.value === "string" && hq.value.trim()) return { location: hq.value, location_verified: true };
  return { location: e.d2?.location ?? null, location_verified: false };
}

/** The canonical exclusions with their source (profile ICP or approved memory), de-duplicated. */
function exclusionRefsOf(ctx: SharedBrainContext): ExclusionRef[] {
  const byMemory = new Map<string, string>();
  for (const item of ctx.exclusions.items ?? []) {
    const v = item.value as { value?: unknown; values?: unknown } | null;
    const vals = typeof v?.value === "string" ? [v.value] : Array.isArray(v?.values) ? v!.values.filter((x): x is string => typeof x === "string") : [];
    for (const x of vals) if (!byMemory.has(normalizePhrase(x))) byMemory.set(normalizePhrase(x), item.id);
  }
  // The canonical Brain keeps disqualifiers at the TOP level (`canonical.disqualifiers`,
  // getCompiledCompanyBrainForWorkspace.ts) — never under `target_customer`. Reading only the latter
  // dropped every profile exclusion (hosted Kestrel check, 2026-12-03: "Exclusions (target: none)"
  // while the Fixture Lab Brain excludes Consumer retail and Cryptocurrency). Industries are the
  // workspace-STATED ones (`industries_explicit`); inferred generic defaults are not the team's rule.
  // The `target_customer` shape is still read, for any older context that carries it.
  const top = ((ctx.canonical as { disqualifiers?: Record<string, unknown> }).disqualifiers ?? {}) as Record<string, unknown>;
  const legacy = ((ctx.canonical.target_customer as { disqualifiers?: Record<string, unknown> }).disqualifiers ?? {}) as Record<string, unknown>;
  const strs = (x: unknown) => (Array.isArray(x) ? (x as unknown[]).filter((v): v is string => typeof v === "string" && !!v.trim()) : []);
  const list = (k: string) => [
    ...strs(k === "industries" && Array.isArray(top.industries_explicit) ? top.industries_explicit : top[k]),
    ...strs(legacy[k]),
  ];
  const out: ExclusionRef[] = [];
  const seen = new Set<string>();
  const add = (kind: ExclusionKind, value: string) => {
    const key = `${kind}:${normalizePhrase(value)}`;
    if (seen.has(key)) return;
    seen.add(key);
    const memory_id = byMemory.get(normalizePhrase(value)) ?? null;
    out.push({ kind, value: value.trim(), source: memory_id ? "memory" : "profile", memory_id });
  };
  for (const v of list("industries")) add("industry", v);
  for (const v of list("company_types")) add("company_type", v);
  for (const v of list("domains")) add("domain", v);
  // The loader's fold also files approved places under keywords: a place is matched as a place only.
  const places = ctx.exclusions.geographies ?? [], words = new Set((ctx.exclusions.keywords ?? []).map(normalizePhrase));
  for (const v of list("keywords")) if (words.has(normalizePhrase(v)) || !places.some((p) => normalizePhrase(p) === normalizePhrase(v))) add("keyword", v);
  for (const v of places) add("geography", v);
  // Approved memory the canonical fold did not carry (defensive: the loader unions them already).
  for (const v of ctx.exclusions.industries ?? []) add("industry", v);
  for (const v of ctx.exclusions.companies ?? []) add(/\./.test(v) ? "domain" : "company", v);
  for (const v of ctx.exclusions.keywords ?? []) add("keyword", v);
  return out;
}

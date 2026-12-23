// PREMIUM DASHBOARD — the read model behind the command-center home page.
//
// Pure and deterministic: every function takes rows the app ALREADY reads
// (task_plans, approvals, signals, Lead Library decision states, the Company
// Brain, stored ORION briefs) and returns what the dashboard shows. Nothing here
// fetches, writes, invents a metric, or projects a trend. A number that could
// not be read is `null`, and the UI says "unavailable" rather than showing 0.
//
// No `@/` imports and no React — unit-tested under Deno
// (tests/frontend/premiumDashboardModel.test.ts).

// ── workflows (task_plans) ───────────────────────────────────────────────

/** The states the dashboard distinguishes, in plain words. */
export type WorkflowState =
  | "planned" | "running" | "awaiting_approval" | "stalled"
  | "completed" | "partial" | "refused" | "failed";

export interface PlanLike {
  id: string;
  status: string | null;
  created_at: string | null;
  completed_at?: string | null;
  user_instruction?: string | null;
  plan_summary?: string | null;
}

/**
 * A plan still `planning` / `executing` this long after it was created has not
 * progressed: it is shown as STALLED, never as live work. This is what keeps a
 * card from saying "Orchestrating …" forever about a workflow that went nowhere.
 */
export const STALE_PLAN_HOURS = 6;

const ms = (iso: string | null | undefined): number => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isNaN(t) ? NaN : t;
};

export function planState(plan: PlanLike, now: number): WorkflowState {
  const status = (plan.status ?? "").toLowerCase();
  const created = ms(plan.created_at);
  const stale = Number.isFinite(created) && now - created > STALE_PLAN_HOURS * 3_600_000;
  switch (status) {
    case "planning": return stale ? "stalled" : "planned";
    case "executing": case "running": return stale ? "stalled" : "running";
    case "awaiting_approval": return "awaiting_approval";
    case "complete": case "completed": return "completed";
    case "partial": return "partial";
    // `blocked`: a guard declined before any paid work — a refusal, not a crash.
    case "blocked": return "refused";
    case "failed": return "failed";
    default: return stale ? "stalled" : "planned";
  }
}

export const WORKFLOW_STATE_LABEL: Readonly<Record<WorkflowState, string>> = {
  planned: "Planned",
  running: "Running",
  awaiting_approval: "Awaiting approval",
  stalled: "Stalled",
  completed: "Completed",
  partial: "Partially complete",
  refused: "Refused",
  failed: "Failed",
};

export type StateTone = "neutral" | "info" | "attention" | "success" | "danger";

export const WORKFLOW_STATE_TONE: Readonly<Record<WorkflowState, StateTone>> = {
  planned: "neutral",
  running: "info",
  awaiting_approval: "attention",
  stalled: "attention",
  completed: "success",
  partial: "success",
  refused: "neutral",
  failed: "danger",
};

export interface WorkflowSummary {
  /** Planned + running + awaiting approval — live work. Stalled plans are NOT counted as active. */
  active: number;
  planned: number;
  running: number;
  awaiting: number;
  stalled: number;
  completed: number;
  partial: number;
  refused: number;
  failed: number;
  /** How many plans the summary was computed from (the read is capped). */
  sample: number;
  stalledPlans: PlanLike[];
  failedPlans: PlanLike[];
}

export function summarizePlans(plans: readonly PlanLike[], now: number): WorkflowSummary {
  const s: WorkflowSummary = {
    active: 0, planned: 0, running: 0, awaiting: 0, stalled: 0,
    completed: 0, partial: 0, refused: 0, failed: 0, sample: plans.length,
    stalledPlans: [], failedPlans: [],
  };
  for (const p of plans) {
    const st = planState(p, now);
    if (st === "planned") s.planned++;
    else if (st === "running") s.running++;
    else if (st === "awaiting_approval") s.awaiting++;
    else if (st === "stalled") { s.stalled++; s.stalledPlans.push(p); }
    else if (st === "completed") s.completed++;
    else if (st === "partial") s.partial++;
    else if (st === "refused") s.refused++;
    else if (st === "failed") { s.failed++; s.failedPlans.push(p); }
  }
  s.active = s.planned + s.running + s.awaiting;
  return s;
}

// ── activity (activityFeedModel kinds) ───────────────────────────────────

export type ActivityKindLike =
  | "signal_discovered" | "workflow_completed" | "workflow_round" | "draft_prepared"
  | "approval_requested" | "approved" | "rejected" | "plan_created"
  | "execution_failed" | "setup_completed";

/** The workflow state an activity line reports — one vocabulary with the workflow list. */
export function activityState(kind: ActivityKindLike): WorkflowState | null {
  switch (kind) {
    case "plan_created": return "planned";
    case "workflow_round": return "running";
    case "approval_requested": return "awaiting_approval";
    case "workflow_completed": case "approved": return "completed";
    case "rejected": return "refused";
    case "execution_failed": return "failed";
    // A discovered signal, a prepared draft or a finished setup is a record, not a workflow.
    default: return null;
  }
}

// ── signals ─────────────────────────────────────────────────────────────

/** `verified`, when given, wins (the feed's own `show_by_default`, which is true for verified signals only). */
export interface SignalLike { created_at?: string | null; verified?: boolean | null; verification_status?: string | null }

export function isVerified(status: string | null | undefined): boolean {
  const v = (status ?? "").toLowerCase();
  return v.endsWith("verified") && !v.startsWith("un") && !v.includes("not");
}

export interface SignalSummary {
  total: number;
  last24h: number;
  verified: number;
  /** The read hit its cap, so `total` is a lower bound ("100+"). */
  capped: boolean;
}

export function summarizeSignals(signals: readonly SignalLike[], now: number, cap: number): SignalSummary {
  const dayAgo = now - 86_400_000;
  let last24h = 0, verified = 0;
  for (const s of signals) {
    if ((ms(s.created_at) || 0) >= dayAgo) last24h++;
    if (s.verified ?? isVerified(s.verification_status)) verified++;
  }
  return { total: signals.length, last24h, verified, capped: signals.length >= cap };
}

/** Signals per day for the last `days` days, oldest first. Real counts only — no smoothing, no projection. */
export function signalsByDay(signals: readonly SignalLike[], now: number, days = 14): { day: string; count: number }[] {
  const startOfToday = new Date(now); startOfToday.setHours(0, 0, 0, 0);
  const buckets = Array.from({ length: days }, (_, i) => {
    const d = new Date(startOfToday.getTime() - (days - 1 - i) * 86_400_000);
    return { day: d.toISOString().slice(0, 10), start: d.getTime(), count: 0 };
  });
  const first = buckets[0].start;
  for (const s of signals) {
    const t = ms(s.created_at);
    if (!Number.isFinite(t) || t < first) continue;
    const idx = Math.min(days - 1, Math.floor((t - first) / 86_400_000));
    buckets[idx].count++;
  }
  return buckets.map(({ day, count }) => ({ day, count }));
}

/**
 * One day of the Growth Intelligence signal chart.
 *   coverage "full"    — every signal recorded that day is in the read; `count` is exact (0 means none).
 *   coverage "partial" — the read hit its cap inside this day; `count` is a lower bound.
 *   coverage "none"    — the read stopped before this day; nothing is known, so nothing is drawn.
 */
export interface SignalDay {
  /** Local midnight of the day (ms). */
  start: number;
  count: number;
  verified: number;
  coverage: "full" | "partial" | "none";
}

/**
 * Signals per local day for the last `days` days, oldest first, split into
 * verified and not. Real counts only. When the read was capped (`capped`), the
 * days before the oldest signal read are reported as unknown — missing data is
 * never drawn as zero activity.
 */
export function signalDays(signals: readonly SignalLike[], now: number, days = 14, capped = false): SignalDay[] {
  const startOfToday = new Date(now); startOfToday.setHours(0, 0, 0, 0);
  const out: SignalDay[] = Array.from({ length: days }, (_, i) => {
    const d = new Date(startOfToday); d.setDate(d.getDate() - (days - 1 - i));
    return { start: d.getTime(), count: 0, verified: 0, coverage: "full" as const };
  });
  let oldest = Infinity;
  for (const s of signals) {
    const t = ms(s.created_at);
    if (!Number.isFinite(t)) continue;
    if (t < oldest) oldest = t;
    if (t < out[0].start) continue;
    let idx = days - 1;
    while (idx > 0 && t < out[idx].start) idx--;
    out[idx].count++;
    if (s.verified ?? isVerified(s.verification_status)) out[idx].verified++;
  }
  if (capped && Number.isFinite(oldest)) {
    for (let i = 0; i < days; i++) {
      const end = i + 1 < days ? out[i + 1].start : Infinity;
      if (end <= oldest) out[i] = { ...out[i], coverage: "none" };
      else if (out[i].start <= oldest) out[i] = { ...out[i], coverage: "partial" };
    }
  }
  return out;
}

// ── leads (Lead Library decision states → funnel) ────────────────────────

/** The funnel counts, read from `countByKey` so it says exactly what the Lead Library says. */
export interface LeadFunnel {
  discovered: number;
  qualified: number;
  buyerReady: number;
  draftReady: number;
  contacted: number;
}

// ── ORION brief freshness ───────────────────────────────────────────────

export const BRIEF_CURRENT_HOURS = 20;

export type BriefFreshnessState = "none" | "current" | "outdated";

export function briefState(generatedAt: string | null | undefined, now: number): BriefFreshnessState {
  if (!generatedAt) return "none";
  const t = ms(generatedAt);
  if (!Number.isFinite(t)) return "outdated";
  return now - t < BRIEF_CURRENT_HOURS * 3_600_000 ? "current" : "outdated";
}

// ── Company Brain (normalized V2 shape, only the fields used here) ───────

export interface BrainLike {
  company?: { name?: string | null } | null;
  target_customer?: { industries?: readonly string[] | null; geography?: readonly string[] | null } | null;
  buyer_personas?: readonly string[] | null;
  competitors?: readonly string[] | null;
  triggers?: readonly string[] | null;
  content_angles?: readonly string[] | null;
  missing_fields?: readonly string[] | null;
  setup_required?: boolean | null;
}

const first = (xs: readonly string[] | null | undefined): string | null => {
  const v = (xs ?? []).map((x) => (typeof x === "string" ? x.trim() : "")).find(Boolean);
  return v || null;
};
const short = (s: string, n = 48) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

// ── phrasing: Brain values are labels ("Manufacturing", "United States", "Hiring growth"); a chip must read
// as a sentence. These only re-phrase what the Brain says — they never add a fact.
const isAcronymish = (w: string) => (w.match(/[A-Z]/g) ?? []).length >= 2;
const lowerFirst = (s: string) => {
  const [w0, ...rest] = s.trim().split(/\s+/);
  if (!w0 || isAcronymish(w0)) return s.trim();
  return [w0.charAt(0).toLowerCase() + w0.slice(1), ...rest].join(" ");
};
const isPluralWord = (w: string) => !isAcronymish(w) && /[a-z]s$/i.test(w) && !/(ss|ics|us|is)$/i.test(w);
/** "Manufacturing" → "manufacturing companies"; "Commercial HVAC contractors" → "commercial HVAC contractors". */
export function industryNoun(industry: string): string {
  const words = industry.trim().split(/\s+/);
  const last = words[words.length - 1] ?? "";
  const phrase = lowerFirst(industry);
  return isPluralWord(last) ? phrase : `${phrase} companies`;
}
/** "United States" → "the US"; other places as written. */
export function place(geo: string): string {
  const g = geo.trim();
  if (/^(the\s+)?(united states( of america)?|usa|u\.s\.a?\.?|us)$/i.test(g)) return "the US";
  if (/^(the\s+)?(united kingdom|uk|u\.k\.)$/i.test(g)) return "the UK";
  if (/^(the\s+)?(uae|united arab emirates)$/i.test(g)) return "the UAE";
  return g;
}
const NOUN_AFTER_ING = /^(growth|activity|spree|surge|momentum|trends?|signals?|news|velocity)$/i;
/** "Hiring field technicians" → "Find companies hiring field technicians"; "Hiring growth" / "New funding round" → "Review hiring growth signals". */
export function triggerAsk(trigger: string): string {
  const t = lowerFirst(trigger).replace(/[.?!]+$/, "");
  const [w0, w1] = t.split(/\s+/);
  const verbPhrase = /^[a-z]+ing$/.test(w0 ?? "") && !!w1 && !NOUN_AFTER_ING.test(w1);
  if (verbPhrase) return `Find companies ${t}`;
  return /signals?$/i.test(t) ? `Review ${t}` : `Review ${t} signals`;
}
/** "CEO" → "a CEO"; "Operations Director" → "an Operations Director"; "Founders" → "founders". */
export function withArticle(persona: string): string {
  const p = persona.trim();
  const last = p.split(/\s+/).pop() ?? "";
  if (isPluralWord(last)) return lowerFirst(p);
  const vowelSound = /^[aeio]/i.test(p) || /^(u(?!ni|se|sa|ro))/i.test(p) || /^[FHLMNRSX][A-Z]/.test(p);
  return `${vowelSound ? "an" : "a"} ${p}`;
}

/**
 * Composer suggestions written FROM the Company Brain. Each is a request the
 * workforce already handles through chat; asking ATLAS to find companies
 * produces a PLAN that waits for approval — nothing runs from a suggestion.
 * Falls back to an empty list (the composer's own defaults) when the Brain has
 * nothing specific to say.
 */
/** The longest suggestion chip, in characters. */
const CHIP_MAX = 42;

export function brainSuggestions(brain: BrainLike | null, ctx: { approvals: number; brainReady: boolean }): string[] {
  const out: string[] = [];
  // Short chips (about 40 characters), each still a complete request: a chip pre-fills the composer with
  // exactly its own text, so nothing is cut off with an ellipsis.
  if (ctx.approvals > 0) out.push("What needs my approval?");
  if (!brain || !ctx.brainReady) {
    out.push("Finish my Company Brain");
    return out.slice(0, 3);
  }
  const industry = first(brain.target_customer?.industries);
  const geo = first(brain.target_customer?.geography);
  const persona = first(brain.buyer_personas);
  const competitor = first(brain.competitors);
  const trigger = first(brain.triggers);
  const angle = first(brain.content_angles);
  const fits = (t: string) => t.length <= CHIP_MAX;
  if (industry) {
    const what = industryNoun(industry);
    const withGeo = `Find ${what}${geo ? ` in ${place(geo)}` : ""}`;
    const bare = `Find ${what}`;
    if (fits(withGeo)) out.push(withGeo);
    else if (fits(bare)) out.push(bare);
  }
  if (trigger) {
    const ask = triggerAsk(trigger);
    if (fits(ask)) out.push(ask);
  } else if (competitor && fits(`What changed at ${competitor}?`)) out.push(`What changed at ${competitor}?`);
  if (angle && fits(`Draft a post about ${lowerFirst(angle)}`)) out.push(`Draft a post about ${lowerFirst(angle)}`);
  else if (persona && fits(`Draft outreach to ${withArticle(persona)}`)) out.push(`Draft outreach to ${withArticle(persona)}`);
  return out.slice(0, 3);
}

// ── recommended actions ─────────────────────────────────────────────────

/**
 * `plan`  — opens a PLANNING conversation (the composer is pre-filled; the
 *           person sends it). Discovery plans wait for approval before any
 *           provider call.
 * `review`— opens an existing page where a person decides.
 * `setup` — opens setup (Company Brain).
 */
export type RecommendationKind = "plan" | "review" | "setup";

export interface Recommendation {
  id: string;
  kind: RecommendationKind;
  agent: "orion" | "atlas" | "lisa" | "lyra";
  title: string;
  why: string;
  /** In-app route to open, for review/setup. */
  route?: string;
  /** Composer text to pre-fill, for plan. */
  prompt?: string;
  /** An in-page action instead of a route (the ORION card's own "New brief"). */
  action?: "generate_brief";
}

export interface RecommendationInput {
  brain: BrainLike | null;
  brainReady: boolean;
  /** null = could not be read: no recommendation is made from it. */
  funnel: LeadFunnel | null;
  signals: SignalSummary | null;
  workflows: WorkflowSummary | null;
  brief: BriefFreshnessState;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** At most `limit` recommendations, most consequential first. Every one rests on a count read above. */
export function recommendedActions(input: RecommendationInput, limit = 4): Recommendation[] {
  const out: Recommendation[] = [];
  const { brain, funnel, signals, workflows } = input;

  if (!input.brainReady) {
    out.push({ id: "brain-setup", kind: "setup", agent: "orion", title: "Finish your Company Brain",
      why: "Atlas qualifies, Lisa scores and Lyra writes against it. Until it is complete their work is generic.", route: "/onboarding/company-brain" });
  } else if ((brain?.missing_fields?.length ?? 0) > 0) {
    const n = brain!.missing_fields!.length;
    out.push({ id: "brain-gaps", kind: "setup", agent: "orion", title: `Fill ${plural(n, "Company Brain gap", "Company Brain gaps")}`,
      why: `Missing: ${brain!.missing_fields!.slice(0, 3).join(", ")}${n > 3 ? "…" : ""}.`, route: "/company-brain" });
  }

  if (workflows && workflows.failed > 0) {
    const p = workflows.failedPlans[0];
    out.push({ id: "wf-failed", kind: "review", agent: "orion", title: `Review ${plural(workflows.failed, "failed workflow", "failed workflows")}`,
      why: p?.user_instruction ? `Latest: “${short(p.user_instruction, 70)}”` : "See what stopped and why.",
      route: p ? `/plans/${p.id}` : "/workflows" });
  }
  if (workflows && workflows.stalled > 0) {
    out.push({ id: "wf-stalled", kind: "review", agent: "orion", title: `Check ${plural(workflows.stalled, "stalled workflow", "stalled workflows")}`,
      why: `Started more than ${STALE_PLAN_HOURS} hours ago and has not progressed since.`, route: "/workflows" });
  }

  if (funnel && funnel.draftReady > 0) {
    out.push({ id: "leads-drafts", kind: "review", agent: "lyra", title: `Review ${plural(funnel.draftReady, "outreach draft", "outreach drafts")}`,
      why: "Drafts for qualified accounts. Nothing is sent without your approval.", route: "/leads" });
  }
  if (funnel && funnel.qualified > funnel.buyerReady && funnel.qualified > 0) {
    const n = funnel.qualified - funnel.buyerReady;
    out.push({ id: "leads-buyers", kind: "review", agent: "atlas", title: `Find buyers for ${plural(n, "qualified account", "qualified accounts")}`,
      why: "Qualified, but no verified decision-maker yet.", route: "/leads" });
  }
  if (signals && signals.last24h > 0) {
    out.push({ id: "signals-triage", kind: "review", agent: "lisa", title: `Triage ${plural(signals.last24h, "new buying signal", "new buying signals")}`,
      why: `Recorded in the last 24 hours · ${signals.verified} verified overall.`, route: "/signals" });
  }

  if (input.brainReady && funnel && funnel.discovered === 0) {
    const industry = first(brain?.target_customer?.industries);
    out.push({ id: "atlas-plan", kind: "plan", agent: "atlas", title: "Plan your first account discovery",
      why: "Atlas drafts a discovery plan from your ICP. Nothing runs until you approve it.",
      prompt: industry ? `Find companies matching our ICP: ${industry}` : "Find companies matching our ICP" });
  }
  if (input.brainReady && input.brief !== "current") {
    out.push({ id: "orion-brief", kind: "review", agent: "orion", title: input.brief === "none" ? "Get your first executive brief" : "Refresh the executive brief",
      why: input.brief === "none" ? "Orion summarises signals, leads, drafts and approvals with the records behind each." : "The latest brief is out of date.",
      action: "generate_brief" });
  }
  return out.slice(0, limit);
}

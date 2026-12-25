// Strategy discovery in the browser: lead-pipeline's `strategy_plan` → owner approval →
// `strategy_run`, and the words for what came back (Apify only, LeadOcean only, or both
// concurrently).
//
// Off unless VITE_STRATEGY_DISCOVERY === 'true' (and the server's own switches:
// LEAD_PIPELINE_ENABLED + the workspace allowlist + each provider's flag; the function
// answers 404/403 otherwise, and that answer is shown as-is).
//
// NOTHING HERE COUNTS, ESTIMATES OR DECIDES. Every figure and verdict comes from the
// response: the plan's worst case, the run's spend, its provider summary
// (providerRunSummary.ts) and each company's own qualification status. A response this
// module cannot read yields an error, never a zero-filled or guessed view.
//
// Pure (the network call is injected). No React.

import { readProviderRunSummary, type ProviderRunSummary } from './providerRunSummary';

export type StrategyChoice = 'auto' | 'apify_only' | 'leadocean_only' | 'leadocean_plus_apify' | 'apify_leadocean_concurrent';
export const STRATEGY_CHOICES: { id: StrategyChoice; label: string; blurb: string }[] = [
  { id: 'auto', label: 'Auto', blurb: 'Agentory picks the strategy that can prove your requirements.' },
  { id: 'apify_only', label: 'Apify', blurb: 'Discover by dated signals (job postings), then verify each company.' },
  { id: 'leadocean_only', label: 'LeadOcean', blurb: 'Company and people candidates. Hiring is not proven by LeadOcean alone.' },
  { id: 'leadocean_plus_apify', label: 'LeadOcean → Apify', blurb: 'LeadOcean finds companies and people; Apify\'s company record verifies identity, HQ and size.' },
  { id: 'apify_leadocean_concurrent', label: 'Both', blurb: 'Both providers on the same mission; results merged without double counting.' },
];

export function strategyDiscoveryUiEnabled(env: Record<string, unknown> = (import.meta as { env?: Record<string, unknown> }).env ?? {}): boolean {
  return env.VITE_STRATEGY_DISCOVERY === 'true';
}

export type Invoke = <T>(name: string, body: unknown) => Promise<{ data: T | null; error: (Error & { context?: Response }) | null }>;
export type Result<T> = { ok: true; value: T; error?: undefined } | { ok: false; value?: undefined; error: string; stage?: string | null; code?: string | null };

/** The server validates walk ids as /^[a-z0-9:_-]{1,120}$/i; one walk per card and strategy. */
export function walkIdFor(messageId: string, choice: StrategyChoice): string {
  const base = messageId.toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 80) || 'card';
  return `ui-${base}-${choice}`.slice(0, 120);
}

async function errorMessage(e: (Error & { context?: Response }) | null, fallback: string): Promise<string> {
  try {
    const j = await e?.context?.clone().json();
    if (j && typeof j.error === 'string') return j.error;
    if (j && typeof j.plan?.blockedReason === 'string') return j.plan.blockedReason;
  } catch { /* fall through */ }
  return fallback;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);
const amount = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);

// ── Plan ────────────────────────────────────────────────────────────────────

export interface StrategyPlanView {
  status: 'ready' | 'blocked';
  blockedReason: string | null;
  strategy: string | null;
  selectedBy: string | null;
  rationale: string[];
  steps: { capability: string; provider: string; role: string; maxItems: number | null; why: string | null; estimate: { apifyUsd: number; leadoceanRecords: number } }[];
  worstCase: { apifyUsd: number; leadoceanRecords: number };
  planHash: string;
  approvalToken: string | null;
  /** How each requirement will be checked (backend capabilityResolution.ts), in plain words. */
  requirements: RequirementView[];
  /** One question per REQUIRED requirement no tool can check (a blocked plan asks these). */
  questions: string[];
  /** What the user should know BEFORE approving: records bought for a company nothing has verified yet. */
  warnings: string[];
  /** What the interpreter assumed, what it could not check, and what it merged — from the contract. */
  interpretation: { assumptions: string[]; disclosures: string[]; merged: { span: string; reason: string }[] };
  /** FLEXIBLE DISCOVERY: what this plan relaxed and the related industries it ranks by. Null = strict. */
  flexible: FlexiblePlanView | null;
  /** G2: where each requirement came from (null on a backend from before it). */
  provenance: ProvenanceView | null;
  /** G3: limits in force and who gets what (null on a backend from before it). */
  budget: PlanBudgetView | null;
  /** The mode the BACKEND planned in. Null = a backend from before Flexible Discovery (it ignores
   *  discovery_mode and plans strictly), so a Flexible request must not be approved against it. */
  discoveryMode: DiscoveryMode | null;
}

export type DiscoveryMode = 'strict' | 'flexible';
export interface FlexiblePlanView {
  relaxed: { label: string; why: string }[];
  industries: { requested: string[]; related: string[]; note: string | null };
}
export type MatchTier = 'strong' | 'close' | 'exploratory' | 'insufficient';
export type AttributeStatus = 'verified' | 'inferred' | 'unknown';
export interface FlexibleMatchView {
  leadKey: string; name: string; domain: string | null; tier: MatchTier; why: string[];
  attributes: { name: string; status: AttributeStatus; value: string }[];
  sources: string[];
}
export const TIER_LABEL: Record<MatchTier, string> = { strong: 'Strong Match', close: 'Close Match', exploratory: 'Exploratory', insufficient: 'Insufficient Evidence' };
export const ATTRIBUTE_LABEL: Record<string, string> = {
  headquarters: 'HQ', hiring: 'Hiring', industry: 'Industry', business_model: 'Business model', consumer_only: 'Consumer-only', size: 'Size',
};
const TIERS: readonly MatchTier[] = ['strong', 'close', 'exploratory', 'insufficient'];
const STATUSES: readonly AttributeStatus[] = ['verified', 'inferred', 'unknown'];

function readFlexiblePlan(v: unknown): FlexiblePlanView | null {
  if (!isObj(v)) return null;
  const ind = isObj(v.industries) ? v.industries : {};
  const strs = (x: unknown) => (Array.isArray(x) ? x.filter((y): y is string => typeof y === 'string') : []);
  return {
    relaxed: (Array.isArray(v.relaxed) ? v.relaxed : []).filter(isObj).map((r) => ({ label: String(r.label ?? ''), why: String(r.why ?? '') })).filter((r) => r.label),
    industries: { requested: strs(ind.requested), related: strs(ind.related), note: str(ind.note) },
  };
}

/** Flexible Discovery's tiered companies; unknown tiers or statuses are dropped, never guessed. */
export function readFlexibleMatches(v: unknown): FlexibleMatchView[] {
  if (!isObj(v) || !Array.isArray(v.matches)) return [];
  return v.matches.filter(isObj).flatMap((m) => {
    const tier = TIERS.find((t) => t === m.tier);
    if (!tier) return [];
    const attrs = isObj(m.attributes) ? m.attributes : {};
    return [{
      leadKey: String(m.leadKey ?? ''), name: str(m.name) ?? str(m.domain) ?? 'Unnamed company', domain: str(m.domain), tier,
      why: (Array.isArray(m.why) ? m.why : []).filter((x): x is string => typeof x === 'string').slice(0, 4),
      attributes: Object.keys(ATTRIBUTE_LABEL).flatMap((k) => {
        const a = attrs[k];
        const status = isObj(a) ? STATUSES.find((x) => x === a.status) : undefined;
        return isObj(a) && status ? [{ name: k, status, value: String(a.value ?? '') }] : [];
      }),
      sources: (Array.isArray(m.sources) ? m.sources : []).map((u) => (typeof u === 'string' ? safeHref(u) : null)).filter((u): u is string => !!u).slice(0, 6),
    }];
  });
}

export interface RequirementView {
  label: string; necessity: 'required' | 'preferred';
  route: 'checked' | 'ranked_only' | 'not_checkable' | 'screened';
  checkedBy: string[]; explanation: string;
}

/**
 * An either/or group ("SaaS or fintech", "HQ in Texas or California") is one requirement to the
 * user: the plan routes each alternative, and every alternative carries the group's label
 * ("Industry: SaaS or fintech"). Shown once — not once per alternative.
 */
export function oncePerGroup(rows: RequirementView[]): RequirementView[] {
  const seen = new Set<string>();
  return rows.filter((r) => { const k = `${r.necessity}|${r.route}|${r.label}`; if (seen.has(k)) return false; seen.add(k); return true; });
}

/** Human names for the capabilities a requirement can be checked by. */
export const CAPABILITY_LABEL: Record<string, string> = {
  'apify.linkedin_job_search': 'dated job postings',
  'apify.linkedin_company_record': "the company's LinkedIn record",
  'apify.website_business_model': "the company's own website",
  'apify.company_employees': 'company employee records',
  'leadocean.people_search': 'LeadOcean (claims only)',
  'leadocean.people_by_domain': 'LeadOcean people at the company',
};
export const capabilityLabel = (id: string) => CAPABILITY_LABEL[id] ?? id.split('.').slice(1).join(' ').replace(/_/g, ' ');

export function routeLine(r: RequirementView): string {
  if (r.route === 'ranked_only') return 'Preference — ranks results, never rejects';
  if (r.route === 'checked') return `Checked by ${r.checkedBy.map(capabilityLabel).join(' + ')}`;
  if (r.route === 'screened') return 'Workspace exclusion — companies whose industry names it are rejected';
  return 'Cannot be checked by any approved tool';
}

/** The plan as the server returned it, or null when the shape is not one we can show. */
export function readStrategyPlan(body: unknown): StrategyPlanView | null {
  if (!isObj(body) || !isObj(body.plan)) return null;
  const p = body.plan;
  if (p.status !== 'ready' && p.status !== 'blocked') return null;
  const est = isObj(p.estimate) ? p.estimate : null;
  const usd = amount(est?.apifyUsd), lo = amount(est?.leadoceanRecords);
  if (usd === null || lo === null || typeof p.planHash !== 'string') return null;
  const steps = Array.isArray(p.steps) ? p.steps.filter(isObj).map((s) => {
    const e = isObj(s.estimate) ? s.estimate : {};
    return {
      capability: String(s.capability ?? ''), provider: String(s.provider ?? ''), role: String(s.role ?? ''),
      maxItems: typeof s.maxItems === 'number' ? s.maxItems : null, why: str(s.why),
      estimate: { apifyUsd: amount(e.apifyUsd) ?? 0, leadoceanRecords: amount(e.leadoceanRecords) ?? 0 },
    };
  }) : [];
  return {
    status: p.status, blockedReason: str(p.blockedReason), strategy: str(p.strategy), selectedBy: str(p.selectedBy),
    rationale: Array.isArray(p.rationale) ? p.rationale.map(String) : [],
    steps, worstCase: { apifyUsd: usd, leadoceanRecords: lo }, planHash: p.planHash,
    approvalToken: str(body.approval_token),
    requirements: Array.isArray(p.requirementRoutes) ? oncePerGroup(p.requirementRoutes.filter(isObj).map((r) => ({
      label: String(r.label ?? ''), necessity: r.necessity === 'preferred' ? 'preferred' as const : 'required' as const,
      route: r.route === 'checked' || r.route === 'ranked_only' || r.route === 'screened' ? r.route : 'not_checkable' as const,
      checkedBy: Array.isArray(r.checkedBy) ? r.checkedBy.map(String) : [], explanation: String(r.explanation ?? ''),
    }))) : [],
    // Once each: an any-of group's alternatives used to repeat the same question (pre-fix backends).
    questions: Array.isArray(p.questions) ? [...new Set(p.questions.map(String))] : [],
    warnings: Array.isArray(p.limitations) ? p.limitations.filter(isObj).filter((l) => l.code === 'unverified_claim').map((l) => str(l.detail)).filter((d): d is string => !!d).map((d) => d.replace(/needs_verification/g, 'needs verification')) : [],
    interpretation: interpretationOf(body),
    flexible: readFlexiblePlan(body.flexible),
    discoveryMode: body.discoveryMode === 'flexible' || body.discoveryMode === 'strict' ? body.discoveryMode : null,
    budget: readBudget(body.budget),
    provenance: readProvenance(body.provenance),
  };
}

function interpretationOf(body: Record<string, unknown>): StrategyPlanView['interpretation'] {
  const mc = isObj(body.interpretation) && isObj(body.interpretation.missionContract) ? body.interpretation.missionContract : null;
  const list = (v: unknown) => (Array.isArray(v) ? v : []);
  return {
    assumptions: list(mc?.assumptions).filter(isObj).map((a) => String(a.text ?? '')).filter(Boolean),
    disclosures: list(mc?.disclosures).map(String),
    merged: [
      ...list(mc?.mergedDuplicates).filter(isObj).map((m) => ({ span: String(m.span ?? ''), reason: String(m.reason ?? '') })),
      // Pipeline operations the user asked for ("no duplicates"): performed on every run.
      ...list(isObj(mc?.contract) ? mc.contract.operations : null).filter(isObj).map((o) => ({ span: String(o.span ?? ''), reason: `handled on every run — ${String(o.appliedBy ?? '')}` })),
    ],
  };
}

export interface PlanRequest {
  workspaceId: string; messageId: string; query: string; choice: StrategyChoice; requestedCount?: number | null;
  /** The user's explicit decision to buy candidates a REQUIRED requirement cannot be checked for (they stay "needs verification"). */
  reviewOnly?: boolean;
  /** The user's explicit permission to count LIKELY business-model matches (labelled, never verified; hash-bound on the server). */
  acceptLikely?: boolean;
  /** Flexible Discovery: industry and consumer-only rank instead of gate (hash-bound on the server). */
  mode?: DiscoveryMode;
  /**
   * G3 spending limits. Sent IDENTICALLY on plan and run: they are bound into the plan hash, so a
   * run with different limits is refused (409 plan_changed) rather than run against them.
   */
  budget?: BudgetInput;
  /**
   * SIGNAL HAND-OFF (D1): the canonical `signal_events` id this plan qualifies one company for. The
   * server rebuilds the hand-off from its own row (never from the client) and refuses unverified,
   * excluded, mismatched, foreign-workspace or fixture-only signals before anything is planned.
   */
  signalId?: string | null;
}

export type ProvenanceGroup = 'request' | 'brain_default' | 'brain_memory' | 'gpt_inferred' | 'system';
export interface ProvenanceEntryView {
  id: string; label: string; value: string; group: ProvenanceGroup;
  necessity: 'mandatory' | 'preferred' | 'inferred'; relaxed: boolean; memoryIds: string[]; alsoFrom: string[];
}
export interface ProvenanceView {
  entries: ProvenanceEntryView[];
  notApplied: { group: 'brain_default' | 'brain_memory'; values: string[]; reason: string }[];
  refusedMemory: { value: string; reason: string }[];
  searchFor: { required: string[]; preferred: string[] };
}
export const PROVENANCE_QUESTION: Record<ProvenanceGroup, string> = {
  request: 'You asked for', brain_default: 'From your Company Brain', brain_memory: 'From approved memories',
  gpt_inferred: 'GPT inferred', system: 'System rules',
};
const GROUPS: readonly ProvenanceGroup[] = ['request', 'brain_default', 'brain_memory', 'gpt_inferred', 'system'];

/** G2 provenance; unknown groups or necessities are dropped, never guessed. */
export function readProvenance(v: unknown): ProvenanceView | null {
  if (!isObj(v) || !Array.isArray(v.entries)) return null;
  const strs = (x: unknown) => (Array.isArray(x) ? x.filter((y): y is string => typeof y === 'string') : []);
  const entries = v.entries.filter(isObj).flatMap((e) => {
    const group = GROUPS.find((g) => g === e.group);
    const necessity = (['mandatory', 'preferred', 'inferred'] as const).find((n) => n === e.necessity);
    if (!group || !necessity || typeof e.label !== 'string') return [];
    return [{ id: String(e.id ?? ''), label: e.label, value: String(e.value ?? ''), group, necessity, relaxed: e.relaxed === true, memoryIds: strs(e.memoryIds), alsoFrom: strs(e.alsoFrom) }];
  });
  const sf = isObj(v.searchFor) ? v.searchFor : {};
  return {
    entries,
    notApplied: (Array.isArray(v.notApplied) ? v.notApplied : []).filter(isObj).map((n) => ({
      group: n.group === 'brain_memory' ? 'brain_memory' as const : 'brain_default' as const, values: strs(n.values), reason: String(n.reason ?? '') })),
    refusedMemory: (Array.isArray(v.refusedMemory) ? v.refusedMemory : []).filter(isObj).map((r) => ({ value: String(r.value ?? ''), reason: String(r.reason ?? '') })),
    searchFor: { required: strs(sf.required), preferred: strs(sf.preferred) },
  };
}

/** The user's limits; absent fields use the server's defaults ($0.25 Apify, 50 LeadOcean records). */
export interface BudgetInput { totalUsd?: number | null; apifyUsd?: number | null; leadoceanRecords?: number | null }

export interface ProviderAllocationView {
  provider: 'apify' | 'leadocean'; used: boolean; steps: number;
  worstCase: { apifyUsd: number; leadoceanRecords: number };
  ceiling: { apifyUsd: number | null; leadoceanRecords: number | null };
}
export interface PlanBudgetView {
  totalUsd: number | null;
  effective: { apifyUsd: number; leadoceanRecords: number };
  providers: ProviderAllocationView[];
  explanation: string;
}

export function readBudget(v: unknown): PlanBudgetView | null {
  if (!isObj(v) || !isObj(v.effective) || !isObj(v.allocation)) return null;
  const e = v.effective, a = v.allocation;
  const ap = amount(e.maxApifyUsd), lo = amount(e.maxLeadoceanRecords);
  if (ap === null || lo === null) return null;
  const providers = (Array.isArray(a.providers) ? a.providers : []).filter(isObj).flatMap((p) => {
    if (p.provider !== 'apify' && p.provider !== 'leadocean') return [];
    const w = isObj(p.worstCase) ? p.worstCase : {}, c = isObj(p.ceiling) ? p.ceiling : {};
    return [{ provider: p.provider, used: p.used === true, steps: typeof p.steps === 'number' ? p.steps : 0,
      worstCase: { apifyUsd: amount(w.apifyUsd) ?? 0, leadoceanRecords: amount(w.leadoceanRecords) ?? 0 },
      ceiling: { apifyUsd: amount(c.apifyUsd), leadoceanRecords: amount(c.leadoceanRecords) } } as ProviderAllocationView];
  });
  return { totalUsd: amount(v.totalUsd), effective: { apifyUsd: ap, leadoceanRecords: lo }, providers, explanation: str(a.explanation) ?? '' };
}

function baseBody(r: PlanRequest) {
  return {
    workspace_id: r.workspaceId, walk_id: walkIdFor(r.messageId, r.choice) + (r.mode === 'flexible' ? '-flex' : ''), query: r.query,
    ...(r.requestedCount ? { requested_count: r.requestedCount } : {}),
    ...(r.choice === 'auto' ? {} : { strategy: r.choice }),
    // LeadOcean alone cannot prove a hiring signal: its companies are shown as pending review.
    allow_review_only: r.reviewOnly === true || r.choice === 'leadocean_only',
    ...(r.acceptLikely === true ? { accept_likely: true } : {}),
    ...(r.mode === 'flexible' ? { discovery_mode: 'flexible' } : {}),
    ...budgetBody(r.budget),
    ...(r.signalId ? { signal_id: r.signalId } : {}),
  };
}

/** The limits as the server reads them; a field left empty is not sent (the server default applies). */
export function budgetBody(b: BudgetInput | undefined): Record<string, number> {
  const ok = (x: number | null | undefined): x is number => typeof x === 'number' && Number.isFinite(x) && x >= 0;
  return {
    ...(ok(b?.apifyUsd) ? { max_apify_usd: b!.apifyUsd } : {}),
    ...(ok(b?.leadoceanRecords) ? { max_leadocean_records: Math.floor(b!.leadoceanRecords) } : {}),
    ...(ok(b?.totalUsd) ? { max_total_usd: b!.totalUsd } : {}),
  };
}

export async function planStrategy(invoke: Invoke, r: PlanRequest): Promise<Result<StrategyPlanView>> {
  const res = await invoke<Record<string, unknown>>('lead-pipeline', { action: 'strategy_plan', ...baseBody(r) });
  // A blocked plan answers 409 with the plan in the body: still a plan to show.
  const ctx = res.error?.context;
  let body: unknown = res.data;
  if (!body && ctx) { try { body = await ctx.clone().json(); } catch { body = null; } }
  const plan = readStrategyPlan(body);
  return plan ? { ok: true, value: plan } : { ok: false, error: await errorMessage(res.error, 'The discovery service is unavailable.'), ...stageOf(body) };
}

/** The server's stage/code, only when it sent them (an older backend's error reads as before). */
const stageOf = (body: unknown): { stage?: string; code?: string } => {
  const stage = isObj(body) ? str(body.stage) : null, code = isObj(body) ? str(body.code) : null;
  return { ...(stage ? { stage } : {}), ...(code ? { code } : {}) };
};

/**
 * What happened to an approved run, in the words the panel shows. The server's own stage/code
 * decide it (service.ts); the HTTP status is never reinterpreted, and an unknown answer is
 * shown as unknown, never as success.
 *   approval_rejected  the run never started (stale, expired, other plan/workspace, plan changed,
 *                      meaning changed, provider isolation): nothing was spent; re-approve
 *   still_running      execution started and is still going at the provider; nothing is bought twice
 *   execution_refused  execution started and stopped before spending
 *   execution_failed   execution started, spent, and failed
 *   completed          execution finished (the outcome says how well)
 */
export type RunState = 'approval_rejected' | 'still_running' | 'execution_refused' | 'execution_failed' | 'completed' | 'unknown';
export function runStateOf(r: Result<StrategyRunView>): { state: RunState; needsReapproval: boolean; label: string } {
  const stage = r.ok ? r.value.stage : (r as { stage?: string | null }).stage ?? null;
  const code = r.ok ? r.value.code : (r as { code?: string | null }).code ?? null;
  if (stage === 'approval' || stage === 'plan') return { state: 'approval_rejected', needsReapproval: code !== 'not_authorized', label: APPROVAL_LABEL[code ?? ''] ?? 'Approval not accepted — nothing ran' };
  if (code === 'running') return { state: 'still_running', needsReapproval: false, label: 'Still running at the provider — run again to pick it up; nothing is bought twice' };
  if (code === 'execution_refused') return { state: 'execution_refused', needsReapproval: false, label: 'Approval accepted; execution stopped before spending anything' };
  if (code === 'execution_failed') return { state: 'execution_failed', needsReapproval: false, label: 'Approval accepted; execution started, spent, then failed' };
  if (r.ok && code === 'completed') return { state: 'completed', needsReapproval: false, label: 'Completed' };
  if (r.ok && !code) return { state: 'completed', needsReapproval: false, label: 'Completed' }; // a backend from before stage codes
  return { state: 'unknown', needsReapproval: false, label: 'The service gave no clear answer; nothing is assumed to have run' };
}
const APPROVAL_LABEL: Record<string, string> = {
  approval_expired: 'Approval expired — nothing ran. Re-plan and approve again.',
  approval_other_walk: 'This approval belongs to another run — nothing ran. Re-plan and approve again.',
  approval_other_plan: 'This approval names a different plan — nothing ran. Re-plan and approve again.',
  approval_other_workspace: 'This approval is for another workspace — nothing ran.',
  approval_invalid: 'This approval could not be verified — nothing ran. Re-plan and approve again.',
  approval_missing: 'No approval was sent — nothing ran.',
  plan_changed: 'The plan changed since you approved it (limits, provider or reading) — nothing ran. Review the new plan.',
  plan_blocked: 'The plan can no longer run as approved — nothing ran. Review the new plan.',
  meaning_changed: 'The request’s meaning did not survive intact — nothing ran. Re-plan.',
  provider_isolation: 'The plan would use a provider you ruled out — nothing ran.',
  brain_changed: 'Your Company Brain changed since you approved (rules or approved memories) — nothing ran. Review the new plan.',
  not_authorized: 'Only a workspace owner or admin can approve a paid run — nothing ran.',
};

/** How a run still going at Apify is picked up again (the server answers 202 `running`). */
export const RUNNING_RETRY = { attempts: 12, waitMs: 5_000 } as const;

/**
 * Run exactly the plan the owner approved: its hash, its worst case as the ceilings, and its signed token.
 * A run that outlives one request answers `running` (V5 Phase C): the SAME approval is sent again,
 * which adopts the run in progress at the provider — it is never bought twice.
 */
export async function runStrategy(invoke: Invoke, r: PlanRequest, plan: StrategyPlanView,
  o: { attempts?: number; waitMs?: number; sleep?: (ms: number) => Promise<void> } = {}): Promise<Result<StrategyRunView>> {
  if (plan.status !== 'ready') return { ok: false, error: plan.blockedReason ?? 'This plan cannot run.' };
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((res) => setTimeout(res, ms)));
  const attempts = Math.max(1, o.attempts ?? RUNNING_RETRY.attempts);
  for (let i = 0; i < attempts; i++) {
    const res = await invoke<Record<string, unknown>>('lead-pipeline', {
      action: 'strategy_run', ...baseBody(r),
      approval: { plan_hash: plan.planHash, apify_usd: plan.worstCase.apifyUsd, leadocean_records: plan.worstCase.leadoceanRecords, ...(plan.approvalToken ? { token: plan.approvalToken } : {}) },
    });
    let body: unknown = res.data;
    // A failed or refused run answers 409 with its outcome, steps and spend: still a result to show.
    if (!body && res.error?.context) { try { body = await res.error.context.clone().json(); } catch { body = null; } }
    if (isObj(body) && body.status === 'running') { if (i < attempts - 1) await sleep(o.waitMs ?? RUNNING_RETRY.waitMs); continue; }
    const run = readStrategyRun(body);
    return run ? { ok: true, value: run } : { ok: false, error: await errorMessage(res.error, 'The run did not return a readable result.'), ...stageOf(body) };
  }
  return { ok: false, error: 'The run is still in progress at the provider. Run the same plan again to pick it up — nothing will be bought twice.', stage: 'execution', code: 'running' };
}

// ── Run ─────────────────────────────────────────────────────────────────────

export type Verdict = 'qualified' | 'pending' | 'rejected';
export interface CompanySignal { type: string; provider: string; sourceUrl: string | null; eventDate: string | null; collectedAt: string | null; excerpt: string | null; corroboration: string | null }
export interface CompanyRow {
  key: string; name: string; domain: string | null; linkedinUrl: string | null; website: string | null;
  providers: string[];
  /** The backend's own status (eligible / pending / ineligible), mapped to words only. */
  verdict: Verdict;
  inReview: boolean;
  checks: { dimension: string; result: string; reason: string }[];
  gaps: string[]; disproven: string[];
  evidenceSources: string[];
  signals: CompanySignal[];
  conflicts: { field: string; values: { provider: string; value: string }[] }[];
  location: string | null;
  industry: string[];
  /** The business model read from the company's own pages, when it was checked. */
  businessModel: { status: BusinessModelStatus; quote: string | null; url: string | null; fetchedAt: string | null; reason: string } | null;
  /** Counted toward the request as a LIKELY match, with the user's permission (still not verified). */
  countedAsLikely: boolean;
  /** Other records of the same company merged into this lead (one company, one lead). */
  mergedRecords: number;
}

export type BusinessModelStatus = 'verified_b2b' | 'likely_b2b' | 'mixed' | 'unknown' | 'not_b2b';
export const BUSINESS_MODEL_LABEL: Record<BusinessModelStatus, string> = {
  verified_b2b: 'Verified B2B', likely_b2b: 'Likely B2B (not verified)', mixed: 'Mixed B2B / B2C', unknown: 'Business model unknown', not_b2b: 'Not B2B',
};

export type OutcomeStatus = 'completed' | 'completed_with_shortfall' | 'needs_verification' | 'no_results' | 'blocked' | 'failed' | 'cancelled';
export const OUTCOME_LABEL: Record<OutcomeStatus, string> = {
  completed: 'Completed', completed_with_shortfall: 'Completed with shortfall', needs_verification: 'Needs verification',
  no_results: 'No results', blocked: 'Blocked', failed: 'Failed', cancelled: 'Cancelled',
};
export interface OutcomeView {
  status: OutcomeStatus; summary: string; nextStep: string | null;
  requested: number | null; qualified: number; needsVerification: number; rejected: number; shortfall: number | null;
  /** Likely matches counted with the user's permission (never part of `qualified`). */
  likely: number;
  spend: { apifyUsd: number; leadoceanRecords: number; basis: 'estimate' | 'provider_reported' | 'none' };
}

export function readOutcome(v: unknown): OutcomeView | null {
  if (!isObj(v) || typeof v.status !== 'string' || !(v.status in OUTCOME_LABEL) || typeof v.summary !== 'string') return null;
  const n = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : 0);
  const sp = isObj(v.spend) ? v.spend : {};
  const basis = sp.basis === 'estimate' || sp.basis === 'provider_reported' ? sp.basis : 'none';
  return {
    status: v.status as OutcomeStatus, summary: v.summary, nextStep: str(v.nextStep),
    requested: typeof v.requested === 'number' ? v.requested : null, qualified: n(v.qualified), needsVerification: n(v.needsVerification), rejected: n(v.rejected),
    shortfall: typeof v.shortfall === 'number' ? v.shortfall : null, likely: n(v.likely),
    spend: { apifyUsd: n(sp.apifyUsd), leadoceanRecords: n(sp.leadoceanRecords), basis },
  };
}

/** The spend line, never presenting an estimate as a billed amount. */
export function spendLine(s: OutcomeView['spend']): string {
  if (s.basis === 'none') return 'No provider spend';
  const parts = [s.apifyUsd > 0 ? `$${s.apifyUsd.toFixed(4)} Apify` : null, s.leadoceanRecords > 0 ? `${s.leadoceanRecords} LeadOcean record${s.leadoceanRecords === 1 ? '' : 's'}` : null].filter(Boolean);
  return `${parts.join(' + ') || '$0'} ${s.basis === 'estimate' ? '(estimated from the run; not a billed amount)' : '(provider-reported)'}`;
}
export interface StrategyRunView {
  status: string; reason: string | null; strategy: string | null;
  /** The server's stage/code (service.ts); null on a backend from before them. */
  stage: string | null; code: string | null;
  /** What the request got (backend outcome.ts). Null on an older backend: no outcome is guessed. */
  outcome: OutcomeView | null;
  spend: { apifyUsd: number; leadoceanRecords: number };
  steps: { capability: string; provider: string; status: string; reason: string | null }[];
  companies: CompanyRow[];
  excludedCount: number;
  /** Who was ruled out and why (backend `rejected`); empty on an older backend, which sent only the count. */
  rejected: { name: string; domain: string | null; reasons: string[] }[];
  written: number | null;
  /** The Workbench plan the saved leads carry (backend `workbench.planId`); null = not linked. */
  workbenchPlanId: string | null;
  summary: ProviderRunSummary | null;
  /** The raw response, for ProviderRunSummaryCard (which reads `providerSummary` itself). */
  response: Record<string, unknown>;
  /** Flexible Discovery: every company by tier, and the request as the user wrote it. Empty/null = strict. */
  matches: FlexibleMatchView[];
  originalRequest: string | null;
}

/**
 * What "Open in Workbench" shows: this run's saved leads, as the lead table (without a `panel` the
 * Workbench looks for a task's output, and a discovery run has none). Null when nothing was saved:
 * a button that opens an empty table would suggest otherwise.
 */
export function discoveryWorkbenchTarget(run: Pick<StrategyRunView, 'workbenchPlanId' | 'written' | 'strategy'>) {
  if (!run.workbenchPlanId || run.written === 0) return null;
  return {
    planId: run.workbenchPlanId,
    panel: {
      kind: 'lead_results' as const, title: 'Discovery results', subtitle: strategyLabel(run.strategy),
      source_type: 'strategy_discovery', lead_count: run.written ?? 0, enrichable_count: 0,
      lead_candidate_ids: [] as string[], plan_id: run.workbenchPlanId, actions: [] as string[],
    },
  };
}

/** Provider-supplied URLs are untrusted: only http(s) links are ever rendered. */
export function safeHref(u: string | null): string | null {
  if (!u) return null;
  try { const x = new URL(u); return x.protocol === 'https:' || x.protocol === 'http:' ? x.href : null; } catch { return null; }
}
const domainHref = (d: string | null) => (d && /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(d) ? `https://${d}` : null);

const show = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v));

function companyRow(l: unknown, inReview: boolean): CompanyRow | null {
  if (!isObj(l) || !isObj(l.company) || !isObj(l.statuses)) return null;
  const c = l.company, q = isObj(l.qualification) ? l.qualification : {}, prov = isObj(l.provenance) ? l.provenance : {};
  const status = l.statuses.qualification;
  // Same mapping as the backend summary (providerRunSummary.ts): the queue's eligible are
  // qualified, the review's ineligible are rejected, everything else is pending.
  const verdict: Verdict = !inReview && status === 'eligible' ? 'qualified' : inReview && status === 'ineligible' ? 'rejected' : 'pending';
  const es = q.evidence_sources;
  return {
    key: String(c.key ?? l.leadKey ?? ''), name: str(c.name) ?? str(c.domain) ?? 'Unnamed company',
    domain: str(c.domain), linkedinUrl: safeHref(str(c.linkedinUrl)), website: domainHref(str(c.domain)),
    providers: Array.isArray(prov.providers) ? [...new Set(prov.providers.map(String))] : [],
    verdict, inReview,
    checks: Array.isArray(q.checks) ? q.checks.filter(isObj).map((k) => ({ dimension: String(k.dimension ?? ''), result: String(k.result ?? ''), reason: String(k.reason ?? '') })) : [],
    gaps: Array.isArray(q.gaps) ? q.gaps.map(String) : [],
    disproven: Array.isArray(q.disproven) ? q.disproven.map(String) : [],
    evidenceSources: Array.isArray(es) ? es.map(String) : isObj(es) ? Object.keys(es) : [],
    signals: Array.isArray(l.signals) ? l.signals.filter(isObj).map((s) => ({
      type: String(s.type ?? ''), provider: String(s.provider ?? ''), sourceUrl: safeHref(str(s.sourceUrl)), eventDate: str(s.eventDate),
      collectedAt: str(s.collectedAt), excerpt: isObj(s.evidence) ? str(s.evidence.excerpt) : null, corroboration: str(s.corroboration),
    })) : [],
    conflicts: Array.isArray(prov.conflicts) ? prov.conflicts.filter(isObj).map((x) => ({
      field: String(x.field ?? ''), values: Array.isArray(x.values) ? x.values.filter(isObj).map((v) => ({ provider: String(v.provider ?? ''), value: show(v.value) })) : [],
    })) : [],
    location: isObj(c.hq) ? [str(c.hq.city), str(c.hq.country)].filter(Boolean).join(', ') || null : null,
    industry: Array.isArray(c.industry) ? c.industry.map(String) : [],
    countedAsLikely: l.acceptedAsLikely === true && isObj(l.businessModel) && l.businessModel.status === 'likely_b2b',
    businessModel: isObj(l.businessModel) && typeof l.businessModel.status === 'string' && l.businessModel.status in BUSINESS_MODEL_LABEL ? {
      status: l.businessModel.status as BusinessModelStatus, quote: str(l.businessModel.quote), url: safeHref(str(l.businessModel.url)),
      fetchedAt: str(l.businessModel.fetchedAt), reason: String(l.businessModel.reason ?? ''),
    } : null,
    mergedRecords: Array.isArray(prov.mergedFrom) ? prov.mergedFrom.length : 0,
  };
}

/** The run as the server returned it, or null when it is not a run response. */
export function readStrategyRun(body: unknown): StrategyRunView | null {
  // A refused / failed run (409) carries its outcome but no run status: it is shown as that outcome.
  if (isObj(body) && typeof body.status !== 'string' && isObj(body.outcome)) body = { ...body, status: String(body.outcome.status), reason: body.error ?? null, steps: Array.isArray(body.steps) ? body.steps : [], spend: isObj(body.spend) ? body.spend : { apifyUsd: 0, leadoceanRecords: 0 } };
  if (!isObj(body) || typeof body.status !== 'string' || !Array.isArray(body.steps) || !isObj(body.spend)) return null;
  const usd = amount(body.spend.apifyUsd), lo = amount(body.spend.leadoceanRecords);
  if (usd === null || lo === null) return null;
  const queue = Array.isArray(body.queue) ? body.queue : [], review = Array.isArray(body.review) ? body.review : [];
  const companies = [...queue.map((l) => companyRow(l, false)), ...review.map((l) => companyRow(l, true))].filter((x): x is CompanyRow => !!x);
  return {
    status: body.status, reason: str(body.reason), strategy: str(body.strategy), outcome: readOutcome(body.outcome),
    stage: str(body.stage), code: str(body.code),
    spend: { apifyUsd: usd, leadoceanRecords: lo },
    steps: body.steps.filter(isObj).map((s) => ({ capability: String(s.capability ?? ''), provider: String(s.provider ?? ''), status: String(s.status ?? ''), reason: str(s.reason) })),
    companies, excludedCount: typeof body.excludedCount === 'number' ? body.excludedCount : 0,
    rejected: (Array.isArray(body.rejected) ? body.rejected : []).filter(isObj).slice(0, 50).map((r) => ({
      name: str(r.name) ?? str(r.domain) ?? 'Unnamed company', domain: str(r.domain),
      reasons: (Array.isArray(r.reasons) ? r.reasons : []).filter((x): x is string => typeof x === 'string').slice(0, 4),
    })),
    written: typeof body.written === 'number' ? body.written : null,
    workbenchPlanId: isObj(body.workbench) && typeof body.workbench.planId === 'string' && body.workbench.planId ? body.workbench.planId : null,
    summary: readProviderRunSummary(body), response: body,
    matches: readFlexibleMatches(body.flexible),
    originalRequest: isObj(body.flexible) ? str(body.flexible.originalRequest) : null,
  };
}

// ── Words ───────────────────────────────────────────────────────────────────

export const STRATEGY_LABEL: Record<string, string> = {
  apify_only: 'Apify only', leadocean_only: 'LeadOcean only', apify_leadocean_concurrent: 'Apify + LeadOcean (concurrent)',
  leadocean_plus_apify: 'LeadOcean, then Apify', apify_plus_leadocean: 'Apify, then LeadOcean', apollo_plus_apify: 'Apollo + Apify',
};
export const strategyLabel = (s: string | null) => (s ? STRATEGY_LABEL[s] ?? s.replace(/_/g, ' ') : 'No strategy');

export function worstCaseLine(w: { apifyUsd: number; leadoceanRecords: number }): string {
  const parts = [w.apifyUsd > 0 ? `up to $${w.apifyUsd.toFixed(w.apifyUsd >= 1 ? 2 : 4)} Apify` : null, w.leadoceanRecords > 0 ? `up to ${w.leadoceanRecords} LeadOcean record${w.leadoceanRecords === 1 ? '' : 's'}` : null].filter(Boolean);
  return parts.length ? parts.join(' + ') : 'No provider spend';
}

/**
 * The provider overlap view, read from ONE run's backend summary: what each provider
 * found, how many companies in total (each counted once), and how many more than one
 * provider found. Null without a summary — never estimated.
 */
export function overlapView(s: ProviderRunSummary | null): { perProvider: { provider: string; discovered: number; onlyHere: number }[]; combinedUnique: number; overlap: number } | null {
  if (!s) return null;
  return {
    perProvider: s.providers.map((p) => ({ provider: p.provider, discovered: p.discovered, onlyHere: p.unique })),
    combinedUnique: s.totals.companies, overlap: s.totals.foundByMultiple,
  };
}

/** Per run kept in the panel (this session only): the strategy and the backend's totals. */
export interface ComparisonRow { strategy: string; companies: number; qualified: number; pending: number; rejected: number; spend: { apifyUsd: number; leadoceanRecords: number }; failed: boolean; status: string }
export function comparisonRow(run: StrategyRunView): ComparisonRow | null {
  if (!run.summary) return null;
  const t = run.summary.totals;
  return {
    strategy: run.strategy ?? run.summary.strategy ?? 'unknown', companies: t.companies, qualified: t.qualified, pending: t.pending, rejected: t.rejected,
    spend: run.spend, failed: run.summary.providers.some((p) => p.failed), status: run.status,
  };
}

export const VERDICT_LABEL: Record<Verdict, string> = { qualified: 'Qualified', pending: 'Pending', rejected: 'Rejected' };

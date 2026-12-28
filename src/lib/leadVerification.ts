// Verify EXISTING ATLAS leads in the browser: lead-pipeline's `verify_plan` → owner approval →
// `verify_run`. Used by the chat card ("@ATLAS verify the ten companies from my previous
// discovery") and the Lead Library's Verify actions.
//
// NOTHING HERE COUNTS, ESTIMATES OR DECIDES. Every figure, gap and verdict is the server's
// (verifyService.ts). A response this module cannot read is an error, never a zero-filled view.
// Pure (the network call is injected). No React.

import type { Invoke, Result } from './strategyDiscovery';

export type VerifySelection = { plan_id: string } | { lead_ids: string[] } | { account_ids: string[] } | { pending_batch: { limit: number } };

/** Limits the person typed. Left out, the server proposes one just above the plan's own worst case. */
export interface VerifyCaps { apifyUsd?: number; modelUsd?: number }
export const VERIFY_MAX_COMPANIES = 25;

export interface VerifyGap { criterionId: string; dimension: string; reason: string }
export interface VerifyCompanyPlan {
  leadId: string; accountId: string; name: string | null; domain: string | null;
  record: string; website: string; reused: string[]; blockers: string[]; gaps: VerifyGap[];
}
export interface VerifyPlanView {
  status: 'ready' | 'nothing_to_buy' | 'blocked';
  blockedReason: string | null;
  planHash: string;
  approvalToken: string | null;
  discovery: { request: string | null; createdAt: string | null };
  companies: VerifyCompanyPlan[];
  /** Left out because the team marked them "Not a fit" (only when Agentory picked the companies). */
  rejectedByTeam: string[];
  /** Left out because a mandatory Company Brain exclusion names them, with the rule; selecting one does not lift it. */
  excludedByBrain: string[];
  gapSummary: Record<string, number>;
  criteria: { id: string; label: string; source: string }[];
  criteriaChanges: { added: string[]; removed: string[] };
  reusedEvidence: number;
  providers: { provider: string; step: string; key: string }[];
  estimate: { apifyUsd: number; modelUsd: number; records: number; websites: number; leadoceanRecords: number; firecrawlCalls: number; lines: string[] };
  caps: { apifyUsd: number; modelUsd: number };
  /** The most the server accepts for one check; null from an older server. */
  maxCaps: { apifyUsd: number; modelUsd: number } | null;
  never: string[];
}

export interface VerifyFact { status: string; value: string | null; note: string | null }
export interface VerifyCompanyResult {
  leadId: string; name: string | null; domain: string | null; verdict: 'qualified' | 'pending' | 'rejected';
  facts: { headquarters: VerifyFact; companySize: VerifyFact; industry: VerifyFact; businessModel: VerifyFact & { quote: string | null; url: string | null } };
  remainingGaps: VerifyGap[];
  steps: { step: string; outcome: string; reason: string | null }[];
  failedChecks: { criterionId: string; result: string; reason: string }[];
}
/** A provider step that did not run or failed. `charged: 'no'` only when the server said so. */
export interface VerifyProblem { provider: string; step: string; detail: string; action: string | null; charged: 'no' | 'unknown' }
export interface VerifyRunView {
  status: 'completed' | 'partial';
  counts: { qualified: number; pending: number; rejected: number };
  results: VerifyCompanyResult[];
  spend: { estimated: { apifyUsd: number; modelUsd: number }; reserved: { apifyUsd: number }; actual: { apifyUsd: number | null }; caps: { apifyUsd: number; modelUsd: number }; leadoceanRecords: number; firecrawlCalls: number };
  stopped: string[];
  problems: VerifyProblem[];
  /** Not checked: the team marked them "Not a fit" after the plan was made. */
  rejectedByTeam: string[];
  /** Not checked: a mandatory Company Brain exclusion names them, with the rule. */
  excludedByBrain: string[];
  updated: number | null;
}
export type VerifyRunOutcome = { kind: 'done'; view: VerifyRunView } | { kind: 'running'; note: string };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const gaps = (v: unknown): VerifyGap[] => (Array.isArray(v) ? v.filter(isObj).map((g) => ({ criterionId: String(g.criterion_id ?? ''), dimension: String(g.dimension ?? ''), reason: String(g.reason ?? '') })) : []);

const leftOut = (v: unknown): string[] => (Array.isArray(v) ? v.filter(isObj).map((c) => `${str(c.name) ?? str(c.domain) ?? 'a company'}${str(c.rule) ? ` (${str(c.rule)})` : ''}`) : []);

async function errorOf(e: (Error & { context?: Response }) | null, fallback: string): Promise<{ error: string; code: string | null }> {
  try {
    const j = await e?.context?.clone().json();
    if (isObj(j)) return { error: str(j.error) ?? str(j.blocked_reason) ?? fallback, code: str(j.code) };
  } catch { /* fall through */ }
  return { error: e?.message || fallback, code: null };
}

export function readVerifyPlan(b: unknown): VerifyPlanView | null {
  if (!isObj(b) || !isObj(b.verification)) return null;
  const v = b.verification;
  const status = b.status === 'ready' || b.status === 'nothing_to_buy' || b.status === 'blocked' ? b.status : null;
  const planHash = str(b.plan_hash);
  const est = isObj(v.estimate) ? v.estimate : null;
  const caps = isObj(v.caps) ? v.caps : null;
  if (!status || !planHash || !est || !caps || !Array.isArray(v.companies)) return null;
  const apifyUsd = num(est.apifyUsd), modelUsd = num(est.modelUsd), capA = num(caps.apifyUsd), capM = num(caps.modelUsd);
  if (apifyUsd === null || modelUsd === null || capA === null || capM === null) return null;
  const disc = isObj(v.discovery) ? v.discovery : {};
  const changes = isObj(v.criteria_changes) ? v.criteria_changes : {};
  return {
    status, blockedReason: str(b.blocked_reason), planHash, approvalToken: str(b.approval_token),
    discovery: { request: str(disc.request), createdAt: str(disc.created_at) },
    companies: v.companies.filter(isObj).map((c) => ({
      leadId: String(c.lead_id ?? ''), accountId: String(c.account_id ?? ''), name: str(c.name), domain: str(c.domain),
      record: String(c.record ?? ''), website: String(c.website ?? ''), reused: strs(c.reused), blockers: strs(c.blockers), gaps: gaps(c.gaps),
    })),
    rejectedByTeam: leftOut(v.rejected_by_team),
    excludedByBrain: leftOut(v.excluded_by_brain),
    gapSummary: isObj(v.gap_summary) ? Object.fromEntries(Object.entries(v.gap_summary).filter(([, n]) => typeof n === 'number')) as Record<string, number> : {},
    criteria: Array.isArray(v.criteria) ? v.criteria.filter(isObj).map((c) => ({ id: String(c.id ?? ''), label: String(c.label ?? c.id ?? ''), source: String(c.source ?? '') })) : [],
    criteriaChanges: { added: strs(changes.added), removed: strs(changes.removed) },
    reusedEvidence: num(v.reused_evidence) ?? 0,
    providers: Array.isArray(v.providers) ? v.providers.filter(isObj).map((p) => ({ provider: String(p.provider ?? ''), step: String(p.step ?? ''), key: String(p.key ?? '') })) : [],
    estimate: { apifyUsd, modelUsd, records: num(est.records) ?? 0, websites: num(est.websites) ?? 0, leadoceanRecords: num(est.leadoceanRecords) ?? 0, firecrawlCalls: num(est.firecrawlCalls) ?? 0, lines: strs(est.lines) },
    caps: { apifyUsd: capA, modelUsd: capM },
    maxCaps: isObj(v.max_caps) && num(v.max_caps.apifyUsd) !== null && num(v.max_caps.modelUsd) !== null ? { apifyUsd: num(v.max_caps.apifyUsd)!, modelUsd: num(v.max_caps.modelUsd)! } : null,
    never: strs(v.never),
  };
}

const fact = (f: unknown): VerifyFact => {
  const o = isObj(f) ? f : {};
  const value = typeof o.value === 'string' ? o.value : o.value == null ? null : JSON.stringify(o.value);
  return { status: String(o.status ?? 'unknown'), value, note: str(o.reason) ?? str(o.note) };
};

/**
 * Provider steps that did not run, in the provider's own words. A server without `problems` still
 * stored each failed step's reason, so the cause is shown either way and never only "refused".
 */
function problemsOf(b: Record<string, unknown>, results: VerifyCompanyResult[]): VerifyProblem[] {
  if (Array.isArray(b.problems)) {
    return b.problems.filter(isObj).map((p) => ({ provider: str(p.provider) ?? 'Provider', step: str(p.step) ?? 'check', detail: str(p.detail) ?? 'no reason was given',
      action: str(p.action), charged: p.charged === 'no' ? 'no' as const : 'unknown' as const }));
  }
  const seen = new Set<string>();
  return results.flatMap((r) => r.steps.filter((s) => s.outcome === 'failed' && s.reason)).filter((s) => !seen.has(s.reason!) && seen.add(s.reason!))
    .map((s) => ({ provider: 'Provider', step: s.step === 'record' ? 'company records' : 'company websites', detail: s.reason!, action: null, charged: 'unknown' as const }));
}

/** What the person typed as a limit: a usable amount, or the reason it is not one. */
export function readLimit(text: string, max: number | null): { ok: true; value: number } | { ok: false; error: string } {
  const n = Number(text.trim().replace(/^\$/, ''));
  if (!text.trim() || !Number.isFinite(n) || n < 0) return { ok: false, error: 'Enter an amount in dollars, such as 0.03.' };
  if (max !== null && n > max) return { ok: false, error: `The most one check may use is $${max.toFixed(2)}.` };
  return { ok: true, value: n };
}

export function readVerifyRun(b: unknown): VerifyRunView | null {
  if (!isObj(b) || !isObj(b.counts) || !isObj(b.results) || !isObj(b.spend)) return null;
  const status = b.status === 'completed' || b.status === 'partial' ? b.status : null;
  if (!status) return null;
  const results: VerifyCompanyResult[] = [];
  for (const verdict of ['qualified', 'pending', 'rejected'] as const) {
    const list = b.results[verdict];
    if (!Array.isArray(list)) return null;
    for (const r of list.filter(isObj)) {
      const f = isObj(r.facts) ? r.facts : {};
      const bm = isObj(f.business_model) ? f.business_model : {};
      results.push({
        leadId: String(r.lead_id ?? ''), name: str(r.name), domain: str(r.domain), verdict,
        facts: { headquarters: fact(f.headquarters), companySize: fact(f.company_size), industry: fact(f.industry), businessModel: { ...fact(bm), quote: str(bm.quote), url: str(bm.url) } },
        remainingGaps: gaps(r.remaining_gaps),
        steps: Array.isArray(r.steps) ? r.steps.filter(isObj).map((s) => ({ step: String(s.step ?? ''), outcome: String(s.outcome ?? ''), reason: str(s.reason) })) : [],
        failedChecks: Array.isArray(r.checks) ? r.checks.filter(isObj).filter((c) => c.result !== 'pass').map((c) => ({ criterionId: String(c.criterion_id ?? ''), result: String(c.result ?? ''), reason: String(c.reason ?? '') })) : [],
      });
    }
  }
  const s = b.spend;
  const est = isObj(s.estimated) ? s.estimated : {}, res = isObj(s.reserved) ? s.reserved : {}, act = isObj(s.actual) ? s.actual : {}, caps = isObj(s.approved_caps) ? s.approved_caps : {};
  const persistence = isObj(b.persistence) ? b.persistence : {};
  return {
    status,
    counts: { qualified: num(b.counts.qualified) ?? 0, pending: num(b.counts.pending) ?? 0, rejected: num(b.counts.rejected) ?? 0 },
    results,
    spend: { estimated: { apifyUsd: num(est.apifyUsd) ?? 0, modelUsd: num(est.modelUsd) ?? 0 }, reserved: { apifyUsd: num(res.apifyUsd) ?? 0 }, actual: { apifyUsd: num(act.apifyUsd) },
      caps: { apifyUsd: num(caps.apifyUsd) ?? 0, modelUsd: num(caps.modelUsd) ?? 0 }, leadoceanRecords: num(s.leadoceanRecords) ?? 0, firecrawlCalls: num(s.firecrawlCalls) ?? 0 },
    stopped: strs(b.stopped),
    problems: problemsOf(b, results),
    rejectedByTeam: leftOut(b.rejected_by_team),
    excludedByBrain: leftOut(b.excluded_by_brain),
    updated: num(persistence.updated),
  };
}

export async function planVerification(invoke: Invoke, workspaceId: string, selection: VerifySelection, caps: VerifyCaps = {}): Promise<Result<VerifyPlanView>> {
  const { data, error } = await invoke<unknown>('lead-pipeline', { action: 'verify_plan', workspace_id: workspaceId, selection,
    ...(caps.apifyUsd !== undefined ? { max_apify_usd: caps.apifyUsd } : {}), ...(caps.modelUsd !== undefined ? { max_model_usd: caps.modelUsd } : {}) });
  if (error) { const e = await errorOf(error, 'The verification plan could not be prepared.'); return { ok: false, error: e.error, code: e.code, stage: 'plan' }; }
  const view = readVerifyPlan(data);
  return view ? { ok: true, value: view } : { ok: false, error: 'The verification plan came back in a form this page cannot read; nothing was approved.', stage: 'plan' };
}

export async function runVerification(invoke: Invoke, workspaceId: string, plan: VerifyPlanView): Promise<Result<VerifyRunOutcome>> {
  if (!plan.approvalToken) return { ok: false, error: plan.blockedReason ?? 'This plan cannot be approved.', stage: 'approval' };
  const { data, error } = await invoke<unknown>('lead-pipeline', { action: 'verify_run', workspace_id: workspaceId, approval: { plan_hash: plan.planHash, approval_token: plan.approvalToken } });
  if (error) { const e = await errorOf(error, 'The verification did not run.'); return { ok: false, error: e.error, code: e.code, stage: 'run' }; }
  if (isObj(data) && data.status === 'running') return { ok: true, value: { kind: 'running', note: str(data.next) ?? 'A provider run is still in progress; check again with the same approval.' } };
  const view = readVerifyRun(data);
  return view ? { ok: true, value: { kind: 'done', view } } : { ok: false, error: 'The verification result came back in a form this page cannot read.', stage: 'run' };
}

const STATUS_WORDS: Record<string, string> = {
  verified: 'verified', provider_reported: 'provider-reported', source_backed: 'source-backed (LinkedIn record)', corroborated: 'corroborated (LinkedIn + website)',
  contested: 'contested — needs review', unknown: 'unknown', not_checked: 'not checked',
};
export const factWords = (status: string): string => STATUS_WORDS[status] ?? status.replace(/_/g, ' ');
export const usd = (n: number | null): string => (n === null ? '—' : `$${n.toFixed(n < 0.1 ? 4 : 2)}`);

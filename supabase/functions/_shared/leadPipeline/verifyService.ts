// lead-pipeline `verify_plan` / `verify_run`: verify EXISTING leads (Lead Library rows) with the
// same evidence, approval, spending and persistence modules as discovery (verifyExisting.ts).
//
//   verify_plan  {workspace_id, selection: {lead_ids | account_ids | plan_id | pending_batch: {limit}},
//                 max_apify_usd?, max_model_usd?}
//                Member. Free apart from reading the original request (the same interpretation a
//                strategy_plan makes). Loads the companies (THIS workspace only), resolves the
//                current Company Brain criteria, lists every gap and the evidence it can reuse,
//                and returns the provider steps, a worst-case estimate and a signed approval token.
//   verify_run   {workspace_id, approval: {plan_hash, approval_token}}
//                Owner/admin. Verifies the token (MAC, expiry, workspace, hash), re-derives the
//                criteria from the signed interpretation (no model call) and refuses a changed
//                Company Brain, then runs ONLY the approved steps inside the approved caps and
//                writes each lead's verdict, status and evidence together. Repeating the same
//                approval buys nothing again (ledger replay + stored evidence).
//
// Never: a LeadOcean call (no LeadOcean dependency exists here), a Firecrawl call, a new
// discovery, outreach, or the platform Apify token (the WORKSPACE's own Apify connection only).
// Off (404) unless LEAD_PIPELINE_ENABLED, the workspace allowlist and LEAD_PIPELINE_VERIFY_ENABLED.

import type { TeamRejections } from "../teamRejections.ts";
import type { CompanyExclusions } from "../companyExclusions.ts";
import type { ActorInvoker } from "../discoveryProviders/adapters/apify.ts";
import type { ConnectionStore } from "../discoveryProviders/connections.ts";
import type { MissionCriterion } from "../missionCriteria.ts";
import { approvability } from "../missionContract/contract.ts";
import { checkCompiled } from "../missionContract/invariants.ts";
import type { RunCharge } from "./apifyRuns.ts";
import { RunPending } from "./runErrors.ts";
import type { Grounder } from "./businessModelCheck.ts";
import type { EvidenceCache } from "./evidenceCache.ts";
import type { PlanSigner, PlanTokenPayload, VerifyBinding } from "./planToken.ts";
import { legacyWorkspaceExclusions } from "./workspaceExclusions.ts";
import { verificationIsFresh } from "./persistRows.ts";
import { specFromMission } from "./strategy.ts";
import type { InterpretFailure, Interpreted, PipelineFlags } from "./service.ts";
import type { PlanReplay } from "./planToken.ts";
import {
  availableEvidence, brainHit, criteriaHash, criteriaNeeds, estimate, planLead, runVerification, storedVerification, verifyPlanHash,
  VERIFY_HARD_CEILINGS, VERIFY_MAX_LEADS, proposedCaps, VERIFY_VERSION,
  type LeadOutcome, type LeadPlan, type VerifyLead, type VerifySelection,
} from "./verifyExisting.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ADMIN = new Set(["owner", "admin"]);

export interface VerifyRequest {
  action: "verify_plan" | "verify_run";
  workspaceId: string;
  selection: VerifySelection | null;
  /** The limits the person set; null where they set none (the plan then proposes one from its estimate). */
  caps: { apifyUsd: number | null; modelUsd: number | null };
  approval: { planHash: string; token: string } | null;
}

/** A limit from the request: null when none was set, undefined when it is not a usable amount. */
const usd = (v: unknown, max: number): number | null | undefined => {
  if (v === undefined || v === null) return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 && n <= max ? Math.round(n * 1e6) / 1e6 : undefined;
};

export function parseVerifyRequest(b: Record<string, unknown>): VerifyRequest | null {
  if (b.action !== "verify_plan" && b.action !== "verify_run") return null;
  if (typeof b.workspace_id !== "string" || !UUID.test(b.workspace_id)) return null;
  const apifyUsd = usd(b.max_apify_usd, VERIFY_HARD_CEILINGS.apifyUsd);
  const modelUsd = usd(b.max_model_usd, VERIFY_HARD_CEILINGS.modelUsd);
  if (apifyUsd === undefined || modelUsd === undefined) return null;
  let selection: VerifySelection | null = null;
  const s = (b.selection ?? {}) as Record<string, unknown>;
  const ids = (v: unknown) => Array.isArray(v) && v.length >= 1 && v.length <= VERIFY_MAX_LEADS && v.every((x) => typeof x === "string" && UUID.test(x))
    ? [...new Set((v as string[]).map((x) => x.toLowerCase()))] : null;
  if (s.lead_ids !== undefined) { const v = ids(s.lead_ids); if (!v) return null; selection = { kind: "lead_ids", ids: v }; }
  else if (s.account_ids !== undefined) { const v = ids(s.account_ids); if (!v) return null; selection = { kind: "account_ids", ids: v }; }
  else if (typeof s.plan_id === "string") {
    if (!UUID.test(s.plan_id)) return null;
    let batch: number | undefined;
    if (s.batch !== undefined) {
      const n = Number(s.batch);
      if (!Number.isInteger(n) || n < 1 || n > VERIFY_MAX_LEADS) return null;
      batch = n;
    }
    selection = { kind: "plan", planId: s.plan_id.toLowerCase(), ...(batch ? { batch } : {}) };
  }
  else if (s.pending_batch && typeof s.pending_batch === "object") {
    const n = Number((s.pending_batch as { limit?: unknown }).limit ?? 10);
    if (!Number.isInteger(n) || n < 1 || n > VERIFY_MAX_LEADS) return null;
    selection = { kind: "pending_batch", limit: n };
  }
  const a = b.approval as Record<string, unknown> | undefined;
  const approval = a && typeof a.plan_hash === "string" && typeof a.approval_token === "string" ? { planHash: a.plan_hash, token: a.approval_token } : null;
  if (b.action === "verify_plan" && !selection) return null;
  return { action: b.action, workspaceId: b.workspace_id.toLowerCase(), selection, caps: { apifyUsd, modelUsd }, approval };
}

export interface VerificationWriteResult { updated: number; failed: number; rows: { leadId: string; status: string | null; error?: string }[] }

export interface VerifyDeps {
  userId: string | null;
  flags: PipelineFlags & { verify: boolean };
  store: Pick<ConnectionStore, "memberRole" | "secret">;
  /** THIS workspace's lead_pipeline leads for the selection (service read, after the membership check). */
  loadLeads(workspaceId: string, selection: VerifySelection): Promise<VerifyLead[]>;
  /** The companies this workspace's team rejected (history.ts). Asked only when Agentory picks the companies. */
  teamRejections?(workspaceId: string): Promise<TeamRejections>;
  /** The Company Brain's mandatory exclusions (companyExclusions.ts). Asked however the companies were chosen. */
  companyExclusions?(workspaceId: string): Promise<CompanyExclusions>;
  /** The original discovery request of one of THIS workspace's task_plans rows. */
  loadDiscovery(workspaceId: string, planId: string): Promise<{ instruction: string; createdAt: string | null } | null>;
  interpret(query: string, workspaceId: string, requestedCount: number | null): Promise<Interpreted | InterpretFailure>;
  recompile(query: string, requestedCount: number | null, replay: PlanReplay): Promise<Interpreted | InterpretFailure>;
  brainFingerprint?(workspaceId: string): Promise<string | null>;
  signer: PlanSigner | null;
  /** A LEDGERED Apify invoker for the workspace's OWN key, capped at scope.maxUsd. */
  apifyFor(apiKey: string, scope: { workspaceId: string; missionId: string; maxUsd: number }): ActorInvoker & { charges?: RunCharge[] };
  /** The grounded classifier (null: not available on this deployment). */
  groundFor(originalQuery: string): Grounder | null;
  evidenceCache: EvidenceCache | null;
  writeVerification(workspaceId: string, leads: readonly VerifyLead[], outcomes: readonly LeadOutcome[]): Promise<VerificationWriteResult>;
  now?: () => Date;
}

type Res = { status: number; body: Record<string, unknown> };

/** The mission's current criteria from one interpretation — the same reading strategy_plan makes. */
export function criteriaFromInterpretation(interpreted: Interpreted | InterpretFailure, workspaceId: string, now: Date): { ok: true; criteria: MissionCriterion[] } | { ok: false; res: Res } {
  if ("error" in interpreted) {
    const c = interpreted.clarification;
    return { ok: false, res: c ? { status: 422, body: { status: "needs_clarification", questions: c.questions, error: c.message } }
      : { status: 422, body: { error: `the original request could not be read: ${interpreted.error}` } } };
  }
  const mc = interpreted.contract ?? null;
  if (mc) {
    if (mc.ambiguities.length) return { ok: false, res: { status: 422, body: { status: "needs_clarification", questions: mc.ambiguities.map((a) => a.question), error: mc.ambiguities.map((a) => a.question).join(" ") } } };
    const ok = approvability(mc);
    if (!ok.ok) return { ok: false, res: { status: 422, body: { status: "not_approvable", reasons: ok.reasons, error: ok.reasons.join("; ") } } };
    const v = checkCompiled(mc, interpreted.mission);
    if (v.length) return { ok: false, res: { status: 409, body: { error: "the mission's meaning did not survive intact; nothing ran", invariantViolations: v, code: "meaning_changed" } } };
  }
  let mission = interpreted.mission;
  if (!mc && interpreted.workspaceExclusions) {
    const we = legacyWorkspaceExclusions(mission, interpreted.workspaceExclusions, { workspaceId, now });
    if (we.resolution.conflicts.length) {
      const qs = we.resolution.conflicts.map((c) => c.question);
      return { ok: false, res: { status: 422, body: { status: "needs_clarification", questions: qs, error: qs.join(" ") } } };
    }
    mission = we.mission;
  }
  return { ok: true, criteria: specFromMission(mission as never, { defaultCount: 25 }).requirements.criteria };
}

/**
 * THE NEXT BATCH OF ONE DISCOVERY (2026-12-24). Of a discovery's leads, those still awaiting a
 * verdict — qualification pending and no FRESH verification (one that ended pending stays out, so
 * the batches always advance) — oldest first, at most `limit`. `remaining` counts every such lead,
 * this batch included. PURE: the hosted reader pre-filters in SQL, then applies exactly this.
 */
export function pickVerificationBatch(leads: readonly VerifyLead[], limit: number, now: Date): { picked: VerifyLead[]; remaining: number } {
  const awaiting = leads.filter((l) => {
    const ap = (l.leadRaw?.agentory_pipeline ?? {}) as { statuses?: { qualification?: unknown } };
    const pending = (ap.statuses?.qualification ?? "pending") === "pending";
    return pending && !verificationIsFresh(storedVerification(l), now);
  });
  const ordered = [...awaiting].sort((a, b) => String(a.createdAt ?? "").localeCompare(String(b.createdAt ?? "")) || a.leadId.localeCompare(b.leadId));
  return { picked: ordered.slice(0, limit), remaining: ordered.length };
}

/** The newest discovery that still has a company to check, at most `limit` of its companies. PURE. */
export function pickPendingBatch(leads: readonly VerifyLead[], limit: number): VerifyLead[] {
  const latest = leads.map(planIdOf).find((x) => !!x) ?? null;
  return leads.filter((l) => planIdOf(l) === latest).slice(0, limit);
}

/** Companies left out of an automatic pick because a person marked them "Not a fit". */
export interface LeftOut { lead_id: string; name: string | null; domain: string | null; rejected_at: string }

/** A discovery or the pending ones: Agentory picked the companies. Leads or accounts by id: a person did. */
const agentoryChose = (s: VerifySelection) => s.kind === "plan" || s.kind === "pending_batch";
const rejectedAmong = (leads: readonly VerifyLead[], team: TeamRejections): LeftOut[] => leads.flatMap((l) => {
  const no = team.of({ lead_ids: [l.leadId], account_ids: [l.accountId], domain: l.domain });
  return no ? [{ lead_id: l.leadId, name: l.name, domain: l.domain, rejected_at: no.at }] : [];
});
/** Companies left out because a mandatory Company Brain exclusion names them. Selecting one does not lift it. */
export interface BrainExcluded { lead_id: string; name: string | null; domain: string | null; rule: string }
const excludedAmong = (leads: readonly VerifyLead[], rules: CompanyExclusions, now: Date): BrainExcluded[] => leads.flatMap((l) => {
  const v = storedVerification(l);
  const hit = brainHit(l, verificationIsFresh(v, now) ? v?.record ?? null : null, rules);
  return hit?.basis === "stated" ? [{ lead_id: l.leadId, name: l.name, domain: l.domain, rule: hit.label }] : [];
});
const ALL_EXCLUDED = "your Company Brain excludes every one of these companies that is left to check, so nothing was bought; change the exclusion there to check one";
const without = (leads: readonly VerifyLead[], out: readonly { lead_id: string }[]) => leads.filter((l) => !out.some((o) => o.lead_id === l.leadId));

const planIdOf = (l: VerifyLead) => l.planId ?? ((l.leadRaw?.agentory_pipeline as { plan_id?: unknown } | undefined)?.plan_id as string | undefined) ?? null;
const storedCriterionIds = (leads: readonly VerifyLead[]) => [...new Set(leads.flatMap((l) =>
  (((l.leadRaw?.agentory_pipeline as { qualification?: { checks?: { criterion_id?: string }[] } } | undefined)?.qualification?.checks) ?? [])
    .map((c) => String(c.criterion_id ?? "")).filter((x) => x && !x.startsWith("evidence:"))))].sort();

async function gate(req: VerifyRequest, d: VerifyDeps): Promise<Res | null> {
  if (!d.flags.enabled || !d.flags.verify) return { status: 404, body: { error: "verification is not enabled on this deployment" } };
  if (!d.userId) return { status: 401, body: { error: "sign in required" } };
  if (!d.flags.workspaces.has(req.workspaceId)) return { status: 403, body: { error: "the lead pipeline is not enabled for this workspace" } };
  const role = await d.store.memberRole(d.userId, req.workspaceId);
  if (!role) return { status: 403, body: { error: "not a member of this workspace" } };
  if (req.action === "verify_run" && !ADMIN.has(role)) return { status: 403, body: { error: "only a workspace owner or admin can approve a paid verification", stage: "approval", code: "not_authorized" } };
  return null;
}

/** The leads and their ONE discovery. Missing ids are refused without saying whose they are. */
async function loadSelected(req: { workspaceId: string }, selection: VerifySelection, d: VerifyDeps, now: Date = new Date(), approved = false): Promise<{ ok: true; excluded: BrainExcluded[]; leads: VerifyLead[]; planId: string; batch: { size: number; remaining: number } | null; leftOut: LeftOut[] } | { ok: false; res: Res }> {
  let leads = (await d.loadLeads(req.workspaceId, selection)).filter((l) => l.leadType === "lead_pipeline");
  let batch: { size: number; remaining: number } | null = null;
  // WHO PICKED? A company a person selected is checked, whatever was decided before. When Agentory
  // picks (a discovery, or the pending ones), a company the team rejected is left out: no spend on it.
  const leftOut: LeftOut[] = [];
  const automatic = agentoryChose(selection);
  const readAll = selection.kind !== "plan" || !!selection.batch || leads.length <= VERIFY_MAX_LEADS;
  if (automatic && readAll && leads.length && d.teamRejections) {
    const team = await d.teamRejections(req.workspaceId);
    if (!team.readable) return { ok: false, res: { status: 503, body: { error: "your team's earlier rejections could not be read just now, so nothing was planned and nothing was charged; try again", code: "rejections_unavailable" } } };
    leftOut.push(...rejectedAmong(leads, team));
    leads = without(leads, leftOut);
    if (!leads.length && !(selection.kind === "plan" && selection.batch)) {
      return { ok: false, res: { status: 409, body: { error: 'your team marked every one of these companies "Not a fit", so there is nothing to check; to check one anyway, select it yourself', code: "all_rejected_by_team", rejected_by_team: leftOut } } };
    }
  }
  // A MANDATORY EXCLUSION holds for a selected company too. An approved run keeps its exact list here and leaves them out itself.
  const excluded: BrainExcluded[] = [];
  if (!approved && readAll && leads.length && d.companyExclusions) {
    const rules = await d.companyExclusions(req.workspaceId);
    if (!rules.readable) return { ok: false, res: { status: 503, body: { error: "your Company Brain exclusions could not be read just now, so nothing was planned and nothing was charged; try again", code: "exclusions_unavailable" } } };
    excluded.push(...excludedAmong(leads, rules, now));
  }
  const missing = selection.kind === "lead_ids" ? selection.ids.filter((id) => !leads.some((l) => l.leadId === id)) : [];
  if (excluded.length) {
    leads = without(leads, excluded);
    if (!leads.length && !missing.length && !(selection.kind === "plan" && selection.batch)) {
      return { ok: false, res: { status: 409, body: { error: ALL_EXCLUDED, code: "all_excluded_by_brain", excluded_by_brain: excluded, ...(leftOut.length ? { rejected_by_team: leftOut } : {}) } } };
    }
  }
  if (selection.kind === "pending_batch") leads = pickPendingBatch(leads, selection.limit);
  if (selection.kind === "plan" && selection.batch) {
    const p = pickVerificationBatch(leads.filter((l) => planIdOf(l) === selection.planId), selection.batch, now);
    if (!p.picked.length) return { ok: false, res: { status: 200, body: { status: "complete", code: "nothing_left", error: null,
      verification: { discovery: { plan_id: selection.planId }, batch: { size: 0, remaining: 0 }, ...(leftOut.length ? { rejected_by_team: leftOut } : {}), ...(excluded.length ? { excluded_by_brain: excluded } : {}) },
      message: "every company of this discovery already has a verdict or a current verification; nothing to plan" } } };
    leads = p.picked;
    batch = { size: p.picked.length, remaining: p.remaining };
  }
  if (selection.kind === "lead_ids") {
    if (missing.length) return { ok: false, res: { status: 404, body: { error: `${missing.length} of the selected leads are not ATLAS discovery leads in this workspace; nothing was planned`, code: "leads_not_found" } } };
  }
  if (!leads.length) return { ok: false, res: { status: 404, body: { error: "no ATLAS discovery leads match this selection in this workspace", code: "leads_not_found" } } };
  if (leads.length > VERIFY_MAX_LEADS) return { ok: false, res: { status: 422, body: { error: `at most ${VERIFY_MAX_LEADS} companies per verification; select fewer, or verify this discovery in batches (selection.batch ≤ ${VERIFY_MAX_LEADS})`, code: "too_many" } } };
  const plans = [...new Set(leads.map(planIdOf).filter((x): x is string => !!x))];
  if (plans.length !== 1 || leads.some((l) => !planIdOf(l))) {
    return { ok: false, res: { status: 409, body: { error: plans.length > 1
      ? `the selected companies come from ${plans.length} different discoveries, each with its own criteria; verify one discovery at a time`
      : "the selected companies have no recorded discovery request to verify against", code: "mixed_discoveries" } } };
  }
  return { ok: true, leads, planId: plans[0], batch, leftOut, excluded };
}

export async function handleVerifyRequest(req: VerifyRequest, d: VerifyDeps): Promise<Res> {
  const now = d.now ?? (() => new Date());
  const refused = await gate(req, d);
  if (refused) return refused;
  return req.action === "verify_plan" ? await verifyPlan(req, d, now) : await verifyRun(req, d, now);
}

async function verifyPlan(req: VerifyRequest, d: VerifyDeps, now: () => Date): Promise<Res> {
  const sel = await loadSelected(req, req.selection!, d, now());
  if (!sel.ok) return sel.res;
  const discovery = await d.loadDiscovery(req.workspaceId, sel.planId);
  if (!discovery?.instruction) return { status: 409, body: { error: "the discovery these companies came from has no recorded request; nothing was planned", code: "discovery_not_found" } };
  const interpreted = await d.interpret(discovery.instruction, req.workspaceId, null);
  const crit = criteriaFromInterpretation(interpreted, req.workspaceId, now());
  if (!crit.ok) return crit.res;
  const criteria = crit.criteria;
  const cHash = await criteriaHash(criteria);
  const needs = criteriaNeeds(criteria);
  const plans: LeadPlan[] = [];
  const cacheErrors: string[] = [];
  for (const l of sel.leads) {
    const av = await availableEvidence(l, req.workspaceId, needs, d.evidenceCache, now());
    cacheErrors.push(...av.cacheErrors);
    plans.push(planLead(l, criteria, av, now()));
  }
  const est = estimate(plans);
  const buys = est.records + est.websites > 0;
  const apifyConnected = !!(await d.store.secret(req.workspaceId, "apify").catch(() => null));
  const offered = proposedCaps(est);
  const caps = { apifyUsd: req.caps.apifyUsd ?? offered.apifyUsd, modelUsd: req.caps.modelUsd ?? offered.modelUsd };
  const leadIds = sel.leads.map((l) => l.leadId).sort();
  const steps = plans.map((p) => ({ leadId: p.leadId, record: p.record, website: p.website }));
  const planHash = await verifyPlanHash({ workspaceId: req.workspaceId, leadIds, criteriaHash: cHash, steps, caps });
  const blocked = buys && !apifyConnected ? "Apify is not connected for this workspace: connect your own Apify key in Integrations → Lead data providers, then plan again"
    : est.apifyUsd > caps.apifyUsd + 1e-9 ? `the Apify worst case $${est.apifyUsd} exceeds the $${caps.apifyUsd} limit`
    : est.modelUsd > caps.modelUsd + 1e-9 ? `the model estimate $${est.modelUsd} exceeds the $${caps.modelUsd} limit`
    : !d.signer ? "signed approvals are not available on this deployment" : null;
  const status = blocked ? "blocked" : buys ? "ready" : "nothing_to_buy";
  const replay = (interpreted as Interpreted).replay ?? null;
  const binding: VerifyBinding = { leadIds, discoveryPlanId: sel.planId, criteriaHash: cHash, steps, caps, chosenBy: agentoryChose(req.selection!) ? "agentory" : "person" };
  const approval_token = !blocked && d.signer && replay && d.userId
    ? await d.signer.sign({ workspaceId: req.workspaceId, walkId: `verify:${planHash.slice(0, 24)}`, plannedBy: d.userId, planHash, query: discovery.instruction, requestedCount: null,
      replay: { ...replay, advice: null }, verify: binding } as Omit<PlanTokenPayload, "v" | "issuedAt" | "expiresAt">, now())
    : null;
  const stored = storedCriterionIds(sel.leads);
  const current = criteria.filter((c) => c.kind === "hard").map((c) => c.id).sort();
  const gapCount = (k: string) => plans.filter((p) => p.gaps.some((g) => g.dimension === k)).length;
  return {
    status: 200,
    body: {
      status, version: VERIFY_VERSION, plan_hash: planHash, approval_token, ...(blocked ? { blocked_reason: blocked } : {}),
      verification: {
        discovery: { plan_id: sel.planId, request: discovery.instruction, created_at: discovery.createdAt },
        // BATCHED: this plan covers `size` of the `remaining` companies still awaiting a verdict.
        // After this batch runs, plan again with the same selection for the next one.
        ...(sel.batch ? { batch: { ...sel.batch, after_this: sel.batch.remaining - sel.batch.size } } : {}),
        ...(sel.leftOut.length ? { rejected_by_team: sel.leftOut } : {}),
        ...(sel.excluded.length ? { excluded_by_brain: sel.excluded } : {}),
        companies: plans.map((p) => ({ lead_id: p.leadId, account_id: p.accountId, name: p.name, domain: p.domain, record: p.record, website: p.website, reused: p.reused, blockers: p.blockers, gaps: p.gaps })),
        gap_summary: { geography: gapCount("geography"), company_size: gapCount("company_size"), industry: gapCount("industry"), exclusion: gapCount("exclusion"), business_model: gapCount("business_model") },
        criteria: criteria.filter((c) => c.kind === "hard").map((c) => ({ id: c.id, dimension: c.dimension, label: c.label, source: c.source })),
        criteria_hash: cHash,
        criteria_changes: { added: current.filter((x) => !stored.includes(x)), removed: stored.filter((x) => !current.includes(x)) },
        reused_evidence: plans.reduce((n, p) => n + p.reused.length, 0),
        providers: [
          ...(est.records ? [{ provider: "apify", step: "LinkedIn company record (identity, HQ, size, declared industry)", key: "workspace" }] : []),
          ...(est.websites ? [{ provider: "apify", step: "official website pages (≤ 3 per company)", key: "workspace" },
            { provider: "openai", step: "grounded reading of those pages (who the company sells to)", key: "platform" }] : []),
        ],
        apify_connected: apifyConnected,
        estimate: est,
        caps, max_caps: VERIFY_HARD_CEILINGS,
        ...(cacheErrors.length ? { cache_errors: cacheErrors.slice(0, 5) } : {}),
        never: ["LeadOcean records", "Firecrawl", "new companies", "outreach", "contact enrichment"],
      },
    },
  };
}

async function verifyRun(req: VerifyRequest, d: VerifyDeps, now: () => Date): Promise<Res> {
  if (!req.approval) return { status: 400, body: { error: "a verification run needs the approval_token from verify_plan", stage: "approval", code: "approval_missing" } };
  if (!d.signer) return { status: 503, body: { error: "signed approvals are not available; nothing ran", stage: "approval", code: "approvals_unavailable" } };
  const v = await d.signer.verify(req.approval.token, { workspaceId: req.workspaceId, planHash: req.approval.planHash, walkId: `verify:${req.approval.planHash.slice(0, 24)}` }, now());
  if (!v.ok) return { status: 409, body: { error: v.reason, stage: "approval", code: "approval_rejected" } };
  const t = v.payload;
  const b = t.verify;
  if (!b) return { status: 409, body: { error: "this approval is not a verification approval", stage: "approval", code: "approval_rejected" } };
  // The hash binds exactly what the token carries: workspace, leads, criteria, steps, caps.
  if (await verifyPlanHash({ workspaceId: req.workspaceId, leadIds: b.leadIds, criteriaHash: b.criteriaHash, steps: b.steps, caps: b.caps }) !== req.approval.planHash) {
    return { status: 409, body: { error: "the approval does not match its plan; plan again", stage: "approval", code: "approval_rejected" } };
  }
  const signed = t.replay.brain?.fingerprint;
  if (signed && d.brainFingerprint) {
    const cur = await d.brainFingerprint(req.workspaceId).catch(() => null);
    if (cur !== signed) return { status: 409, body: { error: "your Company Brain changed since this verification was approved; nothing ran — plan again to review", stage: "approval", code: "brain_changed" } };
  }
  const crit = criteriaFromInterpretation(await d.recompile(t.query, t.requestedCount, t.replay), req.workspaceId, now());
  if (!crit.ok) return crit.res;
  if (await criteriaHash(crit.criteria) !== b.criteriaHash) return { status: 409, body: { error: "the criteria changed since this verification was approved; nothing ran — plan again", stage: "approval", code: "criteria_changed" } };
  const sel = await loadSelected(req, { kind: "lead_ids", ids: b.leadIds }, d, now(), true);
  if (!sel.ok) return sel.res;
  if (b.discoveryPlanId && sel.planId !== b.discoveryPlanId) return { status: 409, body: { error: "the selected leads no longer belong to the approved discovery; plan again", stage: "approval", code: "approval_rejected" } };
  const buys = b.steps.some((s) => s.record === "buy" || s.website === "buy" || s.website === "if_identity_matches");
  // THE WORKSPACE'S OWN KEY. There is no platform-token fallback for verification.
  const key = buys ? await d.store.secret(req.workspaceId, "apify") : null;
  if (buys && !key) return { status: 409, body: { error: "Apify is not connected for this workspace; connect it in Integrations and plan again — nothing ran", stage: "execution", code: "apify_not_connected" } };
  // REJECTED SINCE THE PLAN. An approval lives for a day, and each request of a long run comes back
  // here: the team's decisions are read again as the last step before anything is bought.
  const leftOut: LeftOut[] = [];
  if (b.chosenBy !== "person" && d.teamRejections) {
    const team = await d.teamRejections(req.workspaceId);
    if (!team.readable) return { status: 503, body: { error: "your team's rejections could not be read just now, so this check did not run; try again with the same approval", stage: "execution", code: "rejections_unavailable" } };
    leftOut.push(...rejectedAmong(sel.leads, team));
    if (leftOut.length === sel.leads.length) return { status: 409, body: { error: 'your team marked every one of these companies "Not a fit" after this check was planned, so it did not run; to check one anyway, select it yourself', stage: "execution", code: "all_rejected_by_team", rejected_by_team: leftOut } };
  }
  // EXCLUDED SINCE THE PLAN: a company or place the plan's own rules did not carry. However they were chosen.
  const rules = await d.companyExclusions?.(req.workspaceId) ?? null;
  if (rules && !rules.readable) return { status: 503, body: { error: "your Company Brain exclusions could not be read just now, so this check did not run; try again with the same approval", stage: "execution", code: "exclusions_unavailable" } };
  const excluded = rules ? excludedAmong(without(sel.leads, leftOut), rules, now()) : [];
  const skip = [...leftOut, ...excluded];
  if (skip.length === sel.leads.length) return { status: 409, body: { error: ALL_EXCLUDED, stage: "execution", code: "all_excluded_by_brain", excluded_by_brain: excluded, ...(leftOut.length ? { rejected_by_team: leftOut } : {}) } };
  const hash24 = req.approval.planHash.slice(0, 24);
  const apify = key ? d.apifyFor(key, { workspaceId: req.workspaceId, missionId: `verify:${hash24}`, maxUsd: b.caps.apifyUsd }) : null;
  let run: Awaited<ReturnType<typeof runVerification>>;
  try {
    run = await runVerification({
      workspaceId: req.workspaceId, planHash: req.approval.planHash, criteriaHash: b.criteriaHash, criteria: crit.criteria, leads: sel.leads,
      leaveOut: new Set(skip.map((l) => l.lead_id)), exclusions: rules,
      approvedSteps: b.steps as never, caps: b.caps, apify, cache: d.evidenceCache, ground: d.groundFor(t.query), now,
    });
  } catch (e) {
    if (e instanceof RunPending) {
      return { status: 202, body: { status: "running", stage: "execution", code: "running",
        running: { actor: e.actorKey, runId: e.runId, state: e.status, reservedUsd: e.reservedUsd },
        next: "Call verify_run again with the same approval: the run in progress is adopted, never bought again." } };
    }
    throw e;
  }
  const write = await d.writeVerification(req.workspaceId, without(sel.leads, skip), run.outcomes);
  const charges = apify?.charges ?? [];
  const reservedUsd = charges.reduce((n, c) => n + (c.reservedUsd ?? 0), 0);
  const reported = charges.filter((c) => c.state === "provider_reported" || c.state === "settled");
  const by = (k: string) => run.outcomes.filter((o) => o.verification.verdict === k).map((o) => ({
    lead_id: o.leadId, account_id: o.accountId, name: o.name, domain: o.domain, verdict: o.verification.verdict,
    facts: o.verification.facts, remaining_gaps: o.verification.remaining_gaps, steps: o.verification.steps,
    checks: o.verification.checks.map((c) => ({ criterion_id: c.criterion_id, dimension: c.dimension, result: c.result, reason: c.reason })),
  }));
  const qualified = by("qualified"), pending = by("pending"), rejected = by("rejected");
  return {
    status: 200,
    body: {
      status: run.stopped.length ? "partial" : "completed", version: VERIFY_VERSION, plan_hash: req.approval.planHash,
      counts: { qualified: qualified.length, pending: pending.length, rejected: rejected.length },
      results: { qualified, pending, rejected },
      ...(leftOut.length ? { rejected_by_team: leftOut } : {}),
      ...(excluded.length ? { excluded_by_brain: excluded } : {}),
      spend: {
        approved_caps: b.caps,
        // ESTIMATED: the run's worst case by step; RESERVED: what the ledger held for Apify runs;
        // ACTUAL: Apify's own receipts where read (null when none was read yet).
        estimated: { apifyUsd: run.spend.apifyUsd, modelUsd: run.spend.modelUsd, modelCalls: run.spend.modelCalls },
        reserved: { apifyUsd: Math.round(reservedUsd * 1e6) / 1e6 },
        actual: { apifyUsd: reported.length ? Math.round(reported.reduce((n, c) => n + (c.usd ?? 0), 0) * 1e6) / 1e6 : null, modelUsd: null },
        leadoceanRecords: 0, firecrawlCalls: 0,
      },
      stopped: run.stopped,
      problems: run.problems,
      persistence: write,
      ...(run.cacheErrors.length ? { cache_errors: run.cacheErrors.slice(0, 5) } : {}),
    },
  };
}

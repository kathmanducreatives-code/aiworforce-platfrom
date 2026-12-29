// lead-pipeline: plan (free dry run) and run (approved) an ICP walk, or
// (strategy_plan / strategy_run) any request: GPT interprets it and the
// strategy planner chooses LeadOcean, Apify or both (_shared/leadPipeline/strategy.ts) —
// LeadOcean discovery → canonical company records → shared qualification →
// optional Apify signals → ranking → optional phone lookups → Leads tables.
//
// Off (404) unless LEAD_PIPELINE_ENABLED and the workspace is in
// LEAD_PIPELINE_WORKSPACES. Signals and phones have their own switches
// (LEAD_PIPELINE_SIGNALS_ENABLED, LEAD_PIPELINE_PHONES_ENABLED), off by default.
// Needs the HELD migrations 20261027120000_provider_connections.sql and
// 20261031120000_lead_pipeline_checkpoints.sql. Logic: _shared/leadPipeline/service.ts.
// Nothing here sends a message or places a call.

import { verifyLeadFromRows, type StoredAccountRow } from "../_shared/leadPipeline/verifyLeadRows.ts";
import type { LisaHeldForLead } from "../_shared/leadPipeline/lisaHeldEvidence.ts";
import { evidenceLevel, heldFacts, type CanonicalSignalRow } from "../_shared/signalHandoff.ts";
import { canonicalSignalById } from "../_shared/lisa/canonicalRead.ts";
import { withBuildStamp } from "../_shared/buildStamp.ts";
import { gptLogger } from "../_shared/gptProvider.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { authenticateUser, defaultAuthDeps } from "../_shared/requestAuth.ts";
import { readFlags } from "../_shared/discoveryProviders/flags.ts";
import { supabaseConnectionStore, supabaseLedger } from "../_shared/discoveryProviders/supabaseStore.ts";
import { leadOceanAdapter } from "../_shared/discoveryProviders/adapters/leadocean.ts";
import { handleLeadPipeline, handleStrategyRequest, parsePipelineRequest, parseStrategyRequest, readPipelineFlags } from "../_shared/leadPipeline/service.ts";
import { buildMissionCompilerBinding } from "../_shared/leadMissionCompilerBinding.ts";
import { MissionNeedsClarificationError } from "../_shared/leadMissionCompiler.ts";
import { gptContractGenerate } from "../_shared/missionContract/gptInterpreter.ts";
import { workspaceExclusionsOf, workspaceRulesFingerprint } from "../_shared/missionContract/brain.ts";
import { ContractInvalidError } from "../_shared/missionContract/compile.ts";
import { createStrategyAdvisorGenerateJson } from "../_shared/leadPipeline/strategyAdvisorModel.ts";
import { compileWithBrain, loadBrainPlanningContext } from "../_shared/leadPipeline/brainContext.ts";
import { planSigner } from "../_shared/leadPipeline/planToken.ts";
import { contractModeDeps } from "../_shared/leadPipeline/contractModeDeps.ts";
import { supabaseEvidenceCache } from "../_shared/leadPipeline/evidenceCache.ts";
import { discoveryWalksEnabled, supabaseWalkStore } from "../_shared/leadPipeline/discoveryWalk.ts";
import { supabaseCheckpointStore } from "../_shared/leadPipeline/checkpoint.ts";
import { loadExistingRecords, loadRejectedCompanies } from "../_shared/leadPipeline/history.ts";
import { loadCompanyExclusions } from "../_shared/companyExclusions.ts";
import { pipelineApifyInvoker } from "../_shared/leadPipeline/apifyInvoker.ts";
import { leadSourceSignalId } from "../_shared/leadPipeline/leadSignal.ts";
import { apifyHttpTransport, asyncLedgeredInvoker, supabaseRunLedger } from "../_shared/leadPipeline/apifyRuns.ts";
import { handleVerifyRequest, parseVerifyRequest } from "../_shared/leadPipeline/verifyService.ts";
import type { VerifyLead, VerifySelection } from "../_shared/leadPipeline/verifyExisting.ts";
import type { PipelineRow } from "../_shared/leadPipeline/projection.ts";
import { persistRows, persistVerification, supabaseLeadStore, supabaseVerificationStore } from "../_shared/leadPipeline/persistRows.ts";
import { atomicWritesEnabled, atomicWritesReady } from "../_shared/pipelineStore.ts";
import type { StrategyDeps } from "../_shared/leadPipeline/service.ts";
import { modelGrounder } from "../_shared/leadPipeline/businessModelCheck.ts";
import { createGptStrategistGenerateJson } from "../_shared/gptStrategistModel.ts";
import { routeModel } from "../_shared/gptModelRouter.ts";
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";

/** The canonical signal columns the handoff needs (workforceIntelligence.ts reads the same). */
const SIGNAL_ROW_COLUMNS = "id, workspace_id, signal_type, signal_category, origin, subject_type, subject_key, account_id, occurred_at, occurred_at_basis, observed_at, verification_status, confidence, provider, source_url, lifecycle_status, dedupe_key, normalized_value";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

// Idempotent per company (leadPipeline/persistRows.ts). With the held migration
// 20261108120000 applied AND LEAD_PIPELINE_PERSIST_TX=enabled, each row is one transaction.
// With M-1 applied AND LEAD_PIPELINE_ATOMIC_WRITES=enabled, every update of an existing account or
// lead goes through pipeline_patch (per key, version-checked); the transactional RPC is then unused.
async function persist(admin: SupabaseClient, rows: PipelineRow[], transactional: boolean, atomic: boolean) {
  return await persistRows(supabaseLeadStore(admin, { transactional, atomic }), rows);
}
/**
 * The selected leads of THIS workspace, with their accounts (service role; called only after the
 * membership check). Two scoped reads, never a join across workspaces.
 */
async function loadVerifyLeads(admin: SupabaseClient, ws: string, sel: VerifySelection): Promise<VerifyLead[]> {
  const cols = "id, account_id, contact_id, status, plan_id, lead_type, raw, created_at, signal_id";
  let q = admin.from("lead_candidates").select(cols).eq("workspace_id", ws).eq("lead_type", "lead_pipeline");
  if (sel.kind === "lead_ids") q = q.in("id", sel.ids);
  else if (sel.kind === "account_ids") q = q.in("account_id", sel.ids);
  else if (sel.kind === "plan") {
    q = q.or(`plan_id.eq.${sel.planId},raw->agentory_pipeline->>plan_id.eq.${sel.planId}`);
    // A BATCH of one discovery: only leads still awaiting a verdict, oldest first; the service
    // (pickVerificationBatch) then drops any with a fresh verification and takes the batch.
    if (sel.batch) q = q.eq("raw->agentory_pipeline->statuses->>qualification", "pending");
  }
  else q = q.eq("status", "new").eq("raw->agentory_pipeline->statuses->>qualification", "pending");
  const batched = sel.kind === "plan" && !!sel.batch;
  const { data, error } = await q.order("created_at", { ascending: batched }).limit(sel.kind === "pending_batch" ? 100 : batched ? VERIFY_BATCH_SCAN : 26);
  if (error) throw new Error(`leads read: ${error.message}`);
  const rows = (data ?? []) as { id: string; account_id: string | null; contact_id: string | null; status: string; plan_id: string | null; lead_type: string | null; raw: Record<string, unknown> | null; signal_id?: string | null }[];
  // A pending batch: the newest first; the service (pickPendingBatch) drops rejected companies, then takes one discovery's batch.
  const accountIds = [...new Set(rows.map((r) => r.account_id).filter((x): x is string => !!x))];
  const { data: accs, error: aerr } = accountIds.length
    ? await admin.from("accounts").select("id, name, domain, linkedin_url, industry, employee_count, location, raw").eq("workspace_id", ws).in("id", accountIds)
    : { data: [], error: null };
  if (aerr) throw new Error(`accounts read: ${aerr.message}`);
  const byId = new Map(((accs ?? []) as Record<string, unknown>[]).map((a) => [String(a.id), a]));
  const lisaFor = await lisaHeldForLeads(admin, ws, rows);
  return rows.map((r) => verifyLeadFromRows(r, r.account_id ? byId.get(r.account_id) as StoredAccountRow | undefined : undefined, lisaFor.get(r.id) ?? null))
    .filter((x): x is VerifyLead => !!x);
}
/** A batch looks at most this many of one discovery's pending leads (Priority 4 adds a cursor). */
const VERIFY_BATCH_SCAN = 500;

/**
 * LISA V2.2: the grounded facts of the signal each lead came from (the signal the lead names, else its
 * discovery plan's source signal), resolved to the event's canonical row. Read-only; a failed read
 * means no reuse (ATLAS researches as before), never an error.
 */
async function lisaHeldForLeads(admin: SupabaseClient, ws: string,
  rows: { id: string; plan_id: string | null; signal_id?: string | null; raw?: Record<string, unknown> | null }[]): Promise<Map<string, LisaHeldForLead>> {
  const out = new Map<string, LisaHeldForLead>();
  try {
    const planIds = [...new Set(rows.filter((r) => !leadSourceSignalId(r) && r.plan_id).map((r) => r.plan_id!))];
    const { data: plans } = planIds.length
      ? await admin.from("task_plans").select("id, plan").eq("workspace_id", ws).in("id", planIds)
      : { data: [] };
    const planSignal = new Map(((plans ?? []) as { id: string; plan: { lead_pipeline?: { source_signal?: { id?: string } } } | null }[])
      .map((p) => [p.id, p.plan?.lead_pipeline?.source_signal?.id ?? null]));
    const cache = new Map<string, LisaHeldForLead | null>();
    for (const r of rows) {
      const sid = leadSourceSignalId(r) ?? (r.plan_id ? planSignal.get(r.plan_id) ?? null : null);
      if (!sid) continue;
      if (!cache.has(sid)) {
        const row = await canonicalSignalById<CanonicalSignalRow>(admin as never, ws, sid, SIGNAL_ROW_COLUMNS);
        const held = row ? heldFacts(row) : null;
        cache.set(sid, row && held ? { signal_id: row.id, held, contradicted: evidenceLevel(row) === "contradicted" } : null);
      }
      const v = cache.get(sid);
      if (v) out.set(r.id, v);
    }
  } catch { /* no reuse */ }
  return out;
}

// Every response (an unauthenticated OPTIONS too) names the build: x-agentory-build.
Deno.serve(withBuildStamp(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const env = (k: string) => Deno.env.get(k);
  const flags = readPipelineFlags(env);
  if (!flags.enabled) return json({ error: "disabled" }, 404);
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);
  const auth = await authenticateUser(req, defaultAuthDeps);
  if (!auth.ok) return json({ error: auth.error }, auth.status);
  let body: Record<string, unknown> = {};
  try { body = await req.json(); } catch { return json({ error: "invalid body" }, 400); }
  // VERIFY EXISTING LEADS (verifyService.ts): verify_plan / verify_run.
  const verifyReq = parseVerifyRequest(body);
  const strategyReq = verifyReq ? null : parseStrategyRequest(body);
  // MISSION CONTRACT v4: opt-in per deployment (TEST only until it passes its release gates).
  const contractMode = (env("AGENTORY_MISSION_CONTRACT_V4") ?? "").trim().toLowerCase() === "enabled";
  const parsed = strategyReq || verifyReq ? null : parsePipelineRequest(body);
  if (!parsed && !strategyReq && !verifyReq) return json({ error: "invalid request" }, 400);
  const workspaceId = (verifyReq ?? strategyReq ?? parsed)!.workspaceId;
  const admin = createClient(env("SUPABASE_URL")!, env("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  // ATOMIC WRITES FAIL CLOSED (M0): with LEAD_PIPELINE_ATOMIC_WRITES=enabled but M-1 absent, refuse
  // before any provider call instead of failing on the first write after a purchase.
  if (atomicWritesEnabled(env)) {
    const ready = await atomicWritesReady(admin);
    if (!ready.ok) {
      console.error("[lead-pipeline] atomic writes enabled but unavailable", ready.reason);
      return json({ error: "atomic_writes_unavailable", detail: "Account writes are configured for the shared pipeline store, which is not installed. Nothing was run." }, 503);
    }
  }
  const f = (u: string, i: RequestInit) => fetch(u, i);
  // WORKSPACE-SCOPED APIFY (2026-12-10): discovery uses the workspace's OWN key from its Vault-backed
  // connection, exactly like verification below. APIFY_API_TOKEN is no longer read by this function.
  const runWaitMs = Number(env("LEAD_PIPELINE_RUN_WAIT_MS") ?? "") || 90_000;
  const syncRuns = (env("LEAD_PIPELINE_SYNC_RUNS") ?? "").trim().toLowerCase() === "enabled";
  const deps = {
    userId: auth.userId, flags, discoveryFlags: readFlags(env),
    store: supabaseConnectionStore(admin), ledger: supabaseLedger(admin, workspaceId), checkpoints: supabaseCheckpointStore(admin),
    loadExisting: (ws: string) => loadExistingRecords(admin, ws, new Date()),
    // A company a person marked "Not a fit" is never bought or offered again until someone says "Good fit".
    teamRejections: (ws: string) => loadRejectedCompanies(admin, ws, new Date()),
    // The Company Brain's mandatory exclusions, by the same rule ORION and outreach use.
    companyExclusions: (ws: string) => loadCompanyExclusions(admin as never, ws, new Date()),
    leadoceanFor: (apiKey: string) => { const d = { apiKey, fetch: f }; return { adapter: leadOceanAdapter(d), deps: d }; },
    // The key and the ledger are bound to the SAME workspace the service authorised.
    // V5 PHASE C: asynchronous runs — start, record the run id on its reservation, poll, read
    // Apify's receipt. LEAD_PIPELINE_SYNC_RUNS=enabled restores run-sync for one release (rollback).
    apifyFor: (apiKey: string, ws: string) => ({
      apify: pipelineApifyInvoker({ token: apiKey, fetch: f }),
      apifyRuns: syncRuns ? null : { transport: apifyHttpTransport({ token: apiKey, fetch: f }), ledger: supabaseRunLedger(admin, ws, supabaseLedger(admin, ws)), deadlineMs: runWaitMs },
    }),
    persist: (rows: PipelineRow[]) => persist(admin, rows, (env("LEAD_PIPELINE_PERSIST_TX") ?? "").trim().toLowerCase() === "enabled", atomicWritesEnabled(env)),
    // Off unless DISCOVERY_EVIDENCE_CACHE_ENABLED and the held cache migration is applied.
    evidenceCache: ["1", "true", "yes", "on"].includes((env("DISCOVERY_EVIDENCE_CACHE_ENABLED") ?? "").trim().toLowerCase()) ? supabaseEvidenceCache(admin) : null,
  };
  // MISSION CONTRACT v4: the shared wiring (contractModeDeps.ts) the offline acceptance runs too.
  // D1 · EVERY lead-pipeline model call leaves a priced trace. These calls are not in
  // lead_model_calls (and so not under MODEL_SPEND_CEILING_USD); without a logger gptStructured
  // printed nothing, so a hand-off's model spend could not be measured at all. Log only: one JSON
  // line per call (`gpt_call_telemetry` with estimated_cost_usd), no behaviour change.
  const gptLog = gptLogger("lead-pipeline");
  const contract = contractModeDeps(admin, gptContractGenerate({ log: gptLog }));
  // GPT reads the request (the mission compiler); no deterministic fallback stands in for it.
  const interpretRequest: StrategyDeps["interpret"] = contractMode ? contract.interpret! : async (query, ws, requestedCount) => {
    // The workspace's own Company Brain as context (read-only, this workspace only,
    // after the membership check in handleStrategyRequest): same path as the chat agent.
    const brain = await loadBrainPlanningContext(admin as never, ws);
    const binding = buildMissionCompilerBinding({ workspaceId: ws });
    const proposal = await binding.proposeMission!({ originalUserQuery: query, requestedCount, companyBrain: brain.context });
    if (!proposal) return { error: binding.lastModelFailure()?.code ?? "the model returned no usable interpretation" };
    let c: ReturnType<typeof compileWithBrain>;
    try {
      c = compileWithBrain({ query, proposal, requestedCount, brain });
    } catch (e) {
      // A genuine ambiguity is a question for the user (422), never a server failure.
      if (e instanceof MissionNeedsClarificationError) {
        return { error: "needs_clarification", clarification: { questions: e.questions, message: (e as { userMessage?: string }).userMessage ?? e.message } };
      }
      throw e;
    }
    return {
      mission: c.mission, brain: { status: brain.status, fields: brain.fields, applied: c.brainApplied, rejected: c.brainRejected },
      // LEGACY EXCLUSION GAP (2026-11-28): the workspace's industry exclusions — profile and
      // approved memory — apply here too (service.ts, resolveWorkspaceExclusions).
      workspaceExclusions: workspaceExclusionsOf(brain.contractInput),
      // Signed into the approval token: a run rebuilds exactly this, with no model call.
      replay: { proposal, brain: { status: brain.status, fields: brain.fields, context: brain.context, exclusions: workspaceExclusionsOf(brain.contractInput),
        fingerprint: await workspaceRulesFingerprint(brain.contractInput ?? null, { workspaceId: ws }) } },
    };
  };
  // A run: the signed proposal and Brain context, compiled again (deterministic, no model call).
  const recompileRequest: NonNullable<StrategyDeps["recompile"]> = contractMode ? contract.recompile! : (query, requestedCount, replay) => {
    const brain = { status: replay.brain.status as never, fields: replay.brain.fields, context: replay.brain.context as never };
    const c = compileWithBrain({ query, proposal: replay.proposal, requestedCount, brain });
    return Promise.resolve({ mission: c.mission, brain: { status: brain.status, fields: brain.fields, applied: c.brainApplied, rejected: c.brainRejected },
      workspaceExclusions: workspaceExclusionsOf(replay.brain.exclusions as never) });
  };
  const groundingFor = (query: string) => modelGrounder(createGptStrategistGenerateJson({ log: gptLog }, (() => { const route = routeModel("grounded_evidence_evaluation");
    return { model: route.model, reasoningEffort: route.reasoning_effort, tier: route.tier, purpose: route.stage, reason: route.reason }; })()), query);
  try {
    if (verifyReq) {
      const r = await handleVerifyRequest(verifyReq, {
        userId: auth.userId, flags: { ...flags, verify: ["1", "true", "yes", "on", "enabled"].includes((env("LEAD_PIPELINE_VERIFY_ENABLED") ?? "").trim().toLowerCase()) },
        store: deps.store,
        loadLeads: (ws, sel) => loadVerifyLeads(admin, ws, sel),
        teamRejections: deps.teamRejections,
        companyExclusions: deps.companyExclusions,
        loadDiscovery: async (ws, planId) => {
          const { data, error } = await admin.from("task_plans").select("user_instruction, created_at").eq("workspace_id", ws).eq("id", planId).maybeSingle();
          if (error || !data) return null;
          const d = data as { user_instruction: string | null; created_at: string | null };
          return d.user_instruction ? { instruction: d.user_instruction, createdAt: d.created_at } : null;
        },
        interpret: interpretRequest, recompile: recompileRequest, brainFingerprint: contract.brainFingerprint,
        signer: await planSigner(env("SUPABASE_SERVICE_ROLE_KEY") ?? ""),
        // THE WORKSPACE'S OWN APIFY KEY (from its Vault-backed connection), asynchronous runs with
        // recorded run ids, every run reserved in the usage ledger first and capped at the approval.
        apifyFor: (apiKey, scope) => asyncLedgeredInvoker(apifyHttpTransport({ token: apiKey, fetch: f }), supabaseRunLedger(admin, scope.workspaceId, supabaseLedger(admin, scope.workspaceId)), scope,
          { deadlineMs: runWaitMs }),
        groundFor: groundingFor,
        evidenceCache: deps.evidenceCache,
        writeVerification: (ws, leads, outcomes) => persistVerification(supabaseVerificationStore(admin, { atomic: atomicWritesEnabled(env) }), ws, leads, outcomes),
      });
      return json(r.body, r.status);
    }
    if (strategyReq) {
      const r = await handleStrategyRequest(strategyReq, {
        ...deps,
        // Business-model verification: the production engine's grounded classifier, routed
        // like every other stage. Off unless LEAD_PIPELINE_BUSINESS_MODEL_CHECK=enabled.
        groundBusinessModel: (env("LEAD_PIPELINE_BUSINESS_MODEL_CHECK") ?? "").trim().toLowerCase() === "enabled"
          ? groundingFor(strategyReq.query)
          : null,
        // GPT reads the request (the mission compiler); no deterministic fallback stands in for it.
        interpret: interpretRequest,
        recompile: recompileRequest,
        // Approval tokens are MAC'd with a key derived from the service-role key (no new secret).
        signer: await planSigner(env("SUPABASE_SERVICE_ROLE_KEY") ?? ""),
        advisor: createStrategyAdvisorGenerateJson({ log: gptLog }),
        // G4: the workspace's Brain rules now, for a run to compare with what its approval assumed.
        brainFingerprint: contract.brainFingerprint,
        // The run's Workbench plan: one task_plans row in THIS workspace (the same shape
        // continue-workflow writes). Its id is what the saved leads carry.
        // SIGNAL HANDOFF: the canonical row, read in THIS workspace only (after the membership check).
        // V2.2: a duplicate of a stored event resolves to the event's representative (one qualification per event).
        loadSignal: async (ws, id) => (await canonicalSignalById(admin as never, ws, id, SIGNAL_ROW_COLUMNS)) as never,
        // SCALABLE DISCOVERY: walk continuation and cancellation on the run plans' JSON. Off unless
        // LEAD_PIPELINE_DISCOVERY_WALKS is set (the frontend does not yet read walk responses).
        walks: discoveryWalksEnabled(env) ? supabaseWalkStore(admin) : null,
        // LISA Fixture Lab and any other synthetic-only workspace: plans yes, provider runs never.
        syntheticOnlyWorkspaces: new Set([...(env("LISA_FIXTURE_WORKSPACES") ?? "").split(","), ...(env("ATLAS_SYNTHETIC_ONLY_WORKSPACES") ?? "").split(",")]
          .map((x) => x.trim().toLowerCase()).filter(Boolean)),
        recordRunPlan: async (p) => {
          const { data, error } = await admin.from("task_plans").insert({
            workspace_id: p.workspaceId, user_id: p.userId, created_by: p.userId,
            user_instruction: p.query, goal: p.query, plan_summary: `Lead discovery: ${p.summary}`,
            status: p.status, current_step: 0, steps: [],
            plan: { lead_pipeline: { plan_hash: p.planHash, ...(p.signal ? { source_signal: p.signal } : {}) } }, completed_at: new Date().toISOString(),
          }).select("id").single();
          if (error) throw new Error(`task_plans insert: ${error.message}`);
          return (data as { id: string }).id;
        },
      });
      return json(r.body, r.status);
    }
    const r = await handleLeadPipeline(parsed!, deps);
    return json(r.body, r.status);
  } catch (e) {
    // An invalid contract is a request we cannot run, not a server fault: say why (422).
    if (e instanceof ContractInvalidError) return json({ status: "not_approvable", error: e.message }, 422);
    console.error("[lead-pipeline] failed", { name: (e as Error)?.name });
    return json({ error: "lead pipeline failed" }, 500);
  }
}));

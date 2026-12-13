// M0 · safe shared account storage and commercial-assessment primitives (migration M-1), against a
// REAL Postgres and a REAL PostgREST through the production modules (pipelineStore.ts,
// persistRows.ts, commercial/assessmentStore.ts). Architecture rev 3 §7.4: CC1–CC14, plus budget,
// crash-recovery and data-preservation checks. CC13 (the static writer check) is offline:
// tests/edge-functions/_shared/pipelineStoreOwnership.test.ts.
//
// Real concurrency, not simulated: where an interleaving matters, a separate SQL connection holds
// the row lock while the writers are sent through PostgREST, so they really queue on the lock and
// run in whatever order Postgres releases them.
import { assert, assertEquals, assertNotEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { atomicWritesReady, patchWithRetry, PIPELINE_COLUMN_OWNERS, PIPELINE_KEY_OWNERS, PipelineOwnershipError, supabasePipelineStore, type PipelineStore } from "../../supabase/functions/_shared/pipelineStore.ts";
import { persistRows, persistVerification, supabaseLeadStore, supabaseVerificationStore } from "../../supabase/functions/_shared/leadPipeline/persistRows.ts";
import { assessmentState, contextHash, ModelCallError, runAssessment, supabaseAssessmentStore, type RunDeps } from "../../supabase/functions/_shared/commercial/assessmentStore.ts";
import { mintJwt, REST_URL, seedWorkspace, serviceClient, sql, uuid } from "./lib/harness.ts";

const opts = { sanitizeResources: false, sanitizeOps: false };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ── fixtures ────────────────────────────────────────────────────────────────────────────────────

/** A Northwind-like account as ATLAS left it on Brain TEST: 13 attribution keys, plus non-pipeline raw. */
const ATTRIBUTION = {
  version: "pipeline-attribution-1", icp: "icp-1", statuses: { qualification: "pending", outreachReadiness: "blocked" },
  qualification: { eligibility: "pending", checks: [] }, canonical_record: { id: "cr-1" },
  rank: { score: 42, lane: "core", explanation: "x", factors: {} }, signals: [{ id: "s1", type: "hiring" }],
  outreach_blockers: ["no_contact"], provenance: { providers: ["leadocean"] }, company_ids: { leadocean: "lo-1" },
  contact_verification: null, business_model: null, plan_id: "plan-1",
};
const facts = (over: Record<string, unknown> = {}) => ({
  headquarters: { value: null, status: "unknown", source: null }, industry: { value: null, status: "unknown", source: null },
  employee_count: { value: 120, status: "provider_reported", source: "leadocean" }, ...over,
});

async function seedAccount(ws: string, over: { name?: string; domain?: string | null; ap?: Record<string, unknown>; rawExtra?: Record<string, unknown> } = {}): Promise<string> {
  const id = uuid();
  const raw = { ...(over.rawExtra ?? { memory_note: "kept", legacy: { a: 1 } }), agentory_pipeline: over.ap ?? { ...ATTRIBUTION, company_facts: facts() } };
  await sql`insert into public.accounts (id, workspace_id, name, domain, location, industry, employee_count, raw)
    values (${id}, ${ws}, ${over.name ?? `Acme ${id.slice(0, 6)}`}, ${over.domain === undefined ? `acme-${id.slice(0, 6)}.io` : over.domain},
            'Ohio, US', 'Logistics', '120', ${sql.json(raw as never)})`;
  return id;
}
async function seedLead(ws: string, accountId: string, ap: Record<string, unknown> = { ...ATTRIBUTION }): Promise<string> {
  const id = uuid();
  await sql`insert into public.lead_candidates (id, workspace_id, account_id, lead_type, status, raw)
    values (${id}, ${ws}, ${accountId}, 'lead_pipeline', 'new', ${sql.json({ agentory_pipeline: ap, ui_note: "kept" } as never)})`;
  return id;
}
type Row = { raw: Record<string, unknown>; pipeline_versions: Record<string, number>; [c: string]: unknown };
const accountRow = async (id: string): Promise<Row> => (await sql`select raw, pipeline_versions, location, industry, domain, name, employee_count from public.accounts where id = ${id}`)[0] as Row;
const leadRow = async (id: string): Promise<Row> => (await sql`select raw, pipeline_versions, status, reason from public.lead_candidates where id = ${id}`)[0] as Row;
const ap = (row: { raw: Record<string, unknown> }) => row.raw.agentory_pipeline as Record<string, unknown>;

/** Holds the row lock on `table`/`id` while `during` sends writers that must queue behind it. */
async function underRowLock(table: "accounts" | "lead_candidates", id: string, during: () => Promise<unknown>[]): Promise<unknown[]> {
  let pending: Promise<unknown>[] = [];
  await sql.begin(async (tx) => {
    await tx.unsafe(`select 1 from public.${table} where id = $1 for update`, [id]);
    pending = during();
    await sleep(300);                         // the writers are now waiting on the lock
  });
  return await Promise.all(pending);
}

function verification(over: { headquarters?: Record<string, unknown>; industry?: Record<string, unknown>; verdict?: string } = {}) {
  const now = new Date().toISOString();
  return {
    version: "verify-existing-1", verified_at: now, plan_hash: "p", criteria_hash: "c", record: null, website: null,
    facts: {
      headquarters: { value: null, country: null, status: "unknown", source: null, observed_at: null, ...(over.headquarters ?? {}) },
      industry: { value: null, provider_value: null, status: "unknown", source: null, observed_at: null, reason: "", ...(over.industry ?? {}) },
      employee_count: { value: 120, status: "provider_reported", source: "leadocean" },
    },
    eligibility: over.verdict === "rejected" ? "ineligible" : "pending", verdict: over.verdict ?? "pending",
    checks: [], remaining_gaps: [{ criterion_id: "size", dimension: "company_size", reason: "size not verified" }], steps: [],
  } as never;
}
function verifyLead(leadId: string, accountId: string, leadRaw: Record<string, unknown>, accountRaw: Record<string, unknown>) {
  return { leadId, accountId, contactId: null, status: "new", planId: null, leadType: "lead_pipeline", name: null, domain: null, linkedinUrl: null,
    providerIndustry: null, providerEmployees: null, providerLocation: null, leadRaw, accountRaw } as never;
}
function pipelineRow(ws: string, name: string, domain: string, apOver: Record<string, unknown> = {}) {
  const attribution = { ...ATTRIBUTION, ...apOver };
  return {
    existingLeadId: null,
    account: { workspace_id: ws, name, domain, website_url: `https://${domain}`, linkedin_url: null, location: "Ohio, US", industry: "Logistics",
      employee_count: "120", source: "lead_pipeline:leadocean", raw: { agentory_pipeline: { ...attribution, company_facts: facts() } } },
    contact: null,
    lead_candidate: { workspace_id: ws, lead_type: "lead_pipeline", status: "new", fit_score: 42, priority: null, reason: "x", next_action: null,
      raw: { agentory_pipeline: attribution } },
  } as never;
}

async function as(role: "authenticated" | "anon", sub?: string): Promise<SupabaseClient> {
  const jwt = await mintJwt(role, sub);
  const gatewayFetch: typeof fetch = (input, init) => fetch((typeof input === "string" ? input : input instanceof URL ? input.href : input.url).replace(`${REST_URL}/rest/v1`, REST_URL), init);
  return createClient(REST_URL, jwt, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: `Bearer ${jwt}` }, fetch: gatewayFetch } });
}

// Assessment fixtures
const RESERVE = 0.02;
const budget = (line = `line-${uuid().slice(0, 8)}`, cap = 1) => ({ line_id: line, line_cap_usd: cap, workspace_ceiling_usd: null, period_days: 30 });
const CALL = { model: "terra", role: "commercial_assessment", provider_id: "openai", prompt_version: "test-prompt-0", schema_version: "test-schema-0", input_summary: { brain_slice_hash: "b1" } };
async function hashOf(evidence = "e1", brain = "b1") {
  return await contextHash({ brain_slice_hash: brain, evidence_fingerprint: evidence, signal_fingerprint: "s1",
    eligibility: { status: "eligible", pending_on: [], basis: "proven" }, user_decision: "none", evaluator_version: "test-criteria-0",
    prompt_version: "test-prompt-0", schema_version: "test-schema-0", model: "terra", model_params: { reasoning_effort: "low", max_output_tokens: 1200 } });
}
async function deps(over: Partial<RunDeps> & { onCall?: () => Promise<void> } = {}): Promise<RunDeps & { calls: number }> {
  const d = {
    calls: 0,
    store: supabaseAssessmentStore(await serviceClient()),
    worker: `w-${uuid().slice(0, 8)}`, leaseSeconds: 60, reserveUsd: RESERVE, budget: budget(), call: CALL,
    async callModel() { d.calls++; if (over.onCall) await over.onCall(); return { response: { recommendation: "pursue", reasons: [{ text: "hiring", evidence_ids: ["ev1"] }] }, usage: { input_tokens: 4000, output_tokens: 600 } }; },
    price: () => 0.0152,
    validate: (r: unknown) => ({ ok: true as const, result: r, expiresAt: null }),
    ...over,
  };
  return d as never;
}
const ledger = async (ws: string) => await sql`select status, failure_code, estimated_cost_usd::float as cost, metadata->>'cost_basis' as basis, attempt_number
  from public.lead_execution_calls where workspace_id = ${ws} and stage = 'commercial_assessment' order by started_at, attempt_number`;
const assessments = async (ws: string) => await sql`select id, context_hash, status, attempts, result, superseded_by, failure_reason, pending_response
  from public.commercial_assessments where workspace_id = ${ws} order by created_at`;

// ── the bug, demonstrated (controls) ────────────────────────────────────────────────────────────

Deno.test("control: the legacy read-merge-write loses an update; the atomic writer does not", opts, async () => {
  const db = await serviceClient();
  const ws = await seedWorkspace();
  const acc = await seedAccount(ws);
  // Two legacy writers read the same snapshot, then write: the second erases the first.
  const snap = (await accountRow(acc)).raw;
  await db.from("accounts").update({ raw: { ...snap, agentory_pipeline: { ...ap({ raw: snap }), user_decision: { state: "rejected" } } } }).eq("id", acc);
  await db.from("accounts").update({ raw: { ...snap, agentory_pipeline: { ...ap({ raw: snap }), commercial_assessment_ref: { id: "x" } } } }).eq("id", acc);
  assertEquals(ap(await accountRow(acc)).user_decision, undefined, "legacy: the first write was lost");

  const acc2 = await seedAccount(ws);
  const store = supabasePipelineStore(db);
  await store.patch("accounts", ws, acc2, { owner: "user_decision", set: { user_decision: { state: "rejected" } } });
  await store.patch("accounts", ws, acc2, { owner: "commercial_assessment", set: { commercial_assessment_ref: { id: "x" } } });
  const after = ap(await accountRow(acc2));
  assertEquals(after.user_decision, { state: "rejected" });
  assertEquals(after.commercial_assessment_ref, { id: "x" });
});

// ── CC1 ─────────────────────────────────────────────────────────────────────────────────────────

Deno.test("CC1: ATLAS verification facts, an ORION assessment completion and a user decision on one account at once — all land, nothing else changes", opts, async () => {
  const db = await serviceClient();
  const ws = await seedWorkspace();
  const acc = await seedAccount(ws);
  const before = await accountRow(acc);
  const store = supabasePipelineStore(db);
  const astore = supabaseAssessmentStore(db);
  const h = await hashOf();
  const c = await astore.claim({ workspaceId: ws, accountId: acc, contextHash: h, worker: "orion-1", leaseSeconds: 60, reserveUsd: RESERVE, budget: budget(), call: CALL });
  assertEquals(c.outcome, "call");
  if (c.outcome !== "call") return;
  await astore.recordResponse({ workspaceId: ws, callId: c.call_id, worker: "orion-1", response: { r: 1 }, costUsd: 0.01, usage: {} });

  await underRowLock("accounts", acc, () => [
    patchWithRetry(store, "accounts", ws, acc, { owner: "atlas_verification", reads: ["company_facts"],
      compute: (s) => ({ set: { company_facts: { ...(s.ap.company_facts as Record<string, unknown>), headquarters: { value: "Columbus, OH", status: "verified", source: "record" } } } }) }),
    astore.complete({ workspaceId: ws, assessmentId: c.assessment_id, worker: "orion-1", outcome: "current", result: { r: 1 } }),
    store.patch("accounts", ws, acc, { owner: "user_decision", set: { user_decision: { state: "pursue", by: "u1" } } }),
  ]);
  const after = await accountRow(acc);
  const a = ap(after);
  assertEquals((a.company_facts as Record<string, { value: unknown }>).headquarters.value, "Columbus, OH");
  assertEquals((a.commercial_assessment_ref as { id: string }).id, c.assessment_id);
  assertEquals(a.user_decision, { state: "pursue", by: "u1" });
  for (const k of Object.keys(ATTRIBUTION)) assertEquals(a[k], ap(before)[k], `untouched key ${k}`);
  assertEquals(after.raw.memory_note, "kept");
  assertEquals(after.raw.legacy, { a: 1 });
  assertEquals(after.pipeline_versions.company_facts, (before.pipeline_versions.company_facts ?? 0) + 1);
  assertEquals(after.pipeline_versions.commercial_assessment_ref, 1);
  assertEquals(after.pipeline_versions.user_decision, 1);
  assertEquals(after.pipeline_versions.rank, before.pipeline_versions.rank, "an untouched key keeps its version");
});

Deno.test("CC1: eight concurrent fact merges through patchWithRetry — every fact survives (re-read and recompute, never blind merge)", opts, async () => {
  const db = await serviceClient();
  const ws = await seedWorkspace();
  const acc = await seedAccount(ws);
  const store = supabasePipelineStore(db);
  const results = await Promise.all(Array.from({ length: 8 }, (_, i) => patchWithRetry(store, "accounts", ws, acc, {
    owner: "atlas_verification", reads: ["company_facts"], maxAttempts: 12,
    compute: (s) => ({ set: { company_facts: { ...(s.ap.company_facts as Record<string, unknown>), [`f${i}`]: { value: i, status: "verified" } } } }),
  })));
  assert(results.every((r) => r.ok), JSON.stringify(results));
  const f = ap(await accountRow(acc)).company_facts as Record<string, unknown>;
  for (let i = 0; i < 8; i++) assert(`f${i}` in f, `fact f${i} survived`);
  assert("employee_count" in f, "the original fact survived");
});

// ── CC2 / CC3 ───────────────────────────────────────────────────────────────────────────────────

Deno.test("CC2: persistVerification from a snapshot taken BEFORE an assessment ref and a user decision were written — both survive", opts, async () => {
  const db = await serviceClient();
  const ws = await seedWorkspace();
  const acc = await seedAccount(ws);
  const lead = await seedLead(ws, acc);
  const snapAcc = (await accountRow(acc)).raw;
  const snapLead = (await leadRow(lead)).raw;
  const store = supabasePipelineStore(db);
  await store.patch("accounts", ws, acc, { owner: "commercial_assessment", set: { commercial_assessment_ref: { id: "ca-1", context_hash: "h" } } });
  await store.patch("lead_candidates", ws, lead, { owner: "user_decision", set: { user_decision: { state: "pursue" } } });

  const v = verification({ headquarters: { value: "Columbus, OH", country: "US", status: "verified" } });
  const r = await persistVerification(supabaseVerificationStore(db, { atomic: true }), ws, [verifyLead(lead, acc, snapLead, snapAcc)], [{ leadId: lead, accountId: acc, name: null, domain: null, verification: v } as never]);
  assertEquals(r.updated, 1, JSON.stringify(r));
  const a = await accountRow(acc);
  const l = await leadRow(lead);
  assertEquals(ap(a).commercial_assessment_ref, { id: "ca-1", context_hash: "h" }, "account key written after the snapshot survives");
  assertEquals(ap(l).user_decision, { state: "pursue" }, "lead key written after the snapshot survives");
  assertEquals((ap(a).company_facts as Record<string, { value: unknown }>).headquarters.value, "Columbus, OH");
  assertEquals(a.location, "Columbus, OH", "headquarters proven by the record → account location");
  assert(ap(l).company_verification, "verification written");
  assertEquals(l.status, "new", "pending verdict keeps a pipeline-owned status");
  assertEquals(l.raw.ui_note, "kept");

  // Control: the legacy store erases the key written after the snapshot.
  const acc2 = await seedAccount(ws); const lead2 = await seedLead(ws, acc2);
  const s2a = (await accountRow(acc2)).raw; const s2l = (await leadRow(lead2)).raw;
  await store.patch("accounts", ws, acc2, { owner: "commercial_assessment", set: { commercial_assessment_ref: { id: "ca-2" } } });
  await persistVerification(supabaseVerificationStore(db), ws, [verifyLead(lead2, acc2, s2l, s2a)], [{ leadId: lead2, accountId: acc2, name: null, domain: null, verification: v } as never]);
  assertEquals(ap(await accountRow(acc2)).commercial_assessment_ref, undefined, "legacy: lost (the defect M-1 fixes)");
});

Deno.test("CC3: two leads at one account verified in the same run — both readings merge into the account's facts", opts, async () => {
  const db = await serviceClient();
  const ws = await seedWorkspace();
  const acc = await seedAccount(ws);
  const a1 = await seedLead(ws, acc); const a2 = await seedLead(ws, acc);
  const snapAcc = (await accountRow(acc)).raw;
  const v1 = verification({ headquarters: { value: "Columbus, OH", country: "US", status: "verified" } });
  const v2 = verification({ industry: { value: "Freight", status: "source_backed" } });
  const leads = [verifyLead(a1, acc, (await leadRow(a1)).raw, snapAcc), verifyLead(a2, acc, (await leadRow(a2)).raw, snapAcc)];
  const before = await accountRow(acc);
  const r = await persistVerification(supabaseVerificationStore(db, { atomic: true }), ws, leads, [
    { leadId: a1, accountId: acc, name: null, domain: null, verification: v1 } as never,
    { leadId: a2, accountId: acc, name: null, domain: null, verification: v2 } as never,
  ]);
  assertEquals(r.updated, 2);
  const after = await accountRow(acc);
  const f = ap(after).company_facts as Record<string, { value: unknown; status: string }>;
  assertEquals(f.headquarters.value, "Columbus, OH", "lead 1's reading survives lead 2's write from the same snapshot");
  assertEquals(f.industry.value, "Freight");
  assertEquals(after.location, "Columbus, OH");
  assertEquals(after.industry, "Freight");
  assertEquals(after.pipeline_versions.company_facts, (before.pipeline_versions.company_facts ?? 0) + 2);
  for (const k of Object.keys(ATTRIBUTION)) assertEquals(ap(after)[k], ap(before)[k]);
});

// ── CC4 / CC5 ───────────────────────────────────────────────────────────────────────────────────

Deno.test("CC4: a discovery update and a verification of the same account and lead at once — attribution and evidence both land", opts, async () => {
  const db = await serviceClient();
  const ws = await seedWorkspace();
  const domain = `acme-${uuid().slice(0, 6)}.io`;
  const acc = await seedAccount(ws, { name: `Acme ${domain}`, domain });
  const lead = await seedLead(ws, acc);
  const snapAcc = (await accountRow(acc)).raw; const snapLead = (await leadRow(lead)).raw;
  const v = verification({ headquarters: { value: "Columbus, OH", country: "US", status: "verified" } });
  const row = pipelineRow(ws, `Acme ${domain}`, domain, { rank: { score: 77, lane: "core", explanation: "new", factors: {} }, signals: [{ id: "s2", type: "hiring" }] });
  await underRowLock("accounts", acc, () => [
    persistRows(supabaseLeadStore(db, { atomic: true }), [row]),
    persistVerification(supabaseVerificationStore(db, { atomic: true }), ws, [verifyLead(lead, acc, snapLead, snapAcc)], [{ leadId: lead, accountId: acc, name: null, domain: null, verification: v } as never]),
  ]);
  const a = ap(await accountRow(acc)); const l = ap(await leadRow(lead));
  assertEquals((a.rank as { score: number }).score, 77, "discovery attribution landed");
  assertEquals((a.company_facts as Record<string, { value: unknown }>).headquarters.value, "Columbus, OH", "verified fact landed and was not downgraded");
  assert(l.company_verification, "verification on the lead survived the discovery update");
  assertEquals((l.signals as { id: string }[])[0].id, "s2");
  assertEquals(Number((await sql`select count(*)::int n from public.accounts where workspace_id = ${ws}`)[0].n), 1);
});

Deno.test("CC5: two discoveries create the same new company at once — one account, both runs link to it", opts, async () => {
  const db = await serviceClient();
  const ws = await seedWorkspace();
  const domain = `new-${uuid().slice(0, 6)}.io`;
  const [r1, r2] = await Promise.all([
    persistRows(supabaseLeadStore(db, { atomic: true }), [pipelineRow(ws, "Newco", domain)]),
    persistRows(supabaseLeadStore(db, { atomic: true }), [pipelineRow(ws, "Newco", domain)]),
  ]);
  assertEquals(r1.failed + r2.failed, 0, JSON.stringify([r1, r2]));
  assertEquals(Number((await sql`select count(*)::int n from public.accounts where workspace_id = ${ws}`)[0].n), 1);
  assertEquals(r1.rows[0].accountId, r2.rows[0].accountId);
});

// ── CC6 / CC7 ───────────────────────────────────────────────────────────────────────────────────

Deno.test("CC6/CC7: two identical assessment requests at once — exactly one model call; the other waits; a later request reuses at $0", opts, async () => {
  const ws = await seedWorkspace();
  const acc = await seedAccount(ws);
  const h = await hashOf();
  const line = budget();
  const atlas = await deps({ budget: line, onCall: async () => { await sleep(400); } });
  const orion = await deps({ budget: line, onCall: async () => { await sleep(400); } });
  const [x, y] = await Promise.all([runAssessment(atlas, { workspaceId: ws, accountId: acc, contextHash: h }), runAssessment(orion, { workspaceId: ws, accountId: acc, contextHash: h })]);
  assertEquals(atlas.calls + orion.calls, 1, "one model call between them");
  assertEquals([x.state, y.state].sort(), ["current", "in_progress"]);
  assertEquals((await ledger(ws)).length, 1, "one ledger row: the second caller made no model call");

  const later = await deps({ budget: line });
  const z = await runAssessment(later, { workspaceId: ws, accountId: acc, contextHash: h });
  assertEquals(z.state, "current");
  assertEquals((z as { reused: boolean }).reused, true);
  assertEquals(later.calls, 0);
  assertEquals((await ledger(ws)).length, 1, "reuse costs nothing");
});

// ── CC8 — crash recovery ────────────────────────────────────────────────────────────────────────

const expireLease = async (ws: string) => { await sql`update public.commercial_assessments set lease_until = now() - interval '1 second' where workspace_id = ${ws} and status = 'computing'`; };

Deno.test("CC8: the worker dies AFTER the provider answered and the answer was stored — the next worker adopts it: no second model call by Agentory, one ledger record, metered", opts, async () => {
  const ws = await seedWorkspace();
  const acc = await seedAccount(ws);
  const h = await hashOf();
  const db = await serviceClient();
  const astore = supabaseAssessmentStore(db);
  const line = budget();
  const c = await astore.claim({ workspaceId: ws, accountId: acc, contextHash: h, worker: "dies", leaseSeconds: 60, reserveUsd: RESERVE, budget: line, call: CALL });
  if (c.outcome !== "call") throw new Error(c.outcome);
  await astore.recordResponse({ workspaceId: ws, callId: c.call_id, worker: "dies", response: { recommendation: "pursue" }, costUsd: 0.0152, usage: { input_tokens: 4000, output_tokens: 600 } });
  // … crash before validation/complete …
  const live = await deps({ budget: line });
  assertEquals((await runAssessment(live, { workspaceId: ws, accountId: acc, contextHash: h })).state, "in_progress", "the lease still protects the dead worker's turn");
  await expireLease(ws);
  const r = await runAssessment(live, { workspaceId: ws, accountId: acc, contextHash: h });
  assertEquals(r.state, "current");
  assertEquals(live.calls, 0, "adopted: no second model call");
  assertEquals((r as { result: unknown }).result, { recommendation: "pursue" });
  const l = await ledger(ws);
  assertEquals(l.length, 1);
  assertEquals(l[0], { status: "succeeded", failure_code: null, cost: 0.0152, basis: "metered", attempt_number: 1 });
  assertEquals((await assessments(ws))[0].pending_response, null, "the stored answer is cleared once used");
});

Deno.test("CC8: the worker dies BETWEEN sending and storing — uncertain, recorded at its upper bound, one bounded retry; a late answer corrects the record", opts, async () => {
  const ws = await seedWorkspace();
  const acc = await seedAccount(ws);
  const h = await hashOf();
  const db = await serviceClient();
  const astore = supabaseAssessmentStore(db);
  const line = budget();
  const c = await astore.claim({ workspaceId: ws, accountId: acc, contextHash: h, worker: "dies", leaseSeconds: 60, reserveUsd: RESERVE, budget: line, call: CALL });
  if (c.outcome !== "call") throw new Error(c.outcome);
  // … the model call is sent; the worker dies before the answer is stored …
  await expireLease(ws);
  const second = await deps({ budget: line });
  const r = await runAssessment(second, { workspaceId: ws, accountId: acc, contextHash: h });
  assertEquals(r.state, "current");
  assertEquals(second.calls, 1);
  let l = await ledger(ws);
  assertEquals(l.map((x) => [x.status, x.failure_code, x.cost, x.basis]), [
    ["timed_out", "worker_lost_uncertain", RESERVE, "reserved_upper_bound"],
    ["succeeded", null, 0.0152, "metered"],
  ]);

  // The dead worker was only slow: its answer arrives late. The record becomes the metered cost;
  // the result is not used (the lease is gone) and the current assessment is untouched.
  const late = await astore.recordResponse({ workspaceId: ws, callId: c.call_id, worker: "dies", response: { other: true }, costUsd: 0.0149, usage: { input_tokens: 3900 } });
  assertEquals(late, { ok: true, accepted: false, reason: "lease_lost" });
  l = await ledger(ws);
  assertEquals([l[0].status, l[0].failure_code, l[0].cost, l[0].basis], ["succeeded", "answered_after_lease_expiry", 0.0149, "metered_late"]);
  const [a] = await assessments(ws);
  assertEquals(a.status, "current");
  assertEquals(a.result, { recommendation: "pursue", reasons: [{ text: "hiring", evidence_ids: ["ev1"] }] });
  // The global meter (lead_model_calls) sees both attempts: the provider processed (and may bill) both.
  const [m] = await sql`select count(*)::int n, sum(estimated_cost_usd)::float s from public.lead_model_calls where workspace_id = ${ws}`;
  assertEquals(m.n, 2);
  assertEquals(Math.round(m.s * 1e6) / 1e6, 0.0301);
});

Deno.test("CC8: repeated uncertain crashes stop at max_attempts — no uncontrolled retries; the context is failed until a new trigger", opts, async () => {
  const ws = await seedWorkspace();
  const acc = await seedAccount(ws);
  const h = await hashOf();
  const astore = supabaseAssessmentStore(await serviceClient());
  const line = budget();
  for (const w of ["dies-1", "dies-2"]) {
    const c = await astore.claim({ workspaceId: ws, accountId: acc, contextHash: h, worker: w, leaseSeconds: 60, reserveUsd: RESERVE, budget: line, call: CALL });
    assertEquals(c.outcome, "call", w);
    await expireLease(ws);
  }
  const third = await deps({ budget: line });
  const r = await runAssessment(third, { workspaceId: ws, accountId: acc, contextHash: h });
  assertEquals(r.state, "failed");
  assertEquals((r as { reason: string }).reason, "attempts_exhausted");
  assertEquals(third.calls, 0);
  assertEquals((await ledger(ws)).map((x) => x.basis), ["reserved_upper_bound", "reserved_upper_bound"], "both uncertain attempts recorded at their bound, never $0");
  const again = await runAssessment(await deps({ budget: line }), { workspaceId: ws, accountId: acc, contextHash: h });
  assertEquals((again as { reason: string }).reason, "failed", "a failed context is not retried by another claim");
  assertEquals((await ledger(ws)).length, 2);
});

Deno.test("CC8: transport failures — refused-before-processing is recorded at $0; a timeout is recorded at the bound; one retry at most", opts, async () => {
  const ws = await seedWorkspace();
  const acc = await seedAccount(ws);
  const line = budget();
  const refused = await deps({ budget: line, callModel: () => Promise.reject(new ModelCallError("400 bad request", "provider_4xx", false)) });
  const r1 = await runAssessment(refused, { workspaceId: ws, accountId: acc, contextHash: await hashOf("t1") });
  assertEquals(r1.state, "failed");
  assertEquals((r1 as { reason: string }).reason, "transport_failed_twice", "two attempts, both refused, then stop");
  assertEquals((await assessments(ws)).map((a) => [a.status, a.failure_reason, a.attempts]), [["failed", "attempts_exhausted", 2]], "closed, not left computing");
  const l = await ledger(ws);
  assertEquals(l.map((x) => [x.status, x.cost, x.basis]), [["failed", 0, "not_charged"], ["failed", 0, "not_charged"]]);

  let n = 0;
  const flaky = await deps({ budget: line, callModel: async () => { if (n++ === 0) throw new ModelCallError("timeout", "timeout", true); return { response: { ok: 1 }, usage: {} }; } });
  const r2 = await runAssessment(flaky, { workspaceId: ws, accountId: acc, contextHash: await hashOf("t2") });
  assertEquals(r2.state, "current");
  const l2 = (await ledger(ws)).slice(2);
  assertEquals(l2.map((x) => [x.status, x.basis]), [["timed_out", "reserved_upper_bound"], ["succeeded", "metered"]]);
});

Deno.test("CC8: a validation failure is recorded as failed with its cost, and is not retried", opts, async () => {
  const ws = await seedWorkspace();
  const acc = await seedAccount(ws);
  const d = await deps({ validate: () => ({ ok: false, reason: "reason cites unknown evidence id" }) });
  const r = await runAssessment(d, { workspaceId: ws, accountId: acc, contextHash: await hashOf() });
  assertEquals(r.state, "failed");
  assertEquals(d.calls, 1);
  const [a] = await assessments(ws);
  assertEquals([a.status, a.failure_reason], ["failed", "validation: reason cites unknown evidence id"]);
  assertEquals((await ledger(ws)).map((x) => [x.status, x.basis]), [["succeeded", "metered"]], "the call's cost is kept");
  assertEquals(ap(await accountRow(acc)).commercial_assessment_ref, undefined, "a failed assessment never points the account at anything");
});

// ── budget ──────────────────────────────────────────────────────────────────────────────────────

Deno.test("budget: a line with room for two reservations assesses two accounts; the third is not_assessed_budget; nothing else changes", opts, async () => {
  const ws = await seedWorkspace();
  const line = budget(`verify-plan-abc:assessmentModelUsd`, 0.045);
  const out = [];
  for (let i = 0; i < 3; i++) {
    const acc = await seedAccount(ws);
    out.push(await runAssessment(await deps({ budget: line, price: () => 0.02 }), { workspaceId: ws, accountId: acc, contextHash: await hashOf(`e${i}`) }));
  }
  assertEquals(out.map((o) => o.state), ["current", "current", "not_assessed_budget"]);
  assertEquals((out[2] as { reason: string }).reason, "budget_line_exhausted");
  assertEquals((await ledger(ws)).length, 2);
});

Deno.test("budget: the owner's workspace ceiling holds across lines, and concurrent claims cannot overshoot it", opts, async () => {
  const ws = await seedWorkspace();
  const accs = await Promise.all(Array.from({ length: 6 }, () => seedAccount(ws)));
  const results = await Promise.all(accs.map(async (acc, i) =>
    runAssessment(await deps({ budget: { ...budget(`line-${i}`, 1), workspace_ceiling_usd: 0.07 }, price: () => RESERVE }), { workspaceId: ws, accountId: acc, contextHash: await hashOf(`c${i}`) })));
  const ok = results.filter((r) => r.state === "current").length;
  assertEquals(ok, 3, "0.07 / 0.02 reservations = 3, whatever the interleaving");
  assert(results.filter((r) => r.state === "not_assessed_budget").every((r) => (r as { reason: string }).reason === "workspace_ceiling_exhausted"));
  const [s] = await sql`select sum(estimated_cost_usd)::float s from public.lead_execution_calls where workspace_id = ${ws} and stage = 'commercial_assessment'`;
  assert(s.s <= 0.07 + 1e-9, `spent ${s.s}`);
});

// ── CC9 / CC10 / CC11 ───────────────────────────────────────────────────────────────────────────

Deno.test("CC9: new evidence while an older context is computing — the newer context wins the account; the older one lands as superseded", opts, async () => {
  const ws = await seedWorkspace();
  const acc = await seedAccount(ws);
  const astore = supabaseAssessmentStore(await serviceClient());
  const hOld = await hashOf("old-evidence"); const hNew = await hashOf("new-evidence");
  const line = budget();
  const old = await astore.claim({ workspaceId: ws, accountId: acc, contextHash: hOld, worker: "slow", leaseSeconds: 60, reserveUsd: RESERVE, budget: line, call: CALL });
  if (old.outcome !== "call") throw new Error(old.outcome);
  const fresh = await runAssessment(await deps({ budget: line }), { workspaceId: ws, accountId: acc, contextHash: hNew });
  assertEquals(fresh.state, "current");
  await astore.recordResponse({ workspaceId: ws, callId: old.call_id, worker: "slow", response: { stale: true }, costUsd: 0.01, usage: {} });
  const done = await astore.complete({ workspaceId: ws, assessmentId: old.assessment_id, worker: "slow", outcome: "current", result: { stale: true } });
  assertEquals(done.status, "superseded");
  const ref = ap(await accountRow(acc)).commercial_assessment_ref as { id: string; context_hash: string };
  assertEquals(ref.context_hash, hNew, "the account still points at the newer context");
  assertEquals(assessmentState(ref, hNew), "current");
  assertEquals((await assessments(ws)).map((a) => a.status), ["superseded", "current"]);
});

Deno.test("CC10: a Brain revision changes the context — the old assessment reads stale, no call happens until a trigger claims, and it stays until replaced", opts, async () => {
  const ws = await seedWorkspace();
  const acc = await seedAccount(ws);
  const h1 = await hashOf("e1", "brain-v1");
  await runAssessment(await deps(), { workspaceId: ws, accountId: acc, contextHash: h1 });
  const h2 = await hashOf("e1", "brain-v2");
  assertNotEquals(h1, h2);
  const ref = ap(await accountRow(acc)).commercial_assessment_ref as { id: string; context_hash: string };
  assertEquals(assessmentState(ref, h2), "stale");
  assertEquals((await ledger(ws)).length, 1, "a Brain change alone calls nothing");
  const d = await deps();
  await runAssessment(d, { workspaceId: ws, accountId: acc, contextHash: h2 });
  assertEquals(d.calls, 1);
  assertEquals((await assessments(ws)).map((a) => [a.context_hash === h1 ? "v1" : "v2", a.status]), [["v1", "superseded"], ["v2", "current"]]);
});

Deno.test("CC11: a user rejection written while an assessment completes — both persist; different keys, one row", opts, async () => {
  const db = await serviceClient();
  const ws = await seedWorkspace();
  const acc = await seedAccount(ws);
  const astore = supabaseAssessmentStore(db);
  const c = await astore.claim({ workspaceId: ws, accountId: acc, contextHash: await hashOf(), worker: "w", leaseSeconds: 60, reserveUsd: RESERVE, budget: budget(), call: CALL });
  if (c.outcome !== "call") throw new Error(c.outcome);
  await astore.recordResponse({ workspaceId: ws, callId: c.call_id, worker: "w", response: { r: 1 }, costUsd: 0.01, usage: {} });
  await underRowLock("accounts", acc, () => [
    supabasePipelineStore(db).patch("accounts", ws, acc, { owner: "user_decision", set: { user_decision: { state: "rejected", reason: "competitor" } } }),
    astore.complete({ workspaceId: ws, assessmentId: c.assessment_id, worker: "w", outcome: "current", result: { r: 1 } }),
  ]);
  const a = ap(await accountRow(acc));
  assertEquals(a.user_decision, { state: "rejected", reason: "competitor" });
  assertEquals((a.commercial_assessment_ref as { id: string }).id, c.assessment_id);
});

// ── CC12 ────────────────────────────────────────────────────────────────────────────────────────

Deno.test("CC12: a version conflict on company_facts — the writer re-reads and recomputes; it never blind-merges", opts, async () => {
  const db = await serviceClient();
  const ws = await seedWorkspace();
  const acc = await seedAccount(ws);
  const store = supabasePipelineStore(db);
  let computes = 0;
  const r = await patchWithRetry(store, "accounts", ws, acc, {
    owner: "atlas_verification", reads: ["company_facts"],
    compute: (s) => {
      computes++;
      return { set: { company_facts: { ...(s.ap.company_facts as Record<string, unknown>), mine: { value: 1, status: "verified" } } } };
    },
  }).then(async (x) => x);
  assert(r.ok);
  // Now force the interleaving: a concurrent writer lands between our read and our write.
  computes = 0;
  const raced: PipelineStore = {
    read: store.read,
    async patch(t, w, id, p) {
      if (computes === 1) await sql`update public.accounts set raw = jsonb_set(raw, '{agentory_pipeline,company_facts,theirs}', '{"value":2,"status":"verified"}') where id = ${acc}`;
      return await store.patch(t, w, id, p);
    },
  };
  const r2 = await patchWithRetry(raced, "accounts", ws, acc, {
    owner: "atlas_verification", reads: ["company_facts"],
    compute: (s) => { computes++; return { set: { company_facts: { ...(s.ap.company_facts as Record<string, unknown>), second: { value: 3, status: "verified" } } } }; },
  });
  assert(r2.ok);
  assertEquals(r2.attempts, 2, "the first write was refused on the version");
  assertEquals(computes, 2, "recomputed from the new value");
  const f = ap(await accountRow(acc)).company_facts as Record<string, unknown>;
  assert("theirs" in f && "second" in f && "mine" in f, JSON.stringify(Object.keys(f)));
});

Deno.test("ownership: a writer cannot set a key it does not own (refused before anything is sent)", opts, async () => {
  const db = await serviceClient();
  const ws = await seedWorkspace();
  const acc = await seedAccount(ws);
  const before = await accountRow(acc);
  let threw = false;
  try {
    await patchWithRetry(supabasePipelineStore(db), "accounts", ws, acc, { owner: "atlas_discovery", reads: [], compute: () => ({ set: { commercial_assessment_ref: { id: "forged" } } }) });
  } catch (e) { threw = e instanceof PipelineOwnershipError; }
  assert(threw);
  assertEquals((await accountRow(acc)).raw, before.raw);
});

// ── CC14 — workspace isolation and the RPC surface ──────────────────────────────────────────────

Deno.test("CC14: another workspace's row is never touched; assessments of a foreign account are refused", opts, async () => {
  const db = await serviceClient();
  const ws = await seedWorkspace(); const other = await seedWorkspace();
  const acc = await seedAccount(ws);
  const before = await accountRow(acc);
  const r = await supabasePipelineStore(db).patch("accounts", other, acc, { owner: "user_decision", set: { user_decision: { state: "rejected" } } });
  assertEquals(r, { ok: false, reason: "not_found" });
  assertEquals((await accountRow(acc)).raw, before.raw);
  const c = await supabaseAssessmentStore(db).claim({ workspaceId: other, accountId: acc, contextHash: await hashOf(), worker: "w", leaseSeconds: 60, reserveUsd: RESERVE, budget: budget(), call: CALL });
  assertEquals(c.outcome, "refused");
  assertEquals((c as { reason: string }).reason, "account_not_in_workspace");
  assertEquals(Number((await sql`select count(*)::int n from public.commercial_assessments where workspace_id = ${other}`)[0].n), 0);
});

Deno.test("CC14: browsers cannot call the writers; members read their own assessments only; nobody writes them from the browser", opts, async () => {
  const ws = await seedWorkspace(); const other = await seedWorkspace();
  const acc = await seedAccount(ws);
  await runAssessment(await deps(), { workspaceId: ws, accountId: acc, contextHash: await hashOf() });
  const member = uuid(); const outsider = uuid();
  for (const u of [member, outsider]) await sql`insert into auth.users (id, email) values (${u}, ${`${u.slice(0, 8)}@contract.test`})`;
  await sql`insert into public.workspace_members (workspace_id, user_id, role) values (${ws}, ${member}, 'owner')`;
  await sql`insert into public.workspace_members (workspace_id, user_id, role) values (${other}, ${outsider}, 'owner')`;
  for (const client of [await as("anon"), await as("authenticated", member)]) {
    const p = await client.rpc("pipeline_patch", { p_table: "accounts", p_workspace_id: ws, p_id: acc, p_owner: "user_decision", p_set: { user_decision: { state: "x" } } });
    assert(p.error, "pipeline_patch is not callable from a browser");
    const c = await client.rpc("commercial_assessment_claim", { p_workspace_id: ws, p_account_id: acc, p_context_hash: "0".repeat(64), p_worker: "b", p_lease_seconds: 60, p_reserve_usd: 0.01, p_budget: budget(), p_call: CALL });
    assert(c.error, "claim is not callable from a browser");
  }
  const mine = await (await as("authenticated", member)).from("commercial_assessments").select("id, status").eq("workspace_id", ws);
  assertEquals(mine.data?.length, 1);
  const theirs = await (await as("authenticated", outsider)).from("commercial_assessments").select("id").eq("workspace_id", ws);
  assertEquals(theirs.data?.length ?? 0, 0);
  await (await as("authenticated", member)).from("commercial_assessments").update({ status: "failed" }).eq("workspace_id", ws);
  await (await as("authenticated", member)).from("commercial_assessments").insert({ workspace_id: ws, account_id: acc, context_hash: "1".repeat(64), status: "current", result: {} });
  const rows = await assessments(ws);
  assertEquals(rows.map((r) => r.status), ["current"], "no browser write landed");
});

Deno.test("CC14: versions cannot be forged — the trigger owns pipeline_versions whatever a writer sends", opts, async () => {
  const ws = await seedWorkspace();
  const acc = await seedAccount(ws);
  const before = await accountRow(acc);
  await sql`update public.accounts set pipeline_versions = '{"company_facts": 999}' where id = ${acc}`;
  assertEquals((await accountRow(acc)).pipeline_versions, before.pipeline_versions);
  await sql`update public.accounts set raw = jsonb_set(raw, '{agentory_pipeline,rank}', '{"score":1}'), pipeline_versions = '{}' where id = ${acc}`;
  const after = await accountRow(acc);
  assertEquals(after.pipeline_versions.rank, (before.pipeline_versions.rank ?? 0) + 1, "a legacy full write is still counted");
  assertEquals(after.pipeline_versions.company_facts, before.pipeline_versions.company_facts);
});

// ── preservation and the migration itself ───────────────────────────────────────────────────────

Deno.test("preservation: discovery and verification through the atomic writer change only their own keys and allowed columns", opts, async () => {
  const db = await serviceClient();
  const ws = await seedWorkspace();
  const domain = `keep-${uuid().slice(0, 6)}.io`;
  const acc = await seedAccount(ws, { name: `Keep ${domain}`, domain, rawExtra: { memory: { notes: ["n1"] }, crm: { owner: "pat" } } });
  const lead = await seedLead(ws, acc);
  await supabasePipelineStore(db).patch("accounts", ws, acc, { owner: "user_decision", set: { user_decision: { state: "pursue" } } });
  await supabasePipelineStore(db).patch("accounts", ws, acc, { owner: "commercial_assessment", set: { commercial_assessment_ref: { id: "ca" } } });
  const before = await accountRow(acc);
  await persistRows(supabaseLeadStore(db, { atomic: true }), [pipelineRow(ws, `Keep ${domain}`, domain)]);
  const snap = await accountRow(acc);
  await persistVerification(supabaseVerificationStore(db, { atomic: true }), ws, [verifyLead(lead, acc, (await leadRow(lead)).raw, snap.raw)], [{ leadId: lead, accountId: acc, name: null, domain: null, verification: verification() } as never]);
  const after = await accountRow(acc);
  assertEquals(after.raw.memory, { notes: ["n1"] });
  assertEquals(after.raw.crm, { owner: "pat" });
  assertEquals(ap(after).user_decision, { state: "pursue" });
  assertEquals(ap(after).commercial_assessment_ref, { id: "ca" });
  assertEquals([after.name, after.domain, after.location, after.industry, after.employee_count], [before.name, before.domain, before.location, before.industry, before.employee_count]);
});

Deno.test("migration: rollback keeps every account's data; re-applying starts versions at zero and the writer works on pre-existing rows", opts, async () => {
  const ws = await seedWorkspace();
  const acc = await seedAccount(ws);
  await runAssessment(await deps(), { workspaceId: ws, accountId: acc, contextHash: await hashOf() });
  const rawBefore = (await accountRow(acc)).raw;
  const root = new URL("../../supabase/migrations-held/", import.meta.url).pathname;
  await sql.file(`${root}rollback/20261213120000_pipeline_store_commercial_assessments.down.sql`);
  const [r] = await sql`select raw from public.accounts where id = ${acc}`;
  assertEquals(r.raw, rawBefore, "rollback changed no account data");
  const cols = await sql`select column_name from information_schema.columns where table_name = 'accounts' and column_name = 'pipeline_versions'`;
  assertEquals(cols.length, 0);
  assertEquals(Number((await sql`select count(*)::int n from public.lead_execution_calls where workspace_id = ${ws} and stage = 'commercial_assessment'`)[0].n), 1, "spend records survive rollback");
  await sql.file(`${root}20261213120000_pipeline_store_commercial_assessments.sql`);
  await sql`notify pgrst, 'reload schema'`;
  await sleep(1500);
  assertEquals((await accountRow(acc)).pipeline_versions, {}, "pre-existing rows start at version 0");
  const db = await serviceClient();
  const p = await supabasePipelineStore(db).patch("accounts", ws, acc, { owner: "user_decision", set: { user_decision: { state: "pursue" } }, expected: { user_decision: 0 } });
  assertEquals(p.ok, true, JSON.stringify(p));
  assertEquals((await accountRow(acc)).pipeline_versions, { user_decision: 1 });
});

// ── closeout (2026-12-13): ownership, workspace and data checks at the database boundary ────────

const rpcError = async (db: SupabaseClient, fn: string, args: Record<string, unknown>) => {
  const { error } = await db.rpc(fn, args);
  return error;
};

Deno.test("ownership in the DATABASE: pipeline_patch refuses a key or column its p_owner does not own, and an unknown owner — nothing is written", opts, async () => {
  const db = await serviceClient();
  const ws = await seedWorkspace();
  const acc = await seedAccount(ws);
  const lead = await seedLead(ws, acc);
  const before = await accountRow(acc);
  const base = { p_table: "accounts", p_workspace_id: ws, p_id: acc };
  // Straight to the RPC, past the TypeScript check.
  const forged = await rpcError(db, "pipeline_patch", { ...base, p_owner: "atlas_discovery", p_set: { commercial_assessment_ref: { id: "forged" } } });
  assert(forged && /atlas_discovery does not own key:commercial_assessment_ref/.test(forged.message), JSON.stringify(forged));
  const decision = await rpcError(db, "pipeline_patch", { ...base, p_owner: "atlas_verification", p_set: { user_decision: { state: "rejected" } } });
  assert(decision && /does not own key:user_decision/.test(decision.message), JSON.stringify(decision));
  const column = await rpcError(db, "pipeline_patch", { ...base, p_owner: "atlas_discovery", p_set: {}, p_columns: { location: "Elsewhere" } });
  assert(column && /does not own column:location/.test(column.message), JSON.stringify(column));
  const unregistered = await rpcError(db, "pipeline_patch", { ...base, p_owner: "atlas_discovery", p_set: { brand_new_key: 1 } });
  assert(unregistered && /does not own key:brand_new_key/.test(unregistered.message), "a key nobody owns cannot be written");
  const unknown = await rpcError(db, "pipeline_patch", { ...base, p_owner: "someone_else", p_set: {} });
  assert(unknown && /unknown owner/.test(unknown.message), JSON.stringify(unknown));
  const leadReason = await rpcError(db, "pipeline_patch", { p_table: "lead_candidates", p_workspace_id: ws, p_id: lead, p_owner: "atlas_discovery", p_set: {}, p_columns: { reason: "x" } });
  assert(leadReason && /does not own column:reason/.test(leadReason.message), JSON.stringify(leadReason));
  const after = await accountRow(acc);
  assertEquals([after.raw, after.location, after.pipeline_versions], [before.raw, before.location, before.pipeline_versions]);
  // The owner's own write goes through; another owner's key may be READ as a condition.
  const ok = await db.rpc("pipeline_patch", { ...base, p_owner: "user_decision", p_set: { user_decision: { state: "pursue" } }, p_expected: { company_facts: before.pipeline_versions.company_facts ?? 0 } });
  assertEquals((ok.data as { ok: boolean }).ok, true, JSON.stringify(ok));
});

Deno.test("ownership: the database registry is exactly the TypeScript registry, and the service role cannot change it", opts, async () => {
  const rows = await sql`select field_kind, table_name, field, owner from public.pipeline_field_owners order by 1, 2, 3, 4`;
  const db = rows.map((r) => `${r.field_kind}|${r.table_name}|${r.field}|${r.owner}`).sort();
  const ts = [
    ...Object.entries(PIPELINE_KEY_OWNERS).flatMap(([k, os]) => os.map((o) => `key|*|${k}|${o}`)),
    ...Object.entries(PIPELINE_COLUMN_OWNERS).flatMap(([t, cols]) => Object.entries(cols).flatMap(([c, os]) => os.map((o) => `column|${t}|${c}|${o}`))),
  ].sort();
  assertEquals(db, ts);
  const svc = await serviceClient();
  const ins = await svc.from("pipeline_field_owners").insert({ field_kind: "key", table_name: "*", field: "user_decision", owner: "atlas_discovery" });
  assert(ins.error, "the service role cannot grant itself ownership");
  const del = await svc.from("pipeline_field_owners").delete().eq("field", "user_decision").select("field");
  assert(del.error || (del.data ?? []).length === 0, "nor remove an owner");
  assertEquals((await sql`select count(*)::int n from public.pipeline_field_owners`)[0].n, rows.length);
  for (const role of ["anon", "authenticated"]) {
    const [p] = await sql`select has_table_privilege(${role}, 'public.pipeline_field_owners', 'select') sel,
      has_function_privilege(${role}, 'public.pipeline_versions_bump()', 'execute') trig`;
    assertEquals([p.sel, p.trig], [false, false], role);
  }
});

Deno.test("workspace: record_response, fail_call and complete refuse another workspace's call or assessment and change nothing", opts, async () => {
  const db = await serviceClient();
  const ws = await seedWorkspace(); const other = await seedWorkspace();
  const acc = await seedAccount(ws);
  const astore = supabaseAssessmentStore(db);
  const c = await astore.claim({ workspaceId: ws, accountId: acc, contextHash: await hashOf(), worker: "w", leaseSeconds: 60, reserveUsd: RESERVE, budget: budget(), call: CALL });
  if (c.outcome !== "call") throw new Error(c.outcome);
  assertEquals(await astore.recordResponse({ workspaceId: other, callId: c.call_id, worker: "w", response: { r: 1 }, costUsd: 0.01, usage: {} }), { ok: false, reason: "call_not_found" });
  assertEquals(await astore.failCall({ workspaceId: other, callId: c.call_id, worker: "w", failureCode: "x", charged: false }), { ok: false, reason: "call_not_found" });
  assertEquals(await astore.complete({ workspaceId: other, assessmentId: c.assessment_id, worker: "w", outcome: "failed", failureReason: "x" }), { ok: false, reason: "not_found" });
  assertEquals((await ledger(ws)).map((x) => x.status), ["started"]);
  assertEquals((await assessments(ws)).map((a) => [a.status, a.pending_response]), [["computing", null]]);
});

Deno.test("data: a non-object raw or agentory_pipeline is never coerced — pipeline_patch refuses it and complete skips the reference", opts, async () => {
  const db = await serviceClient();
  const ws = await seedWorkspace();
  const odd = await seedAccount(ws, { ap: "legacy-string" as never });
  const before = await accountRow(odd);
  const store = supabasePipelineStore(db);
  assertEquals(await store.patch("accounts", ws, odd, { owner: "user_decision", set: { user_decision: { state: "pursue" } } }), { ok: false, reason: "pipeline_not_object" });
  const w = await patchWithRetry(store, "accounts", ws, odd, { owner: "atlas_verification", reads: ["company_facts"], compute: () => ({ set: { company_facts: {} } }) });
  assertEquals([w.ok, (w as { reason?: string }).reason, w.attempts], [false, "pipeline_not_object", 1], "refused once, not retried");
  assertEquals((await accountRow(odd)).raw, before.raw);

  const arr = await seedAccount(ws);
  await sql`update public.accounts set raw = '["legacy", "array"]'::jsonb where id = ${arr}`;
  assertEquals(await store.patch("accounts", ws, arr, { owner: "user_decision", set: { user_decision: { state: "pursue" } } }), { ok: false, reason: "raw_not_object" });
  assertEquals((await accountRow(arr)).raw as unknown, ["legacy", "array"]);

  const astore = supabaseAssessmentStore(db);
  const c = await astore.claim({ workspaceId: ws, accountId: odd, contextHash: await hashOf(), worker: "w", leaseSeconds: 60, reserveUsd: RESERVE, budget: budget(), call: CALL });
  if (c.outcome !== "call") throw new Error(c.outcome);
  await astore.recordResponse({ workspaceId: ws, callId: c.call_id, worker: "w", response: { r: 1 }, costUsd: 0.01, usage: {} });
  const done = await astore.complete({ workspaceId: ws, assessmentId: c.assessment_id, worker: "w", outcome: "current", result: { r: 1 } });
  assertEquals(done, { ok: true, status: "current", ref_written: false, ref_skipped: "pipeline_not_object" });
  assertEquals((await accountRow(odd)).raw, before.raw, "the account's data is untouched");
});

Deno.test("stale workers: a worker whose lease was taken over can record its spend but cannot store, fail or complete the assessment", opts, async () => {
  const db = await serviceClient();
  const ws = await seedWorkspace();
  const acc = await seedAccount(ws);
  const astore = supabaseAssessmentStore(db);
  const h = await hashOf();
  const line = budget();
  const a = await astore.claim({ workspaceId: ws, accountId: acc, contextHash: h, worker: "stale", leaseSeconds: 60, reserveUsd: RESERVE, budget: line, call: CALL });
  if (a.outcome !== "call") throw new Error(a.outcome);
  await expireLease(ws);
  const b = await astore.claim({ workspaceId: ws, accountId: acc, contextHash: h, worker: "fresh", leaseSeconds: 60, reserveUsd: RESERVE, budget: line, call: CALL });
  if (b.outcome !== "call") throw new Error(b.outcome);
  assertEquals(b.attempt, 2);

  // The stale worker comes back with an answer: the spend record is corrected, the answer is not used.
  assertEquals(await astore.recordResponse({ workspaceId: ws, callId: a.call_id, worker: "stale", response: { stale: true }, costUsd: 0.011, usage: {} }),
    { ok: true, accepted: false, reason: "lease_lost" });
  assertEquals(await astore.failCall({ workspaceId: ws, callId: a.call_id, worker: "stale", failureCode: "x", charged: true }), { ok: false, reason: "not_open" });
  assertEquals(await astore.complete({ workspaceId: ws, assessmentId: a.assessment_id, worker: "stale", outcome: "current", result: { stale: true } }), { ok: false, reason: "lease_lost" });
  assertEquals((await assessments(ws))[0].pending_response, null, "the stale answer was not stored for adoption");

  // The live worker finishes; afterwards the stale worker still cannot overwrite it.
  await astore.recordResponse({ workspaceId: ws, callId: b.call_id, worker: "fresh", response: { fresh: true }, costUsd: 0.012, usage: {} });
  assertEquals((await astore.complete({ workspaceId: ws, assessmentId: b.assessment_id, worker: "fresh", outcome: "current", result: { fresh: true } })).status, "current");
  assertEquals(await astore.complete({ workspaceId: ws, assessmentId: a.assessment_id, worker: "stale", outcome: "current", result: { stale: true } }), { ok: false, reason: "lease_lost" });
  assertEquals(await astore.complete({ workspaceId: ws, assessmentId: a.assessment_id, worker: "fresh", outcome: "failed", failureReason: "late" }), { ok: false, reason: "lease_lost" }, "a finished assessment cannot be re-completed");
  const [row] = await assessments(ws);
  assertEquals([row.status, row.result], ["current", { fresh: true }]);
  assertEquals((await ledger(ws)).map((x) => [x.status, x.basis, x.cost]), [["succeeded", "metered_late", 0.011], ["succeeded", "metered", 0.012]], "both attempts recorded: the provider processed both");
});

Deno.test("stale inputs: re-claiming an OLDER context reuses its stored result without repointing the account at it", opts, async () => {
  const ws = await seedWorkspace();
  const acc = await seedAccount(ws);
  const hOld = await hashOf("v1"); const hNew = await hashOf("v2");
  await runAssessment(await deps(), { workspaceId: ws, accountId: acc, contextHash: hOld });
  await runAssessment(await deps(), { workspaceId: ws, accountId: acc, contextHash: hNew });
  const d = await deps();
  const r = await runAssessment(d, { workspaceId: ws, accountId: acc, contextHash: hOld });
  assertEquals([r.state, (r as { reused: boolean }).reused, d.calls], ["current", true, 0]);
  assertEquals((ap(await accountRow(acc)).commercial_assessment_ref as { context_hash: string }).context_hash, hNew, "only complete() moves the reference");
  assertEquals((await assessments(ws)).map((a) => a.status), ["superseded", "current"]);
});

Deno.test("duplicate domains: two accounts on one domain are assessed and recorded separately; the claim lists the duplicate; nothing is merged", opts, async () => {
  const db = await serviceClient();
  const ws = await seedWorkspace();
  const domain = `dup-${uuid().slice(0, 6)}.io`;
  const a1 = await seedAccount(ws, { name: "Dup One", domain });
  const a2 = await seedAccount(ws, { name: "Dup Two", domain: domain.toUpperCase() });
  const solo = await seedAccount(ws);
  const astore = supabaseAssessmentStore(db);
  const h = await hashOf();
  const c1 = await astore.claim({ workspaceId: ws, accountId: a1, contextHash: h, worker: "w1", leaseSeconds: 60, reserveUsd: RESERVE, budget: budget(), call: CALL });
  const c2 = await astore.claim({ workspaceId: ws, accountId: a2, contextHash: h, worker: "w2", leaseSeconds: 60, reserveUsd: RESERVE, budget: budget(), call: CALL });
  const c3 = await astore.claim({ workspaceId: ws, accountId: solo, contextHash: h, worker: "w3", leaseSeconds: 60, reserveUsd: RESERVE, budget: budget(), call: CALL });
  assertEquals([c1.outcome, c2.outcome, c3.outcome], ["call", "call", "call"], "same context, different accounts: no cross-account reuse");
  assertEquals(c1.duplicate_account_ids, [a2]);
  assertEquals(c2.duplicate_account_ids, [a1]);
  assertEquals(c3.duplicate_account_ids, []);
  assertNotEquals(c1.assessment_id, c2.assessment_id);
  assertEquals((await ledger(ws)).length, 3, "each account's attempt is recorded on its own");
  assertEquals(Number((await sql`select count(*)::int n from public.accounts where workspace_id = ${ws} and lower(domain) = ${domain}`)[0].n), 2, "both accounts still exist");
});

Deno.test("legacy paths: a rebuild of raw that drops agentory_pipeline (memoryWriter's upsert on workspace+name) keeps it; the atomic flag fails closed only when M-1 is absent", opts, async () => {
  const db = await serviceClient();
  const ws = await seedWorkspace();
  const name = `Legacy ${uuid().slice(0, 6)}`;
  const acc = await seedAccount(ws, { name });
  await supabasePipelineStore(db).patch("accounts", ws, acc, { owner: "user_decision", set: { user_decision: { state: "pursue" } } });
  const before = await accountRow(acc);
  // Exactly memoryWriter.writeFirecrawl / writeApifyJobs: a fresh raw, upsert on (workspace_id, name).
  const up = await db.from("accounts").upsert({ workspace_id: ws, name, domain: null, source: "firecrawl/url_analysis",
    raw: { source_url: "https://x.example", via: "url_analysis" } }, { onConflict: "workspace_id,name" }).select("id").single();
  assertEquals(up.error, null, JSON.stringify(up.error));
  assertEquals((up.data as { id: string }).id, acc);
  const after = await accountRow(acc);
  assertEquals(ap(after), ap(before), "the shared pipeline state survived the legacy rebuild");
  assertEquals(after.raw.source_url, "https://x.example", "the legacy writer's own fields still land");
  assertEquals(after.pipeline_versions, before.pipeline_versions, "nothing in agentory_pipeline changed, so no version moved");
  assertEquals(await atomicWritesReady(db), { ok: true });
});

// INTEGRATED ACCEPTANCE A–M — Company Brain V2 + ATLAS V5, LeadOcean only (2026-11-28).
//
// The REAL lead-pipeline strategy handler (service.ts) with the REAL production wiring for the
// Mission Contract (contractModeDeps.ts: GPT contract → canonical Company Brain loader →
// applyCompanyBrain → G4 fingerprint), the real planner, budgets, approval tokens, ledger,
// LeadOcean adapter, shared engine and persistRows. Faked: the model's answer (recorded), the
// LeadOcean HTTP API (mockFetch), the database (in-memory tables with the real unique keys).
// The pipeline flags are read from the Brain TEST installer itself, so the profile tested is
// the profile that would be installed. globalThis.fetch throws: nothing leaves this process.
//
// This is OFFLINE verification. It says nothing about the hosted Brain TEST project.

import { leadSourceSignalId } from "../../../../supabase/functions/_shared/leadPipeline/leadSignal.ts";
import { assert, assertEquals, assertFalse, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { installerEnv as installerProfile } from "../../../../scripts/test-project/brain-test/installerProfile.ts";
import { KESTREL_ID, KESTREL_ROW } from "../../_helpers/kestrelFixture.ts";
import { syntheticReason } from "../../../../supabase/functions/_shared/leadPipeline/service.ts";
import { handleStrategyRequest, parseStrategyRequest, readPipelineFlags, type StrategyDeps } from "../../../../supabase/functions/_shared/leadPipeline/service.ts";
import { BRAIN_EMPTY_QUESTION, contractModeDeps } from "../../../../supabase/functions/_shared/leadPipeline/contractModeDeps.ts";
import { readFlags } from "../../../../supabase/functions/_shared/discoveryProviders/flags.ts";
import { memoryLedger } from "../../../../supabase/functions/_shared/discoveryProviders/budget.ts";
import { memoryCheckpointStore } from "../../../../supabase/functions/_shared/leadPipeline/checkpoint.ts";
import { leadOceanAdapter } from "../../../../supabase/functions/_shared/discoveryProviders/adapters/leadocean.ts";
import { planSigner } from "../../../../supabase/functions/_shared/leadPipeline/planToken.ts";
import { persistRows, type LeadStore } from "../../../../supabase/functions/_shared/leadPipeline/persistRows.ts";
import type { ContractGenerate } from "../../../../supabase/functions/_shared/missionContract/gptInterpreter.ts";
import type { MissionContract } from "../../../../supabase/functions/_shared/missionContract/contract.ts";
import { loPage, loPerson, mockFetch, noSleep, type Synthetic } from "../discoveryProviders/fixtures.ts";
import { workflowBrainValues } from "../../../../src/lib/workflows/brainTargetingDefaults.ts";
import { contactIsVerified } from "../../../../src/lib/leadLibrary/contactVerification.ts";

// ── The installer's flag profile, read from the installer ───────────────────

const INSTALLER = await Deno.readTextFile(new URL("../../../../scripts/test-project/brain-test/install-atlas-v5.sh", import.meta.url));
const NW = "7a3c51d2-0b6e-4f1a-9c8d-2e4f6a8b0c1d"; // the local Northwind workspace id (not the hosted one)
const OTHER = "9e8d7c6b-5a4f-4e3d-8c2b-1a0f9e8d7c6b";
// Northwind discovers (LeadOcean); the profile is read from the installer's own flag lines.
const installerEnv = (ws: string, termsConfirmed: boolean) => installerProfile(INSTALLER, { discovery: ws, terms: termsConfirmed });
const ENV = installerEnv(NW, true);

// ── The canonical Company Brain (V2 only: no legacy icp mirror) ─────────────

type Row = Record<string, unknown>;
const NOW = () => new Date("2026-11-28T12:00:00Z");
const iso = (days: number) => new Date(NOW().getTime() + days * 86_400_000).toISOString();
const PROFILE = {
  schema_version: 2,
  company: { name: "Northwind Field Services", description: "Scheduling software for field-service teams", industry: "Field Services", location: "Ohio" },
  target_customer: {
    industries: ["Manufacturing", "Distribution"], geography: ["United States"], company_size: { min: 10, max: 200, label: "10–200" },
    business_models: ["B2B"], disqualifiers: { industries: ["Consumer retail"] },
  },
  buyer_personas: ["Operations Director", "VP Operations"],
  qualification_rules: { required_evidence: [], reject_if: ["No field workforce"], manual_review_if: [] },
};
let seq = 0;
const memory = (value: string, over: Row = {}): Row => ({
  id: `00000000-0000-4000-8000-${String(++seq).padStart(12, "0")}`, workspace_id: NW, kind: "preference", category: "exclusions", fact_key: `exclusion.industry:${value.toLowerCase()}`,
  scope: "workspace", scope_ref: null, value_type: "object", value: { type: "industry", value }, version: 1,
  source_type: "user_provided", source_ref: null, source_url: null, verification_status: "user_confirmed", confidence: "high",
  lifecycle_status: "active", persistence: "persistent", approval_status: "not_required", created_by_kind: "user", created_by_agent: null,
  approved_by: null, proposal_id: null, observed_at: iso(-1), review_at: null, expires_at: null, updated_at: iso(-1), redacted_at: null, reason: null,
  ...over,
});
const agentApproved = { created_by_kind: "agent", created_by_agent: "orion", approval_status: "approved", approved_by: "u-owner", proposal_id: "p-1", source_type: "agent_suggestion", verification_status: "user_confirmed" };

/** PostgREST-shaped fake over in-memory tables (the Brain loader's reads). */
function brainDb(t: Record<string, Row[]>) {
  return {
    from(table: string) {
      let rows = [...(t[table] ?? [])];
      // deno-lint-ignore no-explicit-any
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- a chainable fake query builder
      const q: any = {
        select() { return q; }, order() { return q; },
        eq(c: string, v: unknown) { rows = rows.filter((r) => r[c] === v); return q; },
        in(c: string, vs: unknown[]) { rows = rows.filter((r) => vs.includes(r[c])); return q; },
        limit(n: number) { rows = rows.slice(0, n); return q; },
        maybeSingle() { return Promise.resolve({ data: rows[0] ?? null, error: null }); },
        then(res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) { return Promise.resolve({ data: rows, error: null }).then(res, rej); },
      };
      return q;
    },
  };
}
function brainTables(mem: Row[] = []) {
  return {
    company_brain: [{ workspace_id: NW, profile: PROFILE, updated_at: iso(-10), onboarding_completed: true },
      { workspace_id: OTHER, profile: { ...PROFILE, target_customer: { ...PROFILE.target_customer, industries: ["Healthcare"] } }, updated_at: iso(-10), onboarding_completed: true }],
    company_brain_memory: mem, company_brain_revisions: [], company_brain_memory_proposals: [],
  } as Record<string, Row[]>;
}

// ── The model's recorded reading of each request (GPT contract v4 shape) ────

type U = Record<string, unknown>;
const reading = (u: Partial<U> = {}, over: U = {}) => ({
  understanding: { roles: [], role_match: "any", places: [], industries: [], signals: [], signal_logic: "all", ambiguities: [], unsupported: [], ...u },
  signal_windows: [], deliverable: { entity: "company", count: 5, count_span: "5", person_roles: [] }, company_size: null, funding_stages: [], forbid_broadening: [], ...over,
});
const recorded = (answer: unknown, calls: string[] = []): ContractGenerate => (q) => { calls.push(q); return Promise.resolve({ ok: true as const, value: answer, model: "recorded-gpt" }); };

// ── LeadOcean (mocked HTTP) ─────────────────────────────────────────────────

const MARKET: Synthetic[] = [
  { id: "n1", name: "Ada Ops", title: "Director of Operations", company: "Lakeside Fabrication", domain: "lakesidefab.example", industry: "Machinery Manufacturing", employees: 120 },
  { id: "n2", name: "Ben Ward", title: "VP Operations", company: "Prairie Freight Supply", domain: "prairiefreight.example", industry: "Wholesale Distribution", employees: 80 },
  { id: "n3", name: "Cy Coin", title: "COO", company: "Coinvault", domain: "coinvault.example", industry: "Cryptocurrency", employees: 60 },
  { id: "n4", name: "Di Key", title: "Head of Operations", company: "Keystone Cryptography", domain: "keystonecrypto.example", industry: "Cryptography and Security", employees: 45 },
  { id: "n5", name: "Ed Blank", title: "Operations Director", company: "Unlabelled Works", domain: "unlabelled.example", employees: 30 },
  // The same company as n1, spelled differently by the provider (dedupe).
  { id: "n6", name: "Flo Line", title: "Operations Manager", company: "Lakeside Fabrication Inc.", domain: "WWW.LakesideFab.example", industry: "Machinery Manufacturing", employees: 120 },
];
function leadOcean(people = MARKET, o: { status?: number } = {}) {
  const f = mockFetch({ "POST /v1/search": [o.status ? { status: o.status, body: { error: { message: "upstream failure" } } } : { body: loPage(people.map(loPerson)) }] });
  return { adapter: leadOceanAdapter({ apiKey: "offline-test-key", fetch: f.fetch, sleep: noSleep, now: NOW }), calls: f.calls };
}

// ── The Lead Library tables (in-memory, real unique keys) ───────────────────

function leadTables() {
  type T = Row & { id: string; workspace_id: string };
  const accounts: T[] = [], contacts: T[] = [], leads: T[] = [];
  let n = 0;
  const id = () => `10000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
  const ins = (t: T[], r: Row) => { const x = { id: id(), ...r } as T; t.push(x); return Promise.resolve({ id: x.id }); };
  const store: LeadStore = {
    findAccountByDomain: (ws, d) => Promise.resolve((accounts.find((a) => a.workspace_id === ws && a.domain === d) ?? null) as never),
    findAccountByName: (ws, nm) => Promise.resolve((accounts.find((a) => a.workspace_id === ws && a.name === nm) ?? null) as never),
    insertAccount: (r) => accounts.some((a) => a.workspace_id === r.workspace_id && a.name === r.name) ? Promise.resolve({ conflict: true as const }) : ins(accounts, r),
    updateAccount: (i, p) => { Object.assign(accounts.find((a) => a.id === i)!, p); return Promise.resolve(); },
    findContactByLinkedin: (ws, u) => Promise.resolve((contacts.find((c) => c.workspace_id === ws && c.linkedin_url === u) ?? null) as never),
    insertContact: (r) => ins(contacts, r),
    updateContact: (i, p) => { Object.assign(contacts.find((c) => c.id === i)!, p); return Promise.resolve(); },
    findLeadById: (ws, i) => Promise.resolve((leads.find((l) => l.workspace_id === ws && l.id === i) ?? null) as never),
    findPipelineLeadForAccount: (ws, a, t) => Promise.resolve((leads.find((l) => l.workspace_id === ws && l.account_id === a && l.lead_type === t) ?? null) as never),
    insertLead: (r) => ins(leads, r),
    updateLead: (i, p) => { Object.assign(leads.find((l) => l.id === i)!, p); return Promise.resolve(); },
  };
  return { store, accounts, contacts, leads };
}

// ── The harness: one workspace, one user, the real handler ──────────────────

const SIGNER = await planSigner("offline-test-secret-0123456789abcdef");
interface H { d: StrategyDeps; lo: ReturnType<typeof leadOcean>; tables: ReturnType<typeof leadTables>; brain: Record<string, Row[]>; modelCalls: string[]; apifyCalls: number; plans: string[] }
function harness(answer: unknown, o: { memory?: Row[]; env?: Record<string, string>; userId?: string; secret?: string | null; connected?: boolean; people?: Synthetic[]; loStatus?: number } = {}): H {
  const brain = brainTables(o.memory ?? []);
  const lo = leadOcean(o.people, { status: o.loStatus });
  const tables = leadTables();
  const modelCalls: string[] = [];
  const env = o.env ?? ENV;
  const h: H = { d: null as never, lo, tables, brain, modelCalls, apifyCalls: 0, plans: [] };
  h.d = {
    userId: o.userId ?? "u-owner", flags: readPipelineFlags((k) => env[k]), discoveryFlags: readFlags((k) => env[k]),
    store: {
      memberRole: (u: string, w: string) => Promise.resolve(w === NW ? (u === "u-owner" ? "owner" : u === "u-member" ? "member" : null) : null),
      list: () => Promise.resolve(o.connected === false ? [] : [{ provider: "leadocean", status: "connected", usage: { remaining: 955, restrictions: [] } }]),
      secret: () => Promise.resolve(o.secret === undefined ? "offline-key" : o.secret),
    } as never,
    ledger: memoryLedger(), checkpoints: memoryCheckpointStore(), loadExisting: () => Promise.resolve([]),
    leadoceanFor: () => ({ adapter: lo.adapter, deps: null as never }),
    // No Apify connection for this workspace: no Apify client is ever built.
    apifyFor: () => { throw new Error("no Apify connection in this harness"); },
    persist: (rows) => persistRows(tables.store, rows, NOW).then(() => undefined),
    now: NOW,
    ...contractModeDeps(brainDb(brain), recorded(answer, modelCalls), { now: NOW }),
    signer: SIGNER, advisor: null, contractVersion: undefined,
    recordRunPlan: (p) => { const id = `20000000-0000-4000-8000-${String(h.plans.length + 1).padStart(12, "0")}`; h.plans.push(p.query); return Promise.resolve(id); },
  } as StrategyDeps;
  return h;
}
const request = (b: Record<string, unknown>) => parseStrategyRequest({ workspace_id: NW, walk_id: "nw-walk", requested_count: 5, strategy: "leadocean_only", allow_review_only: true, ...b })!;
type Plan = { status: string; strategy: string; planHash: string; blockedReason?: string; steps: { capability: string; provider?: string; maxItems: number }[]; estimate: { leadoceanRecords: number; apifyUsd: number }; limitations: { code: string; detail: string }[] };
async function plan(h: H, query: string, extra: Record<string, unknown> = {}) {
  const r = await offline(() => handleStrategyRequest(request({ action: "strategy_plan", query, ...extra }), h.d));
  const body = r.body as Record<string, unknown>;
  const contract = (body.interpretation as { missionContract?: { contract: MissionContract } } | undefined)?.missionContract?.contract ?? null;
  return { r, body, plan: body.plan as Plan | undefined, contract, brain: (body.interpretation as { companyBrain?: Record<string, unknown> } | undefined)?.companyBrain };
}
async function run(h: H, query: string, p: Plan, token: unknown, extra: Record<string, unknown> = {}) {
  return await offline(() => handleStrategyRequest(request({ action: "strategy_run", query, approval: { plan_hash: p.planHash, leadocean_records: p.estimate.leadoceanRecords, apify_usd: 0, token }, ...extra }), h.d));
}
async function offline<T>(f: () => Promise<T>): Promise<T> {
  const real = globalThis.fetch;
  globalThis.fetch = (() => { throw new Error("no network in the integrated acceptance"); }) as typeof fetch;
  try { return await f(); } finally { globalThis.fetch = real; }
}
const reqIds = (c: MissionContract | null) => (c?.requirements ?? []).map((r) => r.id);
const OPEN_QUERY = "Find 5 companies we should sell to.";

// ── A. Canonical ICP inheritance ────────────────────────────────────────────

Deno.test("A. canonical ICP: an open request inherits industries, geography, size, business model and exclusions from the V2 Brain — never SaaS defaults", async () => {
  const h = harness(reading());
  const { r, contract, brain } = await plan(h, OPEN_QUERY);
  assertEquals(r.status, 200, JSON.stringify(r.body).slice(0, 400));
  const ids = reqIds(contract);
  for (const id of ["brain:industry:manufacturing", "brain:industry:distribution", "brain:geography:united_states", "brain:company_size", "brain:business_model:b2b", "brain:exclusion:industry:consumer_retail"]) {
    assert(ids.includes(id), `${id} missing: ${ids.join(", ")}`);
  }
  const by = Object.fromEntries((contract?.requirements ?? []).map((x) => [x.id, x]));
  assertEquals(by["brain:company_size"].necessity, "required", "the size rule is a workspace policy");
  assertEquals(by["brain:industry:manufacturing"].necessity, "preferred", "industries rank, never reject");
  for (const id of ids.filter((x) => x.startsWith("brain:"))) assert(String(by[id].origin.source).startsWith("company_brain"), `${id} names its source`);
  assertFalse(JSON.stringify(contract).toLowerCase().includes("saas"), "no generic SaaS default anywhere");
  assertFalse(JSON.stringify(contract).includes("Field Services"), "the workspace's own industry is not a target");
  const notApplied = (brain?.rejected ?? []) as { dimension: string; values: string[]; reason: string }[];
  const personas = notApplied.find((x) => x.dimension === "buyer_personas");
  assertEquals(personas?.values, ["Operations Director", "VP Operations"], "personas are shown, not silently dropped");
  assertStringIncludes(personas!.reason, "people");
});

// ── E. LeadOcean-only provider selection ────────────────────────────────────

Deno.test("E. LeadOcean only: the plan names LeadOcean alone; asking for Apify is refused, never silently switched", async () => {
  const h = harness(reading());
  const { r, plan: p } = await plan(h, OPEN_QUERY);
  assertEquals(r.status, 200, JSON.stringify(r.body).slice(0, 300));
  assertEquals([p!.status, p!.strategy], ["ready", "leadocean_only"]);
  assert(p!.steps.every((s) => s.capability.startsWith("leadocean.")), JSON.stringify(p!.steps));
  assertEquals(p!.estimate.apifyUsd, 0);
  assert(p!.limitations.some((l) => l.detail.includes("no Apify company record")), "unverifiable claims are labelled");
  for (const strategy of ["apify_only", "apify_leadocean_concurrent"]) {
    const x = await plan(harness(reading()), OPEN_QUERY, { strategy });
    assertFalse(x.plan?.status === "ready" && x.plan.strategy !== strategy, `${strategy}: never switched to another provider`);
    assert(x.r.status !== 200 || x.plan?.status === "blocked", `${strategy}: refused (${x.r.status} ${x.plan?.status})`);
  }
  assertEquals(h.lo.calls.length, 0, "planning calls no provider");
});


// ── helpers over a completed run ─────────────────────────────────────────────

type Lead = { company: { name: string; domain: string }; statuses: { qualification: string }; qualification?: { checks: { dimension: string; result: string; reason?: string }[] } };
async function planAndRun(h: H, query = OPEN_QUERY, extra: Record<string, unknown> = {}) {
  const planned = await plan(h, query, extra);
  assertEquals(planned.r.status, 200, JSON.stringify(planned.r.body).slice(0, 300));
  const ran = await run(h, query, planned.plan!, planned.body.approval_token, extra);
  const b = ran.body as Record<string, unknown> & { queue: Lead[]; review: Lead[]; rejected: unknown; spend: { leadoceanRecords: number; apifyUsd: number } };
  return { planned, ran, b, kept: [...(b.queue ?? []), ...(b.review ?? [])] };
}
const domains = (ls: Lead[]) => ls.map((l) => l.company.domain).sort();

// ── B. Explicit targeting outranks the Brain ────────────────────────────────

Deno.test("B. explicit targeting: the request's own industry, place and size win; the Brain's are listed as not applied", async () => {
  const h = harness(reading({
    places: [{ span: "in Canada", place: "canada", other_place: null, scope: "headquarters", necessity: "required" }],
    industries: [{ span: "logistics", industry: "Logistics", necessity: "required" }],
  }, { company_size: { min: 50, max: 100, necessity: "required", span: "50-100 employees" } }));
  const { r, contract, brain } = await plan(h, "Find 5 logistics companies in Canada with 50-100 employees.");
  assertEquals(r.status, 200, JSON.stringify(r.body).slice(0, 300));
  const ids = reqIds(contract);
  assertFalse(ids.some((x) => x.startsWith("brain:geography") || x.startsWith("brain:industry:") || x === "brain:company_size"), ids.join(", "));
  const size = contract!.requirements.find((x) => x.dimension === "company_size") as { min: number; max: number; origin: { source: string } };
  assertEquals([size.min, size.max, size.origin.source], [50, 100, "user_explicit"]);
  const why = (brain?.rejected ?? []) as { dimension: string; reason: string }[];
  for (const d of ["geography", "industry", "company_size"]) assert(why.some((x) => x.dimension === d), `${d} reported as not applied`);
  // Workspace exclusions are policy: they still apply under explicit targeting.
  assert(ids.includes("brain:exclusion:industry:consumer_retail"));
});

// ── C. Crypto + Cryptocurrency memory exclusions ────────────────────────────

Deno.test("C. memory exclusions: an approved 'Crypto' and a person's 'Cryptocurrency' are ONE exclusion with both memory ids; a crypto company is rejected, Cryptography is not", async () => {
  const crypto = memory("Crypto", agentApproved), coin = memory("Cryptocurrency");
  const h = harness(reading(), { memory: [crypto, coin] });
  const { planned, b, kept } = await planAndRun(h);
  const merged = ((planned.brain?.merged ?? []) as { value: string; memoryIds: string[] }[]).filter((m) => /crypto/i.test(m.value));
  assertEquals(merged.length, 1, JSON.stringify(planned.brain?.merged));
  assertEquals(merged[0].memoryIds, [crypto.id, coin.id].sort());
  const exReqs = planned.contract!.requirements.filter((x) => /crypto/.test(x.id));
  assertEquals(exReqs.length, 1, exReqs.map((x) => x.id).join(", "));
  assertFalse(domains(kept).includes("coinvault.example"), "the Cryptocurrency company is not kept");
  assertStringIncludes(JSON.stringify(b.rejected ?? b), "coinvault.example");
  assert(domains(kept).includes("keystonecrypto.example"), "'Cryptography and Security' is not crypto (whole words)");
});

Deno.test("C2. an agent-proposed exclusion that is not approved is never applied", async () => {
  const pending = memory("Crypto", { ...agentApproved, approval_status: "pending" });
  const { contract } = await plan(harness(reading(), { memory: [pending] }), OPEN_QUERY);
  // The Brain loader never serves an unapproved agent proposal (brainMemoryModel.isServable),
  // so ATLAS never sees it: it is not applied and not presented as company knowledge.
  assertFalse(reqIds(contract).some((x) => /crypto/.test(x)));
  // One the loader DID serve but ATLAS must refuse (agent-written, approval not_required) is shown with its reason.
  const odd = memory("Crypto", { ...agentApproved, approval_status: "not_required" });
  const x = await plan(harness(reading(), { memory: [odd] }), OPEN_QUERY);
  assertFalse(reqIds(x.contract).some((id) => /crypto/.test(id)));
});

// ── D. Missing industry evidence ────────────────────────────────────────────

Deno.test("D. missing industry evidence: a company with no reported industry is never qualified or silently excluded — it stays pending with the reason", async () => {
  const h = harness(reading(), { memory: [memory("Cryptocurrency")] });
  const { kept } = await planAndRun(h);
  const blank = kept.find((l) => l.company.domain === "unlabelled.example");
  assert(blank, "kept for review, not dropped");
  assertEquals(blank!.statuses.qualification, "pending");
  assert((blank!.qualification?.checks ?? []).some((c) => c.dimension === "exclusion" && c.result === "unknown" && /no industry evidence/.test(c.reason ?? "")));
});

// ── F. Missing provider credentials / configuration ─────────────────────────

Deno.test("F. missing configuration: no LeadOcean key, no connection, or unconfirmed terms each refuse with an actionable reason and call nothing", async () => {
  // No stored key: the plan can be read, the run refuses before any call, saying how to fix it.
  const nokey = harness(reading(), { secret: null });
  const np = await plan(nokey, OPEN_QUERY);
  const nr = await run(nokey, OPEN_QUERY, np.plan!, np.body.approval_token);
  assertEquals([nr.status, (nr.body as { code?: string }).code], [409, "provider_key_missing"]);
  assertStringIncludes(JSON.stringify(nr.body), "reconnect LeadOcean");
  assertEquals(nokey.lo.calls.length, 0);
  const cases: [string, Parameters<typeof harness>[1]][] = [
    ["not connected", { connected: false }],
    ["terms not confirmed", { env: installerEnv(NW, false) }],
  ];
  for (const [name, o] of cases) {
    const h = harness(reading(), o);
    const { r, plan: p } = await plan(h, OPEN_QUERY);
    const text = JSON.stringify(r.body);
    assert(r.status !== 200 || p?.status === "blocked", `${name}: refused (${r.status} ${p?.status})`);
    assert(/leadocean/i.test(text) && /(connect|key|terms|credential)/i.test(text), `${name}: says what to fix: ${text.slice(0, 300)}`);
    assertEquals(h.lo.calls.length, 0, `${name}: nothing called`);
  }
});

// ── G. Approval invalidated by a Brain rules change ─────────────────────────

Deno.test("G. a Brain change after approval (new approved exclusion) invalidates the approval: nothing is bought", async () => {
  const h = harness(reading());
  const { plan: p, body } = await plan(h, OPEN_QUERY);
  h.brain.company_brain_memory.push(memory("Distribution", agentApproved));
  const ran = await run(h, OPEN_QUERY, p!, body.approval_token);
  assertEquals(ran.status, 409, JSON.stringify(ran.body).slice(0, 300));
  assertStringIncludes(JSON.stringify(ran.body).toLowerCase(), "brain");
  assertEquals(h.lo.calls.length, 0);
  assertEquals(h.tables.leads.length, 0);
});

// ── H. Normalization, deduplication, ingestion ──────────────────────────────

Deno.test("H. one company, one lead: two provider rows for 'Lakeside Fabrication' (www./case-different domain) become one account and one lead", async () => {
  const h = harness(reading());
  const { kept } = await planAndRun(h);
  assertEquals(kept.filter((l) => /lakeside/i.test(l.company.domain)).length, 1);
  const accts = h.tables.accounts.filter((a) => /lakeside/i.test(String(a.domain ?? a.name)));
  assertEquals(accts.length, 1);
  assertEquals(accts[0].domain, "lakesidefab.example", "canonical domain");
  assertEquals(h.tables.leads.filter((l) => l.account_id === accts[0].id).length, 1);
});

// ── I. Lead Library persistence ─────────────────────────────────────────────

Deno.test("I. Lead Library: results are written to this workspace's accounts / lead_candidates / contacts, carry the run's plan and source, and a re-run updates instead of duplicating", async () => {
  const h = harness(reading());
  await planAndRun(h);
  const n = { a: h.tables.accounts.length, l: h.tables.leads.length };
  assert(n.l >= 3, `leads written: ${n.l}`);
  assert(h.tables.leads.every((l) => l.workspace_id === NW));
  for (const l of h.tables.leads) {
    const ap = (l.raw as { agentory_pipeline?: { plan_id?: string; provider?: string; sources?: string[] } }).agentory_pipeline;
    assert(ap?.plan_id, "each lead links to the run's plan (the Library / Workbench filter)");
    assertStringIncludes(JSON.stringify(ap), "leadocean");
  }
  assertFalse(h.tables.contacts.some((c) => contactIsVerified(c as never)), "a LeadOcean title alone never shows as a verified contact");
  await planAndRun(h, OPEN_QUERY, { walk_id: "nw-walk-2" } as never);
  assertEquals([h.tables.accounts.length, h.tables.leads.length], [n.a, n.l], "second run: same rows, updated");
});

// ── J. Company Brain regression (the Brain's own reads are unchanged) ───────

Deno.test("J. Brain regression: a legacy-only Brain still plans from its icp block; an empty Brain asks instead of inventing targets", async () => {
  const h = harness(reading());
  h.brain.company_brain[0] = { ...h.brain.company_brain[0], profile: { icp: { industries: ["Logistics"], geography: "Texas" } } };
  const legacy = await plan(h, OPEN_QUERY);
  assertEquals(legacy.r.status, 200, JSON.stringify(legacy.r.body).slice(0, 300));
  assert(reqIds(legacy.contract).includes("brain:industry:logistics"));
  const e = harness(reading());
  e.brain.company_brain[0] = { ...e.brain.company_brain[0], profile: {} };
  const empty = await plan(e, OPEN_QUERY);
  assertEquals(empty.r.status, 422, JSON.stringify(empty.r.body).slice(0, 300));
  assertStringIncludes(JSON.stringify(empty.r.body), "What should a company match");
});

// ── K. Workspace isolation ──────────────────────────────────────────────────

Deno.test("K. workspace isolation: another workspace's memory never applies here, and a non-member is refused before any read", async () => {
  const foreign = memory("Distribution", { ...agentApproved, workspace_id: OTHER });
  const { contract } = await plan(harness(reading(), { memory: [foreign] }), OPEN_QUERY);
  assertFalse(reqIds(contract).some((x) => x.startsWith("memory:")), "OTHER's memory is not ours");
  assert(reqIds(contract).includes("brain:industry:distribution"), "our own Brain still says Distribution as a target");
  const outsider = harness(reading(), { userId: "u-stranger" });
  const r = await offline(() => handleStrategyRequest(request({ action: "strategy_plan", query: OPEN_QUERY }), outsider.d));
  assertEquals(r.status, 403);
  assertEquals(outsider.modelCalls.length, 0, "no model call for a non-member");
  const elsewhere = await offline(() => handleStrategyRequest(parseStrategyRequest({ action: "strategy_plan", workspace_id: OTHER, walk_id: "w", query: OPEN_QUERY })!, harness(reading()).d));
  assertEquals(elsewhere.status, 403, "a workspace not allow-listed by the installer is refused");
});

// ── L. Dashboard workflow initiation inherits the same Brain ────────────────

Deno.test("L. dashboard: the first workflow's inputs come from the same canonical Brain the planner reads", () => {
  // The shared branch's own Brain-targeting defaults (brainTargetingDefaults.ts), which the Dashboard and Workflows use.
  const d = workflowBrainValues("find_icp_accounts", PROFILE);
  assertEquals([d.industry, d.location, d.size, d.persona], ["Manufacturing, Distribution", "United States", "10–200", "Operations Director, VP Operations"]);
});

// ── M. Cost and execution safeguards ────────────────────────────────────────

Deno.test("M. safeguards: a member cannot approve; a forged or stale approval buys nothing; spend stays within the approved LeadOcean cap; zero Apify", async () => {
  const h = harness(reading());
  const { plan: p, body } = await plan(h, OPEN_QUERY, { max_leadocean_records: 8 });
  assert(p!.estimate.leadoceanRecords <= 8, `estimate within the record limit: ${p!.estimate.leadoceanRecords}`);
  const member = harness(reading(), { userId: "u-member" });
  assertEquals((await run(member, OPEN_QUERY, p!, body.approval_token, { max_leadocean_records: 8 })).status, 403);
  assertEquals((await run(h, OPEN_QUERY, { ...p!, planHash: "deadbeef" }, body.approval_token, { max_leadocean_records: 8 })).status, 409);
  assertEquals((await run(h, OPEN_QUERY, p!, "forged.token", { max_leadocean_records: 8 })).status >= 400, true);
  assertEquals(h.lo.calls.length, 0, "none of those bought anything");
  const ran = await run(h, OPEN_QUERY, p!, body.approval_token, { max_leadocean_records: 8 });
  assertEquals(ran.status, 200, JSON.stringify(ran.body).slice(0, 300));
  const spend = (ran.body as { spend: { leadoceanRecords: number; apifyUsd: number } }).spend;
  assert(spend.leadoceanRecords <= p!.estimate.leadoceanRecords, `${spend.leadoceanRecords} ≤ ${p!.estimate.leadoceanRecords}`);
  assertEquals(spend.apifyUsd, 0);
  assertEquals(h.lo.calls.length, 1, "one LeadOcean search");
  assert(h.lo.calls.every((c) => new URL(c.url).pathname === "/v1/search"));
  // The same approval again (a retry, a second click): never more than the approval in TOTAL.
  await run(h, OPEN_QUERY, p!, body.approval_token, { max_leadocean_records: 8 });
  const total = [...(h.d.ledger as unknown as { entries: Map<string, { provider: string; reserved: number; actual: number | null; state: string }> }).entries.values()]
    .filter((e) => e.provider === "leadocean" && e.state !== "released").reduce((n, e) => n + (e.actual ?? e.reserved), 0);
  assert(total <= p!.estimate.leadoceanRecords, `cumulative LeadOcean records ${total} ≤ approved ${p!.estimate.leadoceanRecords}`);
});


// ── N. Signal → ATLAS handoff at the EXECUTION boundary (SignalAtlasHandoffV1) ──────────────


/** The canonical Kestrel row as stored, in the planning workspace (the hosted row lives in LISA Fixture Lab). */
type Obj = Record<string, unknown>;
const kestrelIn = (ws: string) => ({ ...KESTREL_ROW, workspace_id: ws });
const withSignals = (h: H, rows: Record<string, unknown>[], syntheticOnly: string[] = []) => {
  const loads: string[] = [];
  h.d.loadSignal = (ws, id) => { loads.push(`${ws}:${id}`); return Promise.resolve((rows.find((r) => r.workspace_id === ws && r.id === id) ?? null) as never); };
  h.d.syntheticOnlyWorkspaces = new Set(syntheticOnly);
  return loads;
};

Deno.test("N1. handoff: the canonical Kestrel row is loaded by id in THIS workspace; ids, evidence and all five relevance contributions are carried; fixture → dry run only", async () => {
  const h = harness(reading());
  const loads = withSignals(h, [kestrelIn(NW)]);
  const { body } = await plan(h, OPEN_QUERY, { signal_id: KESTREL_ID });
  const ho = body.handoff as { workspace_id: string; signal_id: string; is_fixture: boolean; mode: string; requires_approval: boolean; evidence: unknown[]; icp_relevance: { reasons: unknown[] } };
  assertEquals(loads, [`${NW}:${KESTREL_ID}`]);
  assertEquals([ho.workspace_id, ho.signal_id, ho.is_fixture, ho.mode, ho.requires_approval], [NW, KESTREL_ID, true, "dry_run_only", true]);
  assertEquals(ho.evidence.length, 3, "every recorded evidence row is carried");
  assertEquals(ho.icp_relevance.reasons.length, 5, "all five relevance contributions are carried");
  assertEquals((body.dryRunOnly as { source: string }).source, "fixture_signal");
});

Deno.test("N2. handoff: a fixture plan never reaches a provider — the run is refused at the execution boundary, zero LeadOcean and zero Apify calls", async () => {
  const h = harness(reading());
  withSignals(h, [kestrelIn(NW)]);
  const { plan: p, body } = await plan(h, OPEN_QUERY, { signal_id: KESTREL_ID });
  const r = await run(h, OPEN_QUERY, p!, body.approval_token, { signal_id: KESTREL_ID });
  assertEquals([r.status, (r.body as Obj).stage, (r.body as Obj).code], [409, "execution", "synthetic_dry_run"]);
  assertEquals([h.lo.calls.length, h.apifyCalls, h.tables.leads.length], [0, 0, 0], "no provider call, nothing persisted");
});

Deno.test("N3. handoff: fixture status cannot be stripped — the client sends only an id; dropping it at run time is a different plan (409 plan_changed)", async () => {
  const h = harness(reading());
  withSignals(h, [kestrelIn(NW)]);
  const { plan: p, body } = await plan(h, OPEN_QUERY, { signal_id: KESTREL_ID });
  const stripped = await run(h, OPEN_QUERY, p!, body.approval_token);
  assertEquals([stripped.status, (stripped.body as Obj).code], [409, "plan_changed"]);
  assertEquals(h.lo.calls.length, 0);
  assertEquals(parseStrategyRequest({ action: "strategy_plan", workspace_id: NW, walk_id: "w", query: "q", signal_id: "kestrel; is_fixture=false" }), null, "only a uuid is accepted");
});

Deno.test("N4. handoff: workspace and signal stay bound — another workspace's signal is not found; a synthetic-only workspace never runs", async () => {
  const h = harness(reading());
  withSignals(h, [kestrelIn(OTHER)]);
  const { body } = await plan(h, OPEN_QUERY, { signal_id: KESTREL_ID });
  assertEquals((body as Obj).code, "signal_not_found");
  const lab = harness(reading());
  withSignals(lab, [], [NW]);
  const { plan: p, body: b2 } = await plan(lab, OPEN_QUERY);
  assertEquals((b2.dryRunOnly as { source: string }).source, "synthetic_workspace");
  const r = await run(lab, OPEN_QUERY, p!, b2.approval_token);
  assertEquals([r.status, (r.body as Obj).code, lab.lo.calls.length], [409, "synthetic_dry_run", 0]);
});

Deno.test("N5. handoff: a REAL signal proposes, runs within its approval, and the run plan records the source signal", async () => {
  const h = harness(reading());
  const real = { ...kestrelIn(NW), id: "5c0ffee0-0000-4000-8000-000000000001", provider: "lisa", source_url: "https://news.northwind-real.com/a",
    subject_key: "acme-industrial.com", normalized_value: { ...KESTREL_ROW.normalized_value, company_name: "Acme Industrial", company_domain: "acme-industrial.com",
      summary: "Acme Industrial opens a plant", lisa: { ...KESTREL_ROW.normalized_value.lisa, company: { name: "Acme Industrial", domain: "acme-industrial.com" },
        description: "Acme Industrial opens a plant", evidence: [{ url: "https://news.northwind-real.com/a", excerpt: "Acme opens a plant", source_type: "news" }] } } };
  withSignals(h, [real]);
  const recorded: unknown[] = [];
  const rec = h.d.recordRunPlan!; h.d.recordRunPlan = (p) => { recorded.push(p.signal); return rec(p); };
  const { plan: p, body } = await plan(h, OPEN_QUERY, { signal_id: real.id });
  assertEquals([(body.handoff as Obj).is_fixture, (body.handoff as Obj).mode, "dryRunOnly" in body], [false, "proposal", false]);
  const r = await run(h, OPEN_QUERY, p!, body.approval_token, { signal_id: real.id });
  assertEquals(r.status, 200);
  assertEquals(recorded, [{ id: real.id, kind: "expansion" }]);
  assertEquals(h.apifyCalls, 0);
  // D1 / ORION §5: EVERY hand-off lead carries the canonical signal id (ORION links the trigger by it).
  assert(h.tables.leads.length > 0, "the hand-off persisted leads");
  // It is a signal_events id, and lead_candidates.signal_id references the legacy `signals` table: the
  // real schema refuses it there (Brain TEST 2026-12-25), so it is stored in the lead's provenance.
  assertEquals(h.tables.leads.map((l) => leadSourceSignalId(l as Row)), h.tables.leads.map(() => real.id));
  assertEquals(h.tables.leads.map((l) => (l as Row).signal_id ?? null), h.tables.leads.map(() => null));
});

Deno.test("N6. fictional companies never reach a provider: .example / .test / .invalid domains are dry run only", () => {
  const spec = (v: string[]) => ({ requirements: { hard: [{ key: "known_companies", values: v }] } });
  assertEquals(syntheticReason({ handoff: null, syntheticOnly: false, spec: spec(["kestrel-fixture.example.test"]) })?.source, "fictional_company");
  assertEquals(syntheticReason({ handoff: null, syntheticOnly: false, spec: spec(["acme.invalid/careers"]) })?.source, "fictional_company");
  assertEquals(syntheticReason({ handoff: null, syntheticOnly: false, spec: spec(["acme-industrial.com"]) }), null);
});

Deno.test("O. installer profile: Northwind may discover through LeadOcean; LISA Fixture Lab is synthetic-only and enables no provider", () => {
  const NWH = "b808bdab-224a-4dff-84e1-35273cd2b2d7", LAB = "88def1a7-a9b8-4445-9ea1-f42aece359bb";
  const both = installerProfile(INSTALLER, { discovery: NWH, synthetic: LAB });
  assertEquals([both.LEAD_PIPELINE_WORKSPACES, both.PROVIDER_DISCOVERY_WORKSPACES, both.ATLAS_SYNTHETIC_ONLY_WORKSPACES, both.PROVIDER_LEADOCEAN_ENABLED], [`${NWH},${LAB}`, NWH, LAB, "true"]);
  assertEquals(Object.keys(both).some((k) => /APIFY|APOLLO|LISA_/.test(k)), false, "no Apify, Apollo or LISA flag is written");
  assertEquals("LEADOCEAN_COMMERCIAL_TERMS_CONFIRMED" in both, false, "terms only on the owner's statement");
  const lab = installerProfile(INSTALLER, { synthetic: LAB });
  assertEquals([lab.ATLAS_SYNTHETIC_ONLY_WORKSPACES, "PROVIDER_LEADOCEAN_ENABLED" in lab, "PROVIDER_DISCOVERY_WORKSPACES" in lab], [LAB, false, false]);
});

Deno.test("P. provenance: the Company Brain's 10–200 size is attributed to the Brain, never to GPT; 'industrial distribution' stays one phrase", async () => {
  const h = harness(reading());
  const { body } = await plan(h, OPEN_QUERY);
  const entries = ((body.provenance ?? {}) as { entries?: { group: string; label: string; value: string }[] }).entries ?? [];
  const sized = entries.filter((e) => /size|employee/i.test(e.label));
  assert(sized.length > 0, `a size requirement is listed: ${JSON.stringify(entries.map((e) => `${e.group}: ${e.label}`))}`);
  assertEquals(sized.map((e) => e.group).filter((g) => g === "gpt_inferred"), [], `size from the Brain is not GPT-inferred: ${JSON.stringify(sized)}`);
  const sf = ((body.provenance ?? {}) as { searchFor?: { required: string[]; preferred: string[] } }).searchFor;
  assertFalse(JSON.stringify(sf ?? {}).match(/GPT/i) !== null);
});

Deno.test("P2. multiword industry: 'industrial distribution' stays ONE phrase in the plan; LeadOcean is never sent a split or invented industry label", async () => {
  const q = "Find 5 industrial distribution companies in the United States.";
  const h = harness(reading({ industries: [{ span: "industrial distribution", industry: "industrial distribution", necessity: "required" }],
    places: [{ span: "United States", place: "united states", other_place: null, scope: "headquarters", necessity: "required" }] }));
  const { plan: p, body } = await plan(h, q);
  const labels = ((body.provenance ?? {}) as { entries?: { label: string; value: string }[] }).entries?.map((e) => `${e.label} | ${e.value}`) ?? [];
  assert(labels.some((l) => /industrial distribution/i.test(l)), `the phrase is listed: ${JSON.stringify(labels)}`);
  assertFalse(labels.some((l) => /\bindustrial\b/i.test(l) && !/industrial distribution/i.test(l)), `no split 'industrial': ${JSON.stringify(labels)}`);
  assertEquals(p?.status, "ready", JSON.stringify(body).slice(0, 300));
  await run(h, q, p!, body.approval_token);
  assert(h.lo.calls.length > 0, "LeadOcean (mocked) was called");
  const sent = JSON.stringify(h.lo.calls);
  assertFalse(/"industrial"/i.test(sent), `LeadOcean was not sent a split industry: ${sent.slice(0, 400)}`);
  // LeadOcean's industry filter is a CLOSED list of 534 labels and "industrial distribution" is not one:
  // no industry filter is invented; the phrase is checked on every returned company instead.
  assertFalse(/industrial distribution/i.test(sent), "no non-label industry is sent as if it were a LeadOcean label");
});

// ── Q. The first Northwind acceptance request, end to end (mocked LeadOcean) ─────────────

const NORTHWIND_ASK = "Find 5 US manufacturing companies matching our Company Brain, with 10–200 employees, preferably showing expansion or hiring activity. Prepare the discovery plan first.";
const northwindReading = () => reading({
  industries: [{ span: "manufacturing", industry: "manufacturing", necessity: "required" }],
  places: [{ span: "US", place: "united states", other_place: null, scope: "headquarters", necessity: "required" }],
  signals: [{ span: "expansion", kind: "expansion", necessity: "preferred" }, { span: "hiring activity", kind: "hiring", necessity: "preferred" }],
}, { company_size: { min: 10, max: 200, necessity: "required", span: "10–200 employees" } });

Deno.test("Q1. plan first: Brain-inherited, LeadOcean only (Apify 0), hiring/expansion preferences, limitations disclosed, approval required, NO provider call", async () => {
  const h = harness(northwindReading(), { memory: [memory("Crypto")] });
  const { r, body, plan: p } = await plan(h, NORTHWIND_ASK, { max_leadocean_records: 10 });
  assertEquals(r.status, 200, JSON.stringify(body).slice(0, 300));
  assertEquals([p!.status, p!.strategy, p!.steps.every((s) => (s.provider ?? s.capability.split(".")[0]) === "leadocean")], ["ready", "leadocean_only", true]);
  assertEquals(p!.estimate.apifyUsd, 0, "Apify allocation is zero");
  assert(p!.estimate.leadoceanRecords <= 10, "within the record limit");
  const prov = ((body.provenance ?? {}) as { entries?: { group: string; label: string; necessity: string }[] }).entries ?? [];
  const lbl = prov.map((e) => `${e.group}|${e.necessity}|${e.label}`);
  assert(lbl.some((l) => /request\|mandatory\|.*manufactur/i.test(l)), `manufacturing from the request: ${JSON.stringify(lbl)}`);
  assert(lbl.some((l) => /size|employee/i.test(l)), `size listed: ${JSON.stringify(lbl)}`);
  assert(lbl.some((l) => /crypto/i.test(l) && /brain_memory|brain_default/.test(l)), `the approved crypto exclusion is included: ${JSON.stringify(lbl)}`);
  assert(lbl.filter((l) => /hiring|expansion/i.test(l)).every((l) => !/\|mandatory\|/.test(l)), `hiring/expansion are preferences: ${JSON.stringify(lbl)}`);
  assert(p!.limitations.length > 0, "what LeadOcean cannot prove is disclosed");
  assert(typeof body.approval_token === "string", "a signed approval is required to run");
  assertEquals([h.lo.calls.length, h.apifyCalls, h.tables.leads.length], [0, 0, 0], "planning calls no provider and writes nothing");
});

// Hosted acceptance V6 (2026-12-02): the LIVE reading filed "matching our Company Brain" as a
// REQUIRED unsupported item and the plan was refused ("a required requirement no approved tool can
// check"). Q1 above uses a reading that leaves the phrase out, so it could not catch that.
const northwindLiveReading = () => {
  const r = northwindReading();
  (r.understanding as { unsupported: { span: string; why: string }[] }).unsupported = [{ span: "matching our Company Brain", why: "no field for the company's own targeting profile" }];
  return r;
};

Deno.test("Q1b. live-shaped reading: 'matching our Company Brain' is the Brain the plan applies, not an uncheckable requirement — plan ready, LeadOcean only, crypto excluded", async () => {
  const h = harness(northwindLiveReading(), { memory: [memory("Crypto")] });
  const { r, body, plan: p, contract } = await plan(h, NORTHWIND_ASK, { max_leadocean_records: 10 });
  assertEquals(r.status, 200, JSON.stringify(body).slice(0, 400));
  assertEquals([p!.status, p!.strategy], ["ready", "leadocean_only"]);
  assertEquals(p!.estimate.apifyUsd, 0);
  assertFalse(contract!.requirements.some((x) => x.dimension === "unsupported"), `no "Not checked" item: ${JSON.stringify(contract!.requirements.map((x) => x.id))}`);
  assertEquals((contract!.mergedDuplicates ?? []).filter((m) => m.kind === "brain_reference").map((m) => m.span), ["matching our Company Brain"], "the phrase is recorded, never dropped");
  const lbl = (((body.provenance ?? {}) as { entries?: { group: string; label: string }[] }).entries ?? []).map((e) => `${e.group}|${e.label}`);
  assert(lbl.some((l) => /crypto/i.test(l) && /brain_memory|brain_default/.test(l)), `the approved crypto exclusion is applied: ${JSON.stringify(lbl)}`);
  assert(typeof body.approval_token === "string", "a signed approval is still required");
  assertEquals([h.lo.calls.length, h.apifyCalls, h.tables.leads.length], [0, 0, 0]);
});

Deno.test("Q1c. 'matching our Company Brain' with no Brain for the workspace: asks what to match, never plans as if the Brain applied", async () => {
  const h = harness(northwindLiveReading());
  h.brain.company_brain.splice(0, h.brain.company_brain.length, ...h.brain.company_brain.filter((x) => x.workspace_id !== NW));
  const { body, plan: p } = await plan(h, NORTHWIND_ASK, { max_leadocean_records: 10 });
  assertEquals(p, undefined, `no plan: ${JSON.stringify(body).slice(0, 300)}`);
  assert(JSON.stringify(body).includes(BRAIN_EMPTY_QUESTION), `the Brain question is asked: ${JSON.stringify(body).slice(0, 400)}`);
  assertEquals([h.lo.calls.length, h.apifyCalls], [0, 0]);
});

// ATLAS acceptance 2026-12-03: the owner's wording. "Do not execute it yet" was read as a company exclusion
// ("Which companies or roles should be excluded?"), and "matching our Company Brain" as an uncheckable requirement.
const OWNER_ASK = "@ATLAS Find 5 US manufacturing companies matching our Company Brain, with 10–200 employees, preferably showing expansion or hiring activity. Prepare a discovery plan using LeadOcean only. Do not execute it yet.";

Deno.test("Q1d. the owner's wording ('LeadOcean only. Do not execute it yet.') plans: LeadOcean only, Apify 0, crypto excluded, approval required, nothing called", async () => {
  const h = harness(northwindLiveReading(), { memory: [memory("Crypto")] });
  const { r, body, plan: p } = await plan(h, OWNER_ASK, { max_leadocean_records: 10 });
  assertEquals(r.status, 200, JSON.stringify(body).slice(0, 400));
  assertEquals([p!.status, p!.strategy, p!.estimate.apifyUsd], ["ready", "leadocean_only", 0]);
  const lbl = (((body.provenance ?? {}) as { entries?: { group: string; label: string }[] }).entries ?? []).map((e) => `${e.group}|${e.label}`);
  assert(lbl.some((l) => /crypto/i.test(l) && /brain_memory|brain_default/.test(l)), JSON.stringify(lbl));
  assert(typeof body.approval_token === "string");
  assertEquals([h.lo.calls.length, h.apifyCalls, h.tables.leads.length], [0, 0, 0]);
});

// FINDING D: "LeadOcean only" in the request selects the strategy — with NO strategy and no review-only flag
// sent by the client (the card left on Auto). Bound to the contract hash, the plan hash and the approval.
const AUTO = { strategy: undefined, allow_review_only: false } as const;

Deno.test("Q1e. 'LeadOcean only' in the request selects leadocean_only on Auto; hashed in the contract; the approved run uses LeadOcean alone", async () => {
  const h = harness(northwindLiveReading(), { memory: [memory("Crypto")] });
  const { r, body, plan: p, contract } = await plan(h, OWNER_ASK, { max_leadocean_records: 10, ...AUTO });
  assertEquals(r.status, 200, JSON.stringify(body).slice(0, 400));
  assertEquals([p!.status, p!.strategy, (p as unknown as { selectedBy: string }).selectedBy, p!.estimate.apifyUsd], ["ready", "leadocean_only", "request", 0]);
  assertEquals(contract!.providerConstraint, { provider: "leadocean", span: "LeadOcean only" });
  assertEquals([h.lo.calls.length, h.apifyCalls], [0, 0], "planning calls nothing");
  const ran = await run(h, OWNER_ASK, p!, body.approval_token, { max_leadocean_records: 10, ...AUTO });
  assertEquals(ran.status, 200, JSON.stringify(ran.body).slice(0, 300));
  assert(h.lo.calls.length > 0 && h.apifyCalls === 0, "LeadOcean alone ran; Apify never");
});

Deno.test("Q1f. the restriction is part of what is approved: a different provider choice is refused; dropping the restriction is a different plan", async () => {
  const h = harness(northwindLiveReading(), { memory: [memory("Crypto")] });
  const conflict = await plan(h, OWNER_ASK, { max_leadocean_records: 10, strategy: "apify_only", allow_review_only: false });
  assertEquals([conflict.r.status, (conflict.body as { code?: string }).code], [409, "provider_constraint"]);
  const { plan: p, body } = await plan(h, OWNER_ASK, { max_leadocean_records: 10, ...AUTO });
  const without = OWNER_ASK.replace(" using LeadOcean only", "");
  const other = await plan(harness(northwindLiveReading(), { memory: [memory("Crypto")] }), without, { max_leadocean_records: 10, strategy: "leadocean_only", allow_review_only: true });
  assert(other.plan!.planHash !== p!.planHash, "the restriction changes the contract hash and so the plan hash");
  // A run is rebuilt from the SIGNED contract, never the text sent at run time: asking for Apify then is
  // refused, and dropping the words cannot drop the restriction.
  const swapped = await run(h, OWNER_ASK, p!, body.approval_token, { max_leadocean_records: 10, strategy: "apify_only", allow_review_only: false });
  assertEquals([swapped.status, (swapped.body as { code?: string }).code], [409, "provider_constraint"]);
  assertEquals([h.lo.calls.length, h.apifyCalls], [0, 0], "nothing bought");
  const stripped = await run(h, without, p!, body.approval_token, { max_leadocean_records: 10, ...AUTO });
  assertEquals((stripped.body as { strategy?: string }).strategy, "leadocean_only", "the approved restriction still governs the run");
  assertEquals(h.apifyCalls, 0);
});

Deno.test("Q1g. 'LeadOcean only' with LeadOcean unavailable: the plan is blocked with the reason — never another provider", async () => {
  const h = harness(northwindLiveReading(), { memory: [memory("Crypto")], env: installerEnv(NW, false) });
  const { body, plan: p } = await plan(h, OWNER_ASK, { max_leadocean_records: 10, ...AUTO });
  assertEquals([p?.status, p?.strategy ?? null, p?.estimate.apifyUsd ?? 0], ["blocked", null, 0], JSON.stringify(body).slice(0, 300));
  assert(/leadocean_only/i.test(String(p?.blockedReason)) && /leadocean/i.test(String(p?.blockedReason)), String(p?.blockedReason));
  assertEquals(body.approval_token ?? null, null, "nothing to approve");
  assertEquals([h.lo.calls.length, h.apifyCalls], [0, 0]);
});

Deno.test("Q1h. no provider named: the normal strategy choice is unchanged (no restriction in the contract)", async () => {
  const h = harness(northwindLiveReading(), { memory: [memory("Crypto")] });
  const { contract, plan: p } = await plan(h, NORTHWIND_ASK, { max_leadocean_records: 10, ...AUTO });
  assertEquals(contract?.providerConstraint, undefined);
  assert((p as unknown as { selectedBy: string | null })?.selectedBy !== "request");
});

Deno.test("Q2. approved mocked run: LeadOcean only, normalized + de-duplicated, crypto screened out, leads persisted to THIS workspace as test data; provider error recovers on re-plan", async () => {
  const h = harness(northwindReading(), { memory: [memory("Crypto")] });
  const { plan: p, body } = await plan(h, NORTHWIND_ASK, { max_leadocean_records: 10 });
  const r = await run(h, NORTHWIND_ASK, p!, body.approval_token, { max_leadocean_records: 10 });
  assertEquals(r.status, 200, JSON.stringify(r.body).slice(0, 300));
  assertEquals([h.lo.calls.length > 0, h.apifyCalls], [true, 0]);
  const leadNames = h.tables.leads.map((l) => String((l as Row).company_name ?? (l as Row).name ?? "")).join(" | ");
  assertFalse(/coinvault/i.test(leadNames), `the approved crypto exclusion screened Coinvault out: ${leadNames}`);
  assertEquals(h.tables.accounts.filter((a) => /lakeside/i.test(String((a as Row).name))).length, 1, "one company, one account");
  assert(h.tables.leads.every((l) => (l as Row).workspace_id === NW), "persisted to this workspace only");
  assert(h.tables.accounts.every((a) => /\.example$/.test(String((a as Row).domain ?? ""))), "mocked records are identifiable test data (.example)");
  // "Refresh": a second read of the same tables returns the same leads (no duplicate writes on re-run).
  const before = h.tables.leads.length;
  await run(h, NORTHWIND_ASK, p!, body.approval_token, { max_leadocean_records: 10 });
  assertEquals(h.tables.leads.length, before, "the same approval run again writes nothing twice");
  // Provider error: refused/failed with a reason, nothing persisted; a fresh plan then succeeds.
  const bad = harness(northwindReading(), { loStatus: 500 });
  const b = await plan(bad, NORTHWIND_ASK, { max_leadocean_records: 10 });
  const failed = await run(bad, NORTHWIND_ASK, b.plan!, b.body.approval_token, { max_leadocean_records: 10 });
  assert(failed.status >= 400 || /fail|error|blocked/i.test(JSON.stringify((failed.body as Row).outcome ?? {})), `a provider error is reported: ${JSON.stringify(failed.body).slice(0, 200)}`);
  assertEquals(bad.tables.leads.length, 0, "nothing persisted from a failed provider call");
});

// Finding D, no fallback: Q1g's plan would be blocked even WITHOUT the restriction (nothing else is feasible
// in this harness), so it cannot tell "restricted" from "nothing available". Here the restriction must be what
// blocks: the plan is held to the FORCED strategy (strategy.ts: a forced strategy that cannot run blocks — it is
// never swapped), even with Apify enabled and invocable. Nothing is called.
Deno.test("Q1i. 'LeadOcean only' with LeadOcean unavailable and Apify enabled: held to leadocean_only and blocked, never re-chosen", async () => {
  const env = { ...installerEnv(NW, false), PROVIDER_APIFY_DISCOVERY_ENABLED: "true" };
  const h = harness(northwindLiveReading(), { memory: [memory("Crypto")], env });
  (h.d as { apifyFor: unknown }).apifyFor = () => ({ apify: () => { h.apifyCalls++; return Promise.reject(new Error("planning must not call Apify")); }, apifyRuns: null });
  const { body, plan: p, contract } = await plan(h, OWNER_ASK, { max_leadocean_records: 10, max_apify_usd: 5, ...AUTO });
  assertEquals(contract?.providerConstraint?.provider, "leadocean");
  assertEquals([p?.status, p?.strategy ?? null], ["blocked", null], JSON.stringify(body).slice(0, 400));
  assert(/^the requested strategy leadocean_only cannot run/.test(String(p?.blockedReason)), `forced, not auto-chosen: ${p?.blockedReason}`);
  assertEquals(body.approval_token ?? null, null, "nothing to approve");
  assertEquals([h.lo.calls.length, h.apifyCalls], [0, 0]);
});

// ── HOSTED ACCEPTANCE 2026-12-03 (49df27c1, lead-pipeline v5, Northwind) ─────────────────────────
// The hosted strategy_plan for this wording answered 422 not_approvable: "a required requirement no
// approved tool can check: LeadOcean-only …; … Planning only …". lead-pipeline neither returns nor logs
// the raw model reading; these readings reproduce it from that hosted response, which quotes the
// model's two `understanding.unsupported` spans verbatim ("Not checked: <span>"). The provider
// restriction and the run instruction were filed as company properties.
const HOSTED_SHORT_ASK = "Create a LeadOcean-only discovery plan for 5 US manufacturing companies with 10–200 employees. Planning only.";
const hostedShortReading = (unsupported: { span: string; why: string }[] = [
  { span: "LeadOcean-only", why: "no field for the data provider to use" },
  { span: "Planning only", why: "no field for planning without execution" },
]) => {
  const r = reading({
    industries: [{ span: "manufacturing", industry: "manufacturing", necessity: "required" }],
    places: [{ span: "US", place: "united states", other_place: null, scope: "headquarters", necessity: "required" }],
  }, { company_size: { min: 10, max: 200, necessity: "required", span: "10–200 employees" } });
  (r.understanding as { unsupported: { span: string; why: string }[] }).unsupported = unsupported;
  return r;
};

Deno.test("Q3a. hosted reading: 'LeadOcean-only' is the provider restriction and 'Planning only' a run instruction — not company requirements; plan ready, LeadOcean only, approval required, nothing called", async () => {
  const h = harness(hostedShortReading(), { memory: [memory("Crypto")] });
  const { r, body, plan: p, contract } = await plan(h, HOSTED_SHORT_ASK, { max_leadocean_records: 10, ...AUTO });
  assertEquals(r.status, 200, JSON.stringify(body).slice(0, 500));
  assertEquals([p!.status, p!.strategy, (p as unknown as { selectedBy: string }).selectedBy, p!.estimate.apifyUsd], ["ready", "leadocean_only", "request", 0]);
  assertFalse(contract!.requirements.some((x) => x.dimension === "unsupported"), `no "Not checked" item: ${JSON.stringify(contract!.requirements.map((x) => x.id))}`);
  assertEquals(contract!.providerConstraint, { provider: "leadocean", span: "LeadOcean-only" });
  const merged = (contract!.mergedDuplicates ?? []).map((m) => `${m.kind}|${m.span}`);
  assertEquals(merged.filter((m) => /provider_constraint|execution_instruction/.test(m)).sort(), ["execution_instruction|Planning only", "provider_constraint|LeadOcean-only"], "both are recorded, never dropped");
  // The company criteria are unchanged: manufacturing, US HQ, 10–200 stay REQUIRED.
  const req = contract!.requirements.filter((x) => x.necessity === "required").map((x) => x.id).join(" ");
  for (const k of ["industry", "geography", "company_size"]) assert(req.includes(k), `${k} required: ${req}`);
  assert(typeof body.approval_token === "string", "planning only: a signed approval is still required to run");
  assertEquals([h.lo.calls.length, h.apifyCalls, h.tables.leads.length], [0, 0, 0], "planning calls nothing and writes nothing");
});

Deno.test("Q3b. hosted reading, LeadOcean unavailable and Apify enabled: blocked SOLELY because LeadOcean cannot run — no Apify fallback, nothing to approve", async () => {
  const env = { ...installerEnv(NW, false), PROVIDER_APIFY_DISCOVERY_ENABLED: "true" };
  const h = harness(hostedShortReading(), { memory: [memory("Crypto")], env });
  (h.d as { apifyFor: unknown }).apifyFor = () => ({ apify: () => { h.apifyCalls++; return Promise.reject(new Error("planning must not call Apify")); }, apifyRuns: null });
  const { body, plan: p } = await plan(h, HOSTED_SHORT_ASK, { max_leadocean_records: 10, max_apify_usd: 5, ...AUTO });
  assertEquals([p?.status, p?.strategy ?? null], ["blocked", null], JSON.stringify(body).slice(0, 400));
  assert(/^the requested strategy leadocean_only cannot run: leadocean/.test(String(p?.blockedReason)), String(p?.blockedReason));
  assertFalse(/Not checked|no approved tool can check/i.test(JSON.stringify(body)), "no unsupported-requirement refusal");
  assertEquals(body.approval_token ?? null, null);
  assertEquals([h.lo.calls.length, h.apifyCalls], [0, 0]);
});

Deno.test("Q3c. genuine unsupported company requirements still refuse; ambiguous provider words are not reclassified", async () => {
  // A real company property no tool can check stays a REQUIRED blocker, next to the reclassified items.
  const q1 = "Create a LeadOcean-only discovery plan for 5 US manufacturing companies with 10–200 employees that are owned by their founders. Planning only.";
  const a = await plan(harness(hostedShortReading([{ span: "LeadOcean-only", why: "provider" }, { span: "owned by their founders", why: "no ownership field" }, { span: "Planning only", why: "no field" }])), q1, { max_leadocean_records: 10, ...AUTO });
  assertEquals((a.body as { status?: string }).status, "not_approvable", JSON.stringify(a.body).slice(0, 300));
  const reasons = ((a.body as { reasons?: string[] }).reasons ?? []).join(" | ");
  assert(/owned by their founders/.test(reasons), reasons);
  assertFalse(/LeadOcean-only|Planning only/.test(reasons), `only the genuine requirement refuses: ${reasons}`);
  // Two providers named positively: no restriction is read, so the provider words are not explained away.
  const q2 = "Use LeadOcean only for companies and Apify for job posts: 5 US manufacturing companies with 10–200 employees.";
  const b = await plan(harness(hostedShortReading([{ span: "LeadOcean only for companies", why: "provider" }])), q2, { max_leadocean_records: 10, ...AUTO });
  assertEquals((b.body as { status?: string }).status, "not_approvable", JSON.stringify(b.body).slice(0, 300));
  // A run instruction carrying a company property is not a run instruction.
  const q3 = "Create a discovery plan for 5 US manufacturing companies with 10–200 employees. Do not include public companies.";
  const c = await plan(harness(hostedShortReading([{ span: "Do not include public companies", why: "no ownership field" }])), q3, { max_leadocean_records: 10, ...AUTO });
  // Still refused (the existing exclusion question answers first): never planned as if it were a run instruction.
  assertEquals(c.plan, undefined, JSON.stringify(c.body).slice(0, 300));
  assert(["not_approvable", "needs_clarification"].includes(String((c.body as { status?: string }).status)), JSON.stringify(c.body).slice(0, 300));
});

// ── COMBINED ACCEPTANCE (integration of f9ce0e3e on 44f59b53, 2026-12-03) ────────────────────────
// The owner's LONG wording, with every instruction phrase misfiled the way the hosted model files them
// (Q3a covered the short wording; Q1d only the Brain phrase). Each spelling of the provider/run words.
const ownerMisfiled = (provider: string, run: string) => {
  const r = northwindReading();
  (r.understanding as { unsupported: { span: string; why: string }[] }).unsupported = [
    { span: "matching our Company Brain", why: "no field for the company's own targeting profile" },
    { span: provider, why: "no field for the data provider" },
    { span: run, why: "no field for planning without execution" },
  ];
  return r;
};

Deno.test("Q4a. long wording, all instruction phrases misfiled: plan ready, LeadOcean only, Apify 0, hiring/expansion preferred, crypto + consumer retail excluded, approval required, nothing called", async () => {
  for (const [prov, runWords] of [["using LeadOcean only", "Do not execute it yet"], ["LeadOcean only", "Do not execute it yet."], ["discovery plan using LeadOcean only", "do not execute it yet"]]) {
    const h = harness(ownerMisfiled(prov, runWords), { memory: [memory("Crypto")] });
    const { r, body, plan: p, contract } = await plan(h, OWNER_ASK, { max_leadocean_records: 10, ...AUTO });
    assertEquals(r.status, 200, `${prov} / ${runWords}: ${JSON.stringify(body).slice(0, 400)}`);
    assertEquals([p!.status, p!.strategy, (p as unknown as { selectedBy: string }).selectedBy, p!.estimate.apifyUsd], ["ready", "leadocean_only", "request", 0]);
    assertFalse(contract!.requirements.some((x) => x.dimension === "unsupported"), `${prov}: no "Not checked" item`);
    assertEquals((contract!.mergedDuplicates ?? []).map((m) => m.kind).filter(Boolean).sort(), ["brain_reference", "execution_instruction", "provider_constraint"], `${prov}: all recorded`);
    const ids = reqIds(contract);
    assert(ids.some((i) => /exclusion:industry:consumer_retail/.test(i)), `profile exclusion: ${ids}`);
    const lbl = (((body.provenance ?? {}) as { entries?: { group: string; label: string; necessity: string }[] }).entries ?? []).map((e) => `${e.group}|${e.necessity}|${e.label}`);
    assert(lbl.some((l) => /crypto/i.test(l)), `memory exclusion: ${JSON.stringify(lbl)}`);
    assert(lbl.filter((l) => /hiring|expansion/i.test(l)).every((l) => !/\|mandatory\|/.test(l)), "preferences stay preferences");
    assert(typeof body.approval_token === "string", "a signed approval is required to run");
    assertEquals([h.lo.calls.length, h.apifyCalls, h.tables.leads.length], [0, 0, 0]);
  }
});

Deno.test("Q4b. Brain TEST today (LeadOcean not connected, Apify enabled): BOTH wordings are blocked solely by provider availability — no semantic refusal, no fallback, nothing to approve", async () => {
  const env = { ...installerEnv(NW, false), PROVIDER_APIFY_DISCOVERY_ENABLED: "true" };
  for (const [ask, reading] of [[OWNER_ASK, ownerMisfiled("using LeadOcean only", "Do not execute it yet")], [HOSTED_SHORT_ASK, hostedShortReading()]] as const) {
    const h = harness(reading, { memory: [memory("Crypto")], env });
    (h.d as { apifyFor: unknown }).apifyFor = () => ({ apify: () => { h.apifyCalls++; return Promise.reject(new Error("must not call Apify")); }, apifyRuns: null });
    const { body, plan: p } = await plan(h, ask, { max_leadocean_records: 10, max_apify_usd: 5, ...AUTO });
    assertEquals([p?.status, p?.strategy ?? null], ["blocked", null], `${ask.slice(0, 30)}: ${JSON.stringify(body).slice(0, 400)}`);
    assert(/^the requested strategy leadocean_only cannot run: leadocean/.test(String(p?.blockedReason)), String(p?.blockedReason));
    assertFalse(/not_approvable|Not checked|no approved tool can check/i.test(JSON.stringify(body)), "no semantic refusal");
    assertEquals(body.approval_token ?? null, null);
    assertEquals([h.lo.calls.length, h.apifyCalls], [0, 0]);
  }
});

Deno.test("Q4c. a genuine unsupported MANDATORY requirement in the long wording still refuses, alongside the reclassified instructions", async () => {
  const ask = OWNER_ASK.replace("with 10–200 employees", "with 10–200 employees that are owned by their founders");
  const r = ownerMisfiled("using LeadOcean only", "Do not execute it yet");
  (r.understanding as { unsupported: { span: string; why: string }[] }).unsupported.push({ span: "owned by their founders", why: "no ownership field" });
  const h = harness(r, { memory: [memory("Crypto")] });
  const a = await plan(h, ask, { max_leadocean_records: 10, ...AUTO });
  assertEquals((a.body as { status?: string }).status, "not_approvable", JSON.stringify(a.body).slice(0, 300));
  const reasons = ((a.body as { reasons?: string[] }).reasons ?? []).join(" | ");
  assert(/owned by their founders/.test(reasons), reasons);
  assertFalse(/LeadOcean only|execute|Company Brain/.test(reasons), `only the genuine requirement refuses: ${reasons}`);
  assertEquals([h.lo.calls.length, h.apifyCalls], [0, 0]);
});

// ── HOSTED ACCEPTANCE 2026-12-03, after f9ce0e3e (lead-pipeline v6): the LONG prompt ─────────────
// Control: HOSTED_SHORT_ASK passes hosted (LeadOcean-only plan, blocked only because LeadOcean is
// disabled). The long prompt failed: the live reading quoted only the NOUN "Company Brain" as an
// unsupported item, and brainReferenceOnly accepted only the whole linked phrase ("matching our
// Company Brain"), so it became a REQUIRED "Not checked" requirement.
const hostedLongReading = (unsupported: { span: string; why: string }[] = [{ span: "Company Brain", why: "no field for the company's own targeting profile" }]) => {
  const r = northwindReading();
  (r.understanding as { unsupported: { span: string; why: string }[] }).unsupported = unsupported;
  return r;
};
const LONG_ASKS = [OWNER_ASK, NORTHWIND_ASK];

Deno.test("Q5a. hosted long reading: the bare noun 'Company Brain' is the Brain reference the plan applies — no 'Not checked' item; 10–200 employees stays REQUIRED", async () => {
  const h = harness(hostedLongReading(), { memory: [memory("Crypto")] });
  const { r, body, plan: p, contract } = await plan(h, OWNER_ASK, { max_leadocean_records: 10, ...AUTO });
  assertEquals(r.status, 200, JSON.stringify(body).slice(0, 500));
  assertEquals([p!.status, p!.strategy, p!.estimate.apifyUsd], ["ready", "leadocean_only", 0]);
  assertFalse(contract!.requirements.some((x) => x.dimension === "unsupported"), JSON.stringify(contract!.requirements.map((x) => x.id)));
  assertEquals((contract!.mergedDuplicates ?? []).filter((m) => m.kind === "brain_reference").map((m) => m.span), ["Company Brain"], "recorded, never dropped");
  const size = contract!.requirements.filter((x) => x.dimension === "company_size");
  assertEquals(size.map((x) => [x.necessity, x.origin.source]), [["required", "user_explicit"]], `the request's 10–200 is mandatory and the user's: ${JSON.stringify(size)}`);
  const lbl = (((body.provenance ?? {}) as { entries?: { group: string; necessity: string; label: string }[] }).entries ?? []).map((e) => `${e.group}|${e.necessity}|${e.label}`);
  assert(lbl.some((l) => /^request\|mandatory\|.*(size|employee)/i.test(l)), `size listed as mandatory from the request: ${JSON.stringify(lbl)}`);
  assert(lbl.filter((l) => /hiring|expansion/i.test(l)).every((l) => !/\|mandatory\|/.test(l)), `hiring/expansion stay preferences: ${JSON.stringify(lbl)}`);
  assert(lbl.some((l) => /crypto/i.test(l) && /brain_memory|brain_default/.test(l)), JSON.stringify(lbl));
  assert(typeof body.approval_token === "string");
  assertEquals([h.lo.calls.length, h.apifyCalls, h.tables.leads.length], [0, 0, 0]);
});

Deno.test("Q5b. both long wordings, LeadOcean unavailable: blocked only because LeadOcean cannot run (same as the short control)", async () => {
  for (const q of LONG_ASKS) {
    const env = { ...installerEnv(NW, false), PROVIDER_APIFY_DISCOVERY_ENABLED: "true" };
    const h = harness(hostedLongReading([{ span: "Company Brain", why: "x" }, { span: "our Company Brain", why: "x" }]), { memory: [memory("Crypto")], env });
    (h.d as { apifyFor: unknown }).apifyFor = () => ({ apify: () => { h.apifyCalls++; return Promise.reject(new Error("no Apify")); }, apifyRuns: null });
    const extra = q === OWNER_ASK ? AUTO : { strategy: "leadocean_only", allow_review_only: true };
    const { body, plan: p } = await plan(h, q, { max_leadocean_records: 10, max_apify_usd: 5, ...extra });
    assertEquals(p?.status, "blocked", `${q}: ${JSON.stringify(body).slice(0, 400)}`);
    assert(/leadocean_only cannot run: leadocean/.test(String(p?.blockedReason)), String(p?.blockedReason));
    assertFalse(/Not checked|no approved tool can check/i.test(JSON.stringify(body)), q);
    assertEquals([h.lo.calls.length, h.apifyCalls], [0, 0]);
  }
});

Deno.test("Q5c. a bare Brain noun is a reference only when the request links it ('matching our Company Brain'); otherwise, or with any other word, it still refuses", async () => {
  // No link in the request: "Company Brain" is not explained away.
  const q = "Find 5 US manufacturing companies with 10–200 employees and a Company Brain.";
  const a = await plan(harness(hostedLongReading()), q, { max_leadocean_records: 10 });
  assertEquals((a.body as { status?: string }).status, "not_approvable", JSON.stringify(a.body).slice(0, 300));
  // Linked in the request, but the item adds a company property: still blocking.
  const owned = OWNER_ASK.replace("matching our Company Brain", "matching our Company Brain owned by their founders");
  const b = await plan(harness(hostedLongReading([{ span: "Company Brain owned by their founders", why: "x" }])), owned, { max_leadocean_records: 10, ...AUTO });
  assertEquals((b.body as { status?: string }).status, "not_approvable", JSON.stringify(b.body).slice(0, 300));
});

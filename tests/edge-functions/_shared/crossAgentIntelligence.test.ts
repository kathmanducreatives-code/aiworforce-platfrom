// CROSS-AGENT INTELLIGENCE + ROUTING (Brain TEST acceptance, 2026-12-01). The hosted Kestrel fixture
// event (tests/edge-functions/_helpers/kestrelFixture.ts), the owner's EXACT prompts, the REAL
// pilot-chat handler on a fake network: no provider, no web, no paid call (an unexpected host throws).
import { assert, assertEquals, assertFalse, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { installFakeNetwork, type Row } from "../_helpers/fakeNetwork.ts";
import { CONVERSATION, modelRequest, sendTurn, SUPABASE_URL, WORKSPACE } from "../_helpers/pilotTurn.ts";
import { FIXTURE_BRAIN, KESTREL_ID, KESTREL_ROW, KESTREL_RUN } from "../_helpers/kestrelFixture.ts";
import { scoreContributions, signalBrief, type CanonicalSignalRow } from "../../../supabase/functions/_shared/signalHandoff.ts";
import { routeSpecialist } from "../../../supabase/functions/_shared/workforceRouting.ts";
import { assessQualification } from "../../../supabase/functions/_shared/specialistTurns.ts";
import { collectExecutiveContext } from "../../../supabase/functions/_shared/executiveBriefContext.ts";

Deno.env.set("LEAD_CREDIT_ENFORCEMENT", "observe");
Deno.env.set("MODEL_SPEND_ENFORCEMENT", "observe");
// Brain TEST's settings (evidence context ON, delegation OFF), set per turn and restored after —
// test files share one process, so a module-level env change would leak into other suites.
const BRAIN_TEST_ENV: Record<string, string> = { AGENTORY_ORION_EVIDENCE_CONTEXT: "true", AGENTORY_DELEGATION_ENABLED: "false" };
function withBrainTestEnv<T>(fn: () => Promise<T>): Promise<T> {
  const before = Object.fromEntries(Object.keys(BRAIN_TEST_ENV).map((k) => [k, Deno.env.get(k)]));
  for (const [k, v] of Object.entries(BRAIN_TEST_ENV)) Deno.env.set(k, v);
  return fn().finally(() => { for (const [k, v] of Object.entries(before)) { if (v === undefined) Deno.env.delete(k); else Deno.env.set(k, v); } });
}

const BUG1 = "Analyze Kestrel Fixture Fabrication's expansion signal. Explain its evidence, confidence, relevance score and why it matches our Company Brain. What should we do next?";
const BUG2 = "What did LISA discover in our latest monitoring scan? Which companies deserve our attention, why, and what action should we take?";
const BUG3 = "Prepare a qualification plan for Kestrel Fixture Fabrication using LISA's recorded expansion signal and our Company Brain. Do not execute discovery or contact anyone.";
const BUG4 = "Based on our latest recorded expansion signal, suggest three LinkedIn content topics relevant to our target customers. Do not present synthetic test data as real market evidence.";
const FIVE = ["Company expansion +25", "Manufacturing +20", "United States +15", "last two weeks +10", "independent sources +10", "= 80"];

function tables(o: { conversations?: Row[]; signals?: Row[] } = {}): Record<string, Row[]> {
  return {
    conversations: o.conversations ?? [{ id: CONVERSATION, workspace_id: WORKSPACE, user_id: "user-1" }], messages: [],
    workspace_members: [{ id: "wm", workspace_id: WORKSPACE, user_id: "user-1", role: "owner" }],
    company_brain: [{ id: "cb", workspace_id: WORKSPACE, onboarding_completed: true, profile: FIXTURE_BRAIN }],
    company_brain_memory: [], company_brain_revisions: [], company_brain_memory_proposals: [],
    lead_candidates: [], accounts: [], contacts: [], outreach_drafts: [], saved_outputs: [], monitoring_subjects: [],
    monitoring_plans: [{ id: "7d1f0b8e-2a4c-4b6d-9e3f-1a2b3c4d5e6f", workspace_id: WORKSPACE, title: "Monitor United States Manufacturing, Distribution with 10–200 employees",
      status: "approved", frequency: "once", kind: "icp", created_at: "2026-11-30T10:00:00Z" }],
    signal_events: o.signals ?? [KESTREL_ROW], signal_event_evidence: [], lisa_scan_runs: [KESTREL_RUN], signals: [],
    request_understanding_log: [], tasks: [], approvals: [],
  };
}
const isReader = (s: string) => s.includes("REFERENCES — what the message points at");
async function turn(message: string, o: { reading?: unknown; action?: { action_source: string; metadata: Record<string, unknown> }; agent?: string; conversation?: string | null; t?: Record<string, Row[]> } = {}) {
  const t = o.t ?? tables();
  const net = installFakeNetwork({ supabaseUrl: SUPABASE_URL, tables: t, modelReplies: [
    { when: (_u, s) => isReader(s), content: o.reading ?? modelRequest([{ objective: "converse", entity: "conversation", shape: "answer" }]) },
    { when: () => true, content: "MODEL ANSWER" },
  ] });
  try {
    const out = await withBrainTestEnv(() => sendTurn(message, t, o.action, { agent: o.agent, conversation: o.conversation }));
    const prompt = net.modelCalls.filter((c) => !isReader(c.system)).map((c) => c.system).join("\n");
    return { out, prompt, net, t };
  } finally { net.restore(); }
}
const noExecution = (r: Awaited<ReturnType<typeof turn>>) => {
  assertEquals(r.out.status, 200, JSON.stringify(r.out.body));
  assertEquals(r.net.functionCalls.length, 0, `no agent run / provider function: ${r.net.functionCalls.map((f) => f.fn)}`);
  assert(r.net.modelCalls.every((c) => !/apify|firecrawl|leadocean/i.test(c.host)), "only model hosts");
};

// ── 1 & 2 · LISA ─────────────────────────────────────────────────────────────────────────
Deno.test("1/2. LISA (Analyze, exact prompt) gets the canonical event with ALL FIVE contributions and is told it is SYNTHETIC", async () => {
  const r = await turn(BUG1, { action: { action_source: "signals_lisa", metadata: { department: "lisa", lisa_mode: "analyze" } } });
  noExecution(r);
  assertEquals(r.out.reply?.agent_slug, "lisa");
  for (const f of FIVE) assertStringIncludes(r.prompt, f);
  assertStringIncludes(r.prompt, KESTREL_ID);
  assertStringIncludes(r.prompt, "TEST FIXTURE (synthetic — not market evidence)");
  assertStringIncludes(r.prompt, "Never describe it as real");
  assertStringIncludes(r.prompt, "prohibited: present it as real market evidence; research the company on the live web");
  assertStringIncludes(r.prompt, "employee count unknown");
  assertEquals((r.out.metadata.lisa as { fixture_signal_ids: string[] }).fixture_signal_ids, [KESTREL_ID]);
});

Deno.test("1. The serializer drops no contribution (it used to keep the first two) and parses + / − points", () => {
  const b = signalBrief(KESTREL_ROW as unknown as CanonicalSignalRow, { size: { min: 10, max: 200 } });
  assertEquals(b.relevance.contributions.map((c) => c.points), [25, 20, 15, 10, 10]);
  assertEquals([b.relevance.contributions_total, b.relevance.score, b.is_fixture], [80, 80, true]);
  assertEquals(scoreContributions(["Only one independent source (−15)", "note"]).contributions[0].points, -15);
});

// ── 3, 4, 5 · ORION ──────────────────────────────────────────────────────────────────────
for (const [label, reading] of [["converse", modelRequest([{ objective: "converse", entity: "conversation", shape: "answer" }])],
  ["read/signal", modelRequest([{ objective: "read", entity: "signal", shape: "answer" }])]] as const) {
  Deno.test(`3/4. ORION in a FRESH conversation (${label}, exact prompt) reads the event AND the actual scan history — not 'not switched on'`, async () => {
    const r = await turn(BUG2, { reading, conversation: null, t: tables({ conversations: [] }) });
    noExecution(r);
    assertEquals(r.t.messages.filter((m) => m.role === "user").length, 1, "no earlier conversation to recall");
    assertStringIncludes(r.prompt, "Kestrel Fixture Fabrication");
    assertStringIncludes(r.prompt, KESTREL_ID);
    assertStringIncludes(r.prompt, "Scan history (LISA, newest first)");
    assertStringIncludes(r.prompt, "one-time run of plan \"Monitor United States Manufacturing, Distribution with 10–200 employees\"");
    assertStringIncludes(r.prompt, "0 credit(s) · FIXTURE MODE");
    assertStringIncludes(r.prompt, "This does NOT limit what you can READ");
    assertFalse(r.prompt.includes("no ATLAS sourcing, research runs, enrichment, LISA monitoring runs"), "the old wording that made ORION refuse");
    for (const f of FIVE) assertStringIncludes(r.prompt, f);
    assertFalse(/\(LISA signal\):[^\n]*observed fact, verified by 2\+ independent sources/.test(r.prompt), "the fixture is not called an observed fact");
  });
}

Deno.test("5. The executive brief includes the fixture event, labelled synthetic in its title, and never elevated", async () => {
  const t: Record<string, Row[]> = { company_brain: [{ workspace_id: WORKSPACE, onboarding_completed: true, profile: FIXTURE_BRAIN }],
    signal_events: [{ ...KESTREL_ROW, created_at: "2026-11-30T10:12:00Z" }], lead_candidates: [], content_item: [], approvals: [], task_plans: [], tasks: [], accounts: [] };
  const db = { from(table: string) { let rows = [...(t[table] ?? [])];
    const q: Record<string, unknown> = {};
    Object.assign(q, { select: () => q, eq: (c: string, v: unknown) => { rows = rows.filter((r) => r[c] === v); return q; }, in: (c: string, vs: unknown[]) => { rows = rows.filter((r) => vs.includes(r[c])); return q; },
      gte: () => q, order: () => q, limit: () => q, maybeSingle: () => Promise.resolve({ data: rows[0] ?? null, error: null }),
      then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve({ data: rows, error: null }).then(res, rej) });
    return q; } };
  const ctx = await collectExecutiveContext(db as never, WORKSPACE, { now: new Date("2026-12-01T09:00:00Z") });
  const item = ctx.signals.find((s) => s.id === KESTREL_ID)!;
  assert(item, "the event is in the brief");
  assert(item.title.startsWith("[TEST FIXTURE]"), item.title);
  assertEquals(item.synthetic, true);
  assertEquals(item.lisa?.elevatable, false);
  assert(item.reasons.some((r) => /SYNTHETIC test fixture/.test(r)));
});

// ── 6, 7, 8 · ATLAS ──────────────────────────────────────────────────────────────────────
Deno.test("6/7/8. Explicit ATLAS selection: ATLAS answers (planning only), receives the canonical signal id + evidence, and does NOT qualify (size unknown)", async () => {
  const r = await turn(BUG3, { agent: "atlas" });
  noExecution(r);
  assertEquals(r.out.reply?.agent_slug, "atlas");
  assertEquals(r.out.body.route, "atlas_plan");
  const spec = r.out.metadata.specialist as Record<string, unknown>;
  assertEquals([spec.agent, spec.route, spec.mode, spec.executed, spec.signal_id, spec.fixture], ["atlas", "explicit", "planning_only", false, KESTREL_ID, true]);
  const atlas = r.out.metadata.atlas as { handoff: { signal: { id: string }; evidence: Array<{ url: string }>; recommended_discovery_action: { mode: string; requires_approval: boolean }; guardrails: { outreach: boolean } };
    assessment: { verdict: string; checks: Array<{ criterion: string; status: string }> } };
  assertEquals(atlas.handoff.signal.id, KESTREL_ID);
  assert(atlas.handoff.evidence.length >= 1 && atlas.handoff.evidence.every((e) => e.url.includes(".example.test")));
  assertEquals([atlas.handoff.recommended_discovery_action.mode, atlas.handoff.recommended_discovery_action.requires_approval, atlas.handoff.guardrails.outreach], ["dry_run_only", true, false]);
  assertEquals(atlas.assessment.verdict, "insufficient_evidence");
  assertEquals(atlas.assessment.checks.find((c) => c.criterion.startsWith("Company size"))?.status, "unknown");
  assertStringIncludes(r.out.content, "planning only: nothing was executed");
  assertStringIncludes(r.out.content, "synthetic test fixture");
  assertStringIncludes(r.out.content, "Not qualified yet");
  assertFalse(/\bqualified\b(?! yet)/i.test(r.out.content.replace(/Not qualified yet|qualification/gi, "")), "never claims qualified");
  assertStringIncludes(r.prompt, "Never claim a criterion is met when the check says unknown");
});

Deno.test("6. ATLAS with nothing recorded for the company: a truthful planning answer, no invented signal", async () => {
  const r = await turn("Prepare a qualification plan for Northwind Widgets.", { agent: "atlas", t: tables({ signals: [] }) });
  noExecution(r);
  assertEquals(r.out.reply?.agent_slug, "atlas");
  assertEquals((r.out.metadata.atlas as { handoff: unknown }).handoff, null);
  assertStringIncludes(r.prompt, "No recorded signal names this company");
});

// ── 9, 10 · LYRA ─────────────────────────────────────────────────────────────────────────
Deno.test("9/10. Explicit LYRA selection: LYRA answers with the Brain's voice and the signal, and may not name the fixture company or cite it as real", async () => {
  const r = await turn(BUG4, { agent: "lyra" });
  noExecution(r);
  assertEquals(r.out.reply?.agent_slug, "lyra");
  assertEquals(r.out.body.route, "lyra_ideas");
  assertStringIncludes(r.prompt, "plain, practical, no hype");
  assertStringIncludes(r.prompt, "never name a fixture company in an idea");
  assertStringIncludes(r.prompt, "Kestrel Fixture Fabrication is a SYNTHETIC TEST FIXTURE");
  assertStringIncludes(r.out.content, "LYRA · content ideas — planning only");
  assertStringIncludes(r.out.content, "Based on a synthetic test fixture, not market evidence");
  assertEquals((r.out.metadata.specialist as { executed: boolean }).executed, false);
});

// ── 11 · main workforce chat routing ─────────────────────────────────────────────────────
// 2026-12-07: routed by MEANING (the reading Chat Brain returns), not by keywords — the reading is the input.
Deno.test("11. Main chat (no agent selected) routes the exact prompts by meaning: qualification → ATLAS, content topics → LYRA, scan question → ORION", async () => {
  const qualify = modelRequest([{ objective: "research", entity: "company", references: [{ kind: "named", value: "Kestrel Fixture Fabrication" }, { kind: "saved_set", value: "LISA's recorded expansion signal" }] }]);
  assertEquals((await turn(BUG3, { reading: qualify })).out.reply?.agent_slug, "atlas");
  assertEquals((await turn(BUG4, { reading: modelRequest([{ objective: "compose", entity: "content", shape: "answer", count: 3 }]) })).out.reply?.agent_slug, "lyra");
  const orion = await turn(BUG2, { reading: modelRequest([{ objective: "read", entity: "signal", shape: "answer" }]) });
  assertEquals(orion.out.reply?.agent_slug === "atlas" || orion.out.reply?.agent_slug === "lyra", false);
  assertEquals((await turn("@LYRA what should we post this week?")).out.reply?.agent_slug, "lyra", "a typed mention");
});

Deno.test("11. Routing rules are narrow: sourcing stays on the ATLAS mission flow; ORION remains the default", () => {
  const rec = ["Kestrel Fixture Fabrication"];
  assertEquals(routeSpecialist({ requested: null, message: "Find 5 manufacturing companies in Ohio", recordedCompanies: rec }).agent, "orion");
  const sourcing = routeSpecialist({ requested: "atlas", message: "Find 5 manufacturing companies in Ohio", recordedCompanies: rec });
  assertEquals([sourcing.agent, sourcing.sourcing], ["atlas", true], "explicit ATLAS + sourcing → the existing mission flow");
  assertEquals(routeSpecialist({ requested: "scout", message: "x", recordedCompanies: [] }).agent, "atlas", "legacy slug");
  assertEquals(routeSpecialist({ requested: "pilot", message: BUG3, recordedCompanies: rec }).agent, "atlas", "ORION view does not block auto routing");
  assertEquals(routeSpecialist({ requested: null, message: "How should we qualify leads in general?", recordedCompanies: rec }).agent, "orion", "qualification of no recorded company");
  assert(routeSpecialist({ requested: "atlas", message: "Run discovery for Kestrel now", recordedCompanies: rec }).execution_requested);
  assertFalse(routeSpecialist({ requested: "atlas", message: BUG3, recordedCompanies: rec }).execution_requested, "\"Do not execute\" is not a request to execute");
});

// ── 8 · deterministic assessment ─────────────────────────────────────────────────────────
Deno.test("8. The qualification check never marks size met without an employee count; a text that names an exclusion is verified first", () => {
  const b = signalBrief(KESTREL_ROW as unknown as CanonicalSignalRow, { size: { min: 10, max: 200 } });
  const contract = { contract_version: "atlas-brain-v1", workspace_id: WORKSPACE, status: "complete", fingerprint: "f", industries: ["Manufacturing", "Distribution"],
    company_size: { min: 10, max: 200 }, geography: ["United States"], exclusions: { industries: ["Consumer retail"], companies: [], geographies: [], keywords: [] },
    rejected_lead_refs: [], rejected_account_refs: [], icp_changed_at: null } as never;
  const a = assessQualification(b, contract);
  assertEquals(a.checks.map((c) => [c.criterion, c.status]), [["Industry", "met"], ["Geography", "met"], ["Company size (employees)", "unknown"],
    ["Exclusions", "met"], ["Buying trigger", "met"], ["Decision-maker", "unknown"]]);
  assertEquals(a.verdict, "insufficient_evidence");
  const maybe = assessQualification({ ...b, title: "Kestrel opens a consumer retail store" }, contract);
  assertEquals([maybe.verdict, maybe.checks.find((c) => c.criterion === "Exclusions")!.status], ["insufficient_evidence", "needs_verification"]);
  const named = { ...(contract as unknown as Record<string, unknown>), exclusions: { industries: [], companies: [b.domain ?? b.company], geographies: [], keywords: [] } } as never;
  assertEquals(assessQualification(b, named).verdict, "disqualified");
});

// ── 13 · no external effects for fixture data ────────────────────────────────────────────
Deno.test("13. Across every agent and prompt: no agent run, provider, web, outreach or publishing call for fixture data", async () => {
  for (const [msg, agent] of [[BUG1, "lisa"], [BUG2, undefined], [BUG3, "atlas"], [BUG4, "lyra"], ["@ATLAS run discovery for Kestrel Fixture Fabrication now", undefined]] as const) {
    const r = await turn(msg, { agent });
    noExecution(r);
    assertFalse(r.t.tasks.length > 0 || r.t.approvals.length > 0 || r.t.outreach_drafts.length > 0, `nothing queued for "${msg.slice(0, 30)}"`);
  }
});

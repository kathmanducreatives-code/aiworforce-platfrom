// LISA P0 round 2 — GENERALISABLE instruction understanding, end to end through pilot-chat (2026-12-12).
// Every case is a whole chat turn: the model's structured reading (parts, their qualifiers, asks,
// execution) → normalisation → routing → the saved plan → the reply. The messages are PARAPHRASES
// (no "exclude", no "only", no digits where the round-1 text reader would have caught them), so the
// structured contract has to carry the instruction; positive controls make sure valid hiring and
// technology requests and genuine multi-agent requests are not suppressed.
// This file imports only the test helpers, so it also runs unchanged against the original code
// (see docs: which of these fail on 550d2e3).
import { assert, assertEquals, assertFalse, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { installFakeNetwork, type Row } from "../../_helpers/fakeNetwork.ts";
import { CONVERSATION, modelRequest, sendTurn, SUPABASE_URL, WORKSPACE } from "../../_helpers/pilotTurn.ts";

Deno.env.set("LEAD_CREDIT_ENFORCEMENT", "observe");
Deno.env.set("MODEL_SPEND_ENFORCEMENT", "observe");
Deno.env.set("LISA_V2_ENABLED", "true");
Deno.env.set("LISA_FIXTURE_MODE", "true");
Deno.env.set("LISA_FIXTURE_WORKSPACES", WORKSPACE);

const BRAIN = {
  schema_version: 2,
  company: { name: "Northwind", description: "B2B SaaS revenue platform" },
  target_customer: {
    industries: ["Manufacturing"], geography: ["United States"], company_size: { min: 10, max: 200, label: "10-200" }, business_models: ["B2B"],
    disqualifiers: { industries: ["Consumer retail"], company_types: [], domains: [], keywords: [], titles: [] },
  },
  buyer_personas: ["VP Operations"],
  // The Brain's own buying signals include hiring and technology: they fill an UNSPECIFIED request only.
  triggers: ["Hiring plant managers", "Technology adoption", "Market expansion"],
  qualification_rules: { required_evidence: ["source_url", "event_date"], reject_if: ["Consumer retail"], manual_review_if: [] },
};
function tables(): Record<string, Row[]> {
  return {
    conversations: [{ id: CONVERSATION, workspace_id: WORKSPACE, user_id: "user-1", title: "New chat", created_at: "2026-12-12T09:00:00Z" }],
    messages: [], workspace_members: [{ id: "wm", workspace_id: WORKSPACE, user_id: "user-1", role: "owner" }],
    company_brain: [{ id: "cb", workspace_id: WORKSPACE, onboarding_completed: true, updated_at: "2026-11-28T09:00:00Z", profile: BRAIN }],
    company_brain_memory: [], company_brain_revisions: [], company_brain_memory_proposals: [],
    lead_candidates: [], accounts: [], contacts: [], outreach_drafts: [], saved_outputs: [],
    monitoring_subjects: [], monitoring_plans: [], signal_events: [], signals: [], request_understanding_log: [], tasks: [], approvals: [],
    workforce_missions: [], workforce_mission_tasks: [],
  };
}
const US_SMB = [
  { field: "geography", op: "eq", value: "US" },
  { field: "industry", op: "in", value: ["manufacturing"] },
  { field: "employee_count", op: "range", value: { min: 10, max: 200 } },
];
type Q = { exclusions?: Array<{ kind: string; value: string; event?: string | null }>; requirements_exclusive?: boolean; evidence?: string[];
  limits?: Record<string, number | null>; conditions?: string[] };
/** A model reading: modelRequest's parts + each part's structured qualifiers, the asks, the execution. */
function reading(parts: Parameters<typeof modelRequest>[0], extra: { constraints?: Array<Q | null>; asks?: Array<{ text: string; kind: string; part_id: string | null }>;
  execution?: { plan_only: boolean; agent_restriction: string | null } } = {}) {
  const r = modelRequest(parts) as { parts: Array<Record<string, unknown>> } & Record<string, unknown>;
  r.parts.forEach((p, i) => {
    const q = extra.constraints?.[i];
    p.constraints = { exclusions: q?.exclusions?.map((x) => ({ event: null, ...x })) ?? [], requirements_exclusive: q?.requirements_exclusive ?? false,
      evidence: q?.evidence ?? [], limits: { max_searches: null, max_source_reads: null, max_results: null, max_spend_usd: null, ...(q?.limits ?? {}) },
      conditions: q?.conditions ?? [] };
  });
  r.execution = extra.execution ?? { plan_only: false, agent_restriction: null };
  if (extra.asks) r.asks = extra.asks;
  return r;
}
async function turn(prompt: string, model: unknown, agent: string | null = null) {
  const t = tables();
  const net = installFakeNetwork({ supabaseUrl: SUPABASE_URL, tables: t,
    modelReplies: [{ when: (_u, s) => s.includes("REFERENCES — what the message points at"), content: model }, { when: () => true, content: "prose" }] });
  try { return { out: await sendTurn(prompt, t, undefined, agent ? { agent } : undefined), t, net }; } finally { net.restore(); }
}
const planOf = (t: Record<string, Row[]>) => t.monitoring_plans[0] as Record<string, unknown> & {
  signal_categories: string[]; estimated_usage: { max_searches_per_scan: number };
  target: { scope: Record<string, unknown> }; constraints: { evidence_requirements: string[]; request_exclusions?: string[] }; sources: string[] };

/** Mission cards posted this turn (pilot-chat stores a mission on its message's metadata). */
const missionsOf = (t: Record<string, Row[]>) => (t.messages as Array<{ metadata?: { type?: string; workforce_mission?: { tasks: Array<{ agent: string }> } } }>)
  .filter((m) => m.metadata?.type === "workforce_mission").map((m) => m.metadata!.workforce_mission!);
const EXPANSION = (phrase: string) => ({ event: "expansion", subject: "company", phrase, recency_days: 90 });

// ── 1. Paraphrased exclusions and limits: no "exclude", no digits ────────────────────────────────
const PARAPHRASE = "Track plant openings by US manufacturers with 10 to 200 staff over the past quarter. Leave recruiting and new software rollouts out of it, and anything that is purely a warehouse. Keep it to three lookups and half a dozen page reads.";
for (const [label, echo] of [["clean reading", false], ["the model also lists the left-out events as requirements", true]] as const) {
  Deno.test(`paraphrase (${label}): exclusions and spoken-number limits come from the structured reading`, async () => {
    const reqs = [EXPANSION("plant openings"), ...(echo ? [{ event: "hiring", subject: "company", phrase: "recruiting" }, { event: "technology", subject: "company", phrase: "new software rollouts" }] : [])];
    const { out, t, net } = await turn(PARAPHRASE, reading([{ objective: "source", entity: "signal", shape: "events", requirements: reqs, filters: US_SMB }], {
      constraints: [{ exclusions: [{ kind: "event", event: "hiring", value: "recruiting" }, { kind: "event", event: "technology", value: "new software rollouts" },
        { kind: "facility", value: "anything that is purely a warehouse" }], limits: { max_searches: 3, max_source_reads: 6 } }],
      asks: [{ text: "Track plant openings", kind: "discover_new", part_id: "part1" }, { text: "Leave recruiting and new software rollouts out", kind: "instruction", part_id: "part1" },
        { text: "Keep it to three lookups and half a dozen page reads", kind: "instruction", part_id: "part1" }] }));
    assertEquals(t.monitoring_plans.length, 1, out.content);
    const p = planOf(t);
    assertEquals(p.signal_categories, ["expansion"]);
    assertEquals(p.estimated_usage.max_searches_per_scan, 2); // The estimate counts the searches LISA's planner will run (plant + capacity for one industry), within the user's cap of 3 (scope.max_searches).
    assertEquals((p.target.scope.excluded_categories as string[]).sort(), ["hiring", "technology"]);
    assertEquals(p.target.scope.excluded_facility_types, ["distribution_center"]);
    assertEquals(p.target.scope.facility_types, ["plant"]);
    assertEquals(p.target.scope.max_searches, 3);
    assertFalse(/Watching for: [^\n]*(Hiring|Technology)/.test(out.content), out.content);
    assertEquals(net.functionCalls.length, 0, "nothing executed");
  });
}

// ── 2. "Only", paraphrased: other categories the message mentions are not watched ─────────────
Deno.test("only-restriction paraphrase: 'plant expansions and nothing more' — funding mentioned in passing is not watched", async () => {
  const msg = "Funding news is interesting to us in general, but this scan should cover US manufacturing plant expansions and nothing more.";
  const { out, t } = await turn(msg, reading([{ objective: "source", entity: "signal", shape: "events", requirements: [EXPANSION("plant expansions")], filters: US_SMB }],
    { constraints: [{ requirements_exclusive: true }] }));
  assertEquals(t.monitoring_plans.length, 1, out.content);
  assertEquals(planOf(t).signal_categories, ["expansion"]);
});

// ── 3. Discovery + fact extraction is ONE LISA task ─────────────────────────────────────────────
Deno.test("discover expansions and extract announcement facts: one LISA draft, no mission, the requested evidence fields kept", async () => {
  const msg = "Discover US manufacturing expansions from the last 90 days and pull the announcement facts: investment amount, new jobs and the facility location.";
  const { out, t } = await turn(msg, reading([
    { objective: "source", entity: "signal", shape: "events", requirements: [EXPANSION("manufacturing expansions")], filters: US_SMB },
    { objective: "research", entity: "signal", shape: "records", references: [{ kind: "prior_result", value: "the announcements", cardinality: "all" }], depends_on: ["part1"] },
  ], { constraints: [{ evidence: ["investment amount", "new jobs", "facility location"] }, null],
    asks: [{ text: "Discover US manufacturing expansions", kind: "discover_new", part_id: "part1" }, { text: "pull the announcement facts", kind: "qualify", part_id: "part2" }] }));
  assertEquals(t.monitoring_plans.length, 1, out.content);
  assertEquals(missionsOf(t).length, 0, "no multi-agent mission for one LISA objective");
  assertFalse(/planned it as a mission/i.test(out.content), out.content);
  const p = planOf(t);
  assertEquals(p.signal_categories, ["expansion"]);
  for (const f of ["source_url", "event_date", "investment amount", "new jobs", "facility location"]) {
    assert(p.constraints.evidence_requirements.includes(f), `${f} in ${JSON.stringify(p.constraints.evidence_requirements)}`);
  }
});

// ── 4. Agent restriction, paraphrased (no "LISA-only" words) ────────────────────────────────────
Deno.test("agent restriction paraphrase: 'keep the other agents out of it' plans LISA's part only", async () => {
  const msg = "Find US manufacturing expansions and check which of those companies fit our ICP. Keep the other agents out of it for now — this is for LISA.";
  const { out, t } = await turn(msg, reading([
    { objective: "source", entity: "signal", shape: "events", requirements: [EXPANSION("manufacturing expansions")], filters: US_SMB },
    { objective: "research", entity: "company", shape: "records", references: [{ kind: "prior_result", value: "those companies", cardinality: "all" }], depends_on: ["part1"] },
  ], { execution: { plan_only: false, agent_restriction: "lisa" } }));
  assertEquals(t.monitoring_plans.length, 1, out.content);
  assertEquals(missionsOf(t).length, 0);
});

// ── 5. Positive controls: valid hiring / technology / combined requests are NOT suppressed ──────
Deno.test("positive control: a hiring request watches hiring", async () => {
  // Job-posting readiness follows APIFY_API_TOKEN; other suites in the same run may leave it set, so
  // this test pins it unset (job postings not available) and restores it afterwards.
  const savedApify = Deno.env.get("APIFY_API_TOKEN");
  Deno.env.delete("APIFY_API_TOKEN");
  try {
  const { out, t } = await turn("Find US manufacturers with 10–200 employees that are hiring plant managers, last 60 days.",
    reading([{ objective: "source", entity: "signal", shape: "events", requirements: [{ event: "hiring", subject: "company", phrase: "hiring plant managers", recency_days: 60 }], filters: US_SMB }]), "lisa");
  assertEquals(t.monitoring_plans.length, 1, out.content);
  assertEquals(planOf(t).signal_categories, ["hiring"]);
  // STORED SOURCES (2026-12-18): text[] of "category:source", the two hiring sources apart, and the one
  // that cannot run says so in the stored row exactly as the chat rendering does.
  const stored = planOf(t).sources;
  assert(stored.some((x) => x.startsWith("hiring:Hiring announcements in news, press and company pages (LISA)") && !x.includes("not available")), stored.join(" | "));
  assert(stored.some((x) => x.startsWith("hiring:Job postings (dedicated job-posting provider) [not available: ")), stored.join(" | "));
  assertStringIncludes(out.content, "Job postings (dedicated job-posting provider) (not available:");
  } finally {
    if (savedApify !== undefined) Deno.env.set("APIFY_API_TOKEN", savedApify);
  }
});
Deno.test("positive control: a technology-adoption request watches technology", async () => {
  const { out, t } = await turn("Which US manufacturers announced ERP or automation technology adoption this quarter?",
    reading([{ objective: "source", entity: "signal", shape: "events", requirements: [{ event: "technology", subject: "company", phrase: "ERP or automation technology adoption" }], filters: US_SMB }]), "lisa");
  assertEquals(t.monitoring_plans.length, 1, out.content);
  assertEquals(planOf(t).signal_categories, ["technology"]);
});
Deno.test("positive control: expansion AND hiring asked together are both watched (one scan)", async () => {
  const { out, t } = await turn("Watch US manufacturers for plant expansions and for hiring of plant managers.",
    reading([{ objective: "source", entity: "signal", shape: "events", requirements: [EXPANSION("plant expansions"), { event: "hiring", subject: "company", phrase: "hiring of plant managers" }], filters: US_SMB }]), "lisa");
  assertEquals(t.monitoring_plans.length, 1, out.content);
  assertEquals([...planOf(t).signal_categories].sort(), ["expansion", "hiring"]);
});
Deno.test("Brain preferences fill an unspecified request (and only then)", async () => {
  const { out, t } = await turn("Prepare a LISA scan for our ICP.",
    reading([{ objective: "monitor", entity: "market", shape: "events", requirements: [] }]), "lisa");
  assertEquals(t.monitoring_plans.length, 1, out.content);
  // Hiring needs the jobs provider (not configured here), so the Brain's other signals are watched.
  assert(planOf(t).signal_categories.includes("expansion") || planOf(t).signal_categories.includes("technology"), JSON.stringify(planOf(t).signal_categories));
});

// ── 6. Genuine multi-agent workflows still plan a mission ───────────────────────────────────────
Deno.test("genuine multi-agent: find expansions → qualify companies → recommend is still a LISA → ATLAS → ORION mission", async () => {
  const msg = "Find US manufacturing expansions, check which of those companies fit our ICP, and recommend the three best to approach.";
  const { out, t } = await turn(msg, reading([
    { objective: "source", entity: "signal", shape: "events", requirements: [EXPANSION("manufacturing expansions")], filters: US_SMB },
    { objective: "research", entity: "company", shape: "records", references: [{ kind: "prior_result", value: "those companies", cardinality: "all" }], depends_on: ["part1"] },
    { objective: "converse", entity: "company", shape: "answer", count: 3, references: [{ kind: "prior_result", value: "the three best", cardinality: "all" }], depends_on: ["part2"] },
  ], { asks: [{ text: "Find US manufacturing expansions", kind: "discover_new", part_id: "part1" }, { text: "check which fit our ICP", kind: "qualify", part_id: "part2" },
    { text: "recommend the three best", kind: "evaluate_recommend", part_id: "part3" }] }));
  assertEquals(missionsOf(t).length, 1, out.content);
  const tasks = missionsOf(t)[0].tasks.map((x) => x.agent);
  assert(tasks.includes("lisa") && tasks.includes("atlas") && tasks.includes("orion"), JSON.stringify(tasks));
  assertEquals(t.monitoring_plans.length, 1, "LISA's step is its draft");
  assertEquals(tasks.filter((a) => a === "lisa").length, 1, "one LISA step");
});
Deno.test("ATLAS company discovery is not turned into a LISA plan", async () => {
  const { t } = await turn("Find 20 US manufacturing companies with 50–200 employees.",
    reading([{ objective: "source", entity: "company", shape: "records", count: 20, filters: US_SMB }]));
  assertEquals(t.monitoring_plans.length, 0);
});

// ── 7. Honest evidence wording ──────────────────────────────────────────────────────────────────
Deno.test("the plan does not present company announcements as independently verified", async () => {
  const { out, t } = await turn("Find US manufacturing expansion announcements.", reading([{ objective: "source", entity: "signal", shape: "events", requirements: [EXPANSION("manufacturing expansion announcements")], filters: US_SMB }]), "lisa");
  assertEquals(t.monitoring_plans.length, 1);
  // Stored as "category:source" strings; the chat reply lists the same sources.
  assert(planOf(t).sources.length > 0);
  for (const s of planOf(t).sources) assertFalse(/independently verified/i.test(s), s);
  assertFalse(/independently verified/i.test(out.content), out.content);
});

// PHASE O1 · ORION EXECUTIVE CONTEXT — offline acceptance for the hosted
// scenario findings of 2026-12-12 (Brain TEST, Northwind):
//   S1  executive question retrieved no records and had no goal progress;
//   S2  "our 10 leads" ranked 8 (digest capped at 8);
//   S12 credits question routed to the daily brief, unanswered.
// Everything is behind AGENTORY_ORION_EXECUTIVE_CONTEXT (off by default): the
// tests check both the new behaviour and that nothing changes with it off.
// No network, no model, no database.
import { assert, assertEquals, assertFalse, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { understandRequest } from "../../../../supabase/functions/_shared/chatBrain.ts";
import { orionRoute } from "../../../../supabase/functions/_shared/orionIntelligence.ts";
import { planTurnRouting } from "../../../../supabase/functions/_shared/orionReferencePolicy.ts";
import { loadOrionEvidenceDigest, ORION_EVIDENCE_MAX_ITEMS, selectEvidenceForQuestion } from "../../../../supabase/functions/_shared/orionEvidenceContext.ts";
import { mockDb, NOW as FIX_NOW, OUTSIDER, TABLES, USER, WS as FIX_WS } from "./orionR11Fixture.ts";
import { orionConverseTask } from "../../../../supabase/functions/_shared/departmentRouting.ts";
import {
  brainExamplesFact, brainGoals, creditsFact, goalProgressFact, goalProgressLine, loadExecutiveFacts,
  ORION_VERIFY_HARD_CEILINGS, ORION_VERIFY_PROPOSED_CAPS, orionExecutiveEnabledFor, summarizeCreditTransactions,
} from "../../../../supabase/functions/_shared/orionExecutiveContext.ts";
import { isCreditsQuestion, isExecutiveQuestion } from "../../../../supabase/functions/_shared/orionExecutiveIntent.ts";
import { VERIFY_HARD_CEILINGS, VERIFY_PROPOSED_CAPS } from "../../../../supabase/functions/_shared/leadPipeline/verifyExisting.ts";
import type { EvidenceItem } from "../../../../supabase/functions/_shared/evidence/model.ts";
import type { WorkspaceTotals } from "../../../../supabase/functions/_shared/orionWorkspaceFacts.ts";

const WS = "b808bdab-224a-4dff-84e1-35273cd2b2d7";
const NOW = new Date("2026-12-12T14:45:00Z");

// ── fixtures ────────────────────────────────────────────────────────────────
type Part = Record<string, unknown>;
const part = (objective: string, entity: string, o: { shape?: string; id?: string } = {}): Part => ({
  id: o.id ?? "p1", objective, subject: { entity, references: [], filters: [] }, requirements: [],
  output: { shape: o.shape ?? "answer", count: null, completeness: "sample", medium: "text" }, depends_on: [],
});
async function understand(utterance: string, parts: Part[]) {
  const fetch = (_u: string, _i: RequestInit) => Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve(JSON.stringify({
    choices: [{ finish_reason: "stop", message: { content: JSON.stringify({ parts, ambiguity: [], confidence: 0.9 }) } }],
    usage: { prompt_tokens: 100, completion_tokens: 50 } })) });
  const u = await understandRequest(utterance, { conversation: [] }, { fetch, readEnv: (k) => (k === "OPENAI_API_KEY" ? "test-placeholder" : undefined) });
  if (!u.ok) throw new Error(`not understood: ${utterance}`);
  return u.request;
}

const item = (n: number, source_type: "lead" | "lisa_signal", name: string): EvidenceItem => ({
  id: `${source_type}:${n}`, workspace_id: WS, source_type, source_url: `https://example.com/${n}`,
  published_at: null, retrieved_at: "2026-12-04T01:42:48Z", subject: { name, domain: null },
  content: source_type === "lead" ? `Lead new (fit ${40 - n}) — mentions manufacturing.` : `geographic_expansion: ${name} opens a site.`,
  verification: source_type === "lead" ? "inference" : "single_source", confidence: "medium",
  permissions: { scope: "workspace", workspace_id: WS }, provenance: { table: source_type === "lead" ? "lead_candidates" : "signal_events", record_id: String(n) },
});
// Signals rank above lead inferences in retrieval order, as on Brain TEST.
const POOL: EvidenceItem[] = [
  ...Array.from({ length: 16 }, (_, n) => item(100 + n, "lisa_signal", `Signal Co ${n + 1}`)),
  ...Array.from({ length: 10 }, (_, n) => item(n, "lead", `Lead Co ${n + 1}`)),
];

const PROFILE = {
  goals: {
    gtm: "Acquire 20 new B2B customers in the United States within the next 90 days.",
    hiring: "Hire 2 Account Executives and 1 Customer Success Manager within the next 6 months.",
    content: "Publish 3 educational LinkedIn posts per week about workflow automation and operational efficiency.",
    outreach: "Generate 50 qualified sales opportunities and book 15 discovery meetings per month.",
    competitor_tracking: "Monitor competitors for pricing changes, product launches, new funding and market expansion.",
  },
  positive_examples: [],
  negative_examples: [],
  signal_preferences: {
    industries: ["Manufacturing", "Distribution", "Field Services", "Contracting"],
    geographies: ["United States"], hiring_roles: ["CEO", "Founder", "Operations Director", "Head of Operations"],
    disqualifiers: ["Consumer retail"],
  },
};
const ok = (value: number) => ({ status: "ok" as const, value });
const TOTALS = {
  accounts: ok(10), accounts_qualified: ok(0), leads: ok(10), lead_statuses: { new: 10 }, leads_scored: ok(10),
  leads_qualified: ok(0), leads_with_contact: ok(10), contacts: ok(10), signals: ok(16), signal_types: { geographic_expansion: 16 },
  hiring_signals: ok(0), hiring_signals_older_than_30d: ok(0), signals_without_event_date: ok(12),
  newest_signal_observed: null, oldest_signal_observed: null, monitoring_subjects: ok(0), monitoring_enabled: ok(0),
} as WorkspaceTotals;

const env = (o: Record<string, string>) => (k: string) => o[k];
const BOTH = { AGENTORY_ORION_EVIDENCE_CONTEXT: "true", AGENTORY_ORION_EXECUTIVE_CONTEXT: "true" };

// ── flag ────────────────────────────────────────────────────────────────────
Deno.test("flag: off by default, needs the evidence context, honours the workspace scope", () => {
  assertFalse(orionExecutiveEnabledFor(WS, env({})));
  assertFalse(orionExecutiveEnabledFor(WS, env({ AGENTORY_ORION_EXECUTIVE_CONTEXT: "true" })), "never without the evidence context");
  assertFalse(orionExecutiveEnabledFor(WS, env({ AGENTORY_ORION_EVIDENCE_CONTEXT: "true" })));
  assert(orionExecutiveEnabledFor(WS, env(BOTH)));
  assert(orionExecutiveEnabledFor(WS, env({ ...BOTH, AGENTORY_ORION_EXECUTIVE_WORKSPACES: ` ${WS.toUpperCase()} ,other` })));
  assertFalse(orionExecutiveEnabledFor(WS, env({ ...BOTH, AGENTORY_ORION_EXECUTIVE_WORKSPACES: "someone-else" })));
  // The evidence context's OWN scope wins too: executive facts ride on the evidence digest.
  assertFalse(orionExecutiveEnabledFor(WS, env({ ...BOTH, AGENTORY_ORION_EVIDENCE_WORKSPACES: "someone-else" })),
    "never on where the evidence context is scoped away");
  assert(orionExecutiveEnabledFor(WS, env({ ...BOTH, AGENTORY_ORION_EVIDENCE_WORKSPACES: WS, AGENTORY_ORION_EXECUTIVE_WORKSPACES: WS })));
  assertFalse(orionExecutiveEnabledFor(WS, env({ ...BOTH, AGENTORY_ORION_EXECUTIVE_CONTEXT: "TRUE " })), "only the exact value 'true'");
});

// ── S12: credits and cost ───────────────────────────────────────────────────
const S12 = "How many credits do we have left and what would verifying 10 leads cost?";

Deno.test("intent: credits/cost questions are recognised; ordinary credit words are not", () => {
  for (const q of [S12, "What's our credit balance?", "How much have we spent this month?", "What would a LISA scan cost?",
    "how many credits are left"]) assert(isCreditsQuestion(q), q);
  for (const q of ["Which leads are credit unions?", "Draft a LinkedIn post about scheduling", "Which of our 10 leads best match our ICP?",
    "Give credit to the team in the post"]) assertFalse(isCreditsQuestion(q), q);
});

Deno.test("S12 routing: flag off → unchanged (the brief path); flag on → ORION answers (credits_and_cost)", async () => {
  // Hosted reading: a workspace-level read wanting prose — the shape readSurface serves with daily-brief.
  const request = await understand(S12, [part("read", "conversation")]);
  const off = orionRoute(request, S12, { evidenceEnabled: true, delegationEnabled: false });
  assertFalse(off.reasons.includes("credits_and_cost"), "flag off: behaviour unchanged");
  const on = orionRoute(request, S12, { evidenceEnabled: true, delegationEnabled: false, executiveEnabled: true });
  assertEquals(on.reroute, "analytical_read");
  assertEquals(on.reasons, ["credits_and_cost"]);
  assert(on.request.parts.every((p) => p.objective === "converse"));
  // Needs the evidence context too: with it off there is no fact to answer from.
  const noEvidence = orionRoute(request, S12, { evidenceEnabled: false, delegationEnabled: false, executiveEnabled: true });
  assertFalse(noEvidence.reasons.includes("credits_and_cost"));
});

Deno.test("S12 routing: a request to ACT that mentions cost is never turned into an answer", async () => {
  const q = "Find 5 US distribution companies and tell me what it would cost";
  const request = await understand(q, [part("source", "company", { shape: "records" })]);
  const r = orionRoute(request, q, { evidenceEnabled: true, delegationEnabled: false, executiveEnabled: true });
  assertFalse(r.reasons.includes("credits_and_cost"));
  assert(r.request.parts.some((p) => p.objective === "source"), "the paid part is kept for its approval card");
});

Deno.test("S12 routing: planTurnRouting threads the flag (default off)", async () => {
  const request = await understand(S12, [part("read", "conversation")]);
  const base: Parameters<typeof planTurnRouting>[0] = {
    request, message: S12, source: null, evidenceEnabled: true, delegationEnabled: false, referencesPointAtContentDraft: false,
  };
  const off = planTurnRouting(base);
  const on = planTurnRouting({ ...base, executiveEnabled: true });
  assertFalse(off.orion.reasons.includes("credits_and_cost"), "default: no executive reroute");
  assertEquals(on.orion.reasons, ["credits_and_cost"]);
  assertEquals(on.orion.reroute, "analytical_read");
  assertEquals(on.ask, null, "an answer never asks a clarifying question here");
});

Deno.test("S12 facts: balance, grants, spend by kind, prices and the verification caps — no invented per-lead price", () => {
  const sum = summarizeCreditTransactions([
    { kind: "grant", status: "granted", reserved_credits: 0, actual_credits: 50 },
    { kind: "grant", status: "granted", reserved_credits: 0, actual_credits: 0 },
    ...Array.from({ length: 14 }, () => ({ kind: "provider_call", status: "charged", reserved_credits: 1, actual_credits: 1 })),
    { kind: "provider_call", status: "reserved", reserved_credits: 3, actual_credits: null },
  ]);
  assertEquals(sum, { spentByKind: { provider_call: 14 }, granted: 50, adjustments: 0, open: 1 });
  const [f] = creditsFact({ balance: { status: "ok", balance: 36, reserved: 0 }, spentByKind: sum.spentByKind, granted: sum.granted });
  assertStringIncludes(f.text, "Balance: 36 credits available.");
  assertStringIncludes(f.text, "Credits granted so far: 50.");
  assertStringIncludes(f.text, "provider call 14");
  assertStringIncludes(f.text, "find decision makers 2");
  assertStringIncludes(f.text, "proposes its own worst case, at most $0.25 provider + $0.10 model per run");
  assertStringIncludes(f.text, "never invent a price");
  assertStringIncludes(f.text, "not charged as credits");
});

Deno.test("S12 facts: adjustments have no direction and open reservations are not spend", () => {
  const sum = summarizeCreditTransactions([
    { kind: "adjustment", status: "charged", actual_credits: 5 },
    { kind: "monitoring_call", status: "charged", actual_credits: 3 },
    { kind: "contact_unlock", status: "refunded", actual_credits: 0 },
    { kind: "founder_unlock", status: "reserved", reserved_credits: 2, actual_credits: null },
  ]);
  assertEquals(sum, { spentByKind: { monitoring_call: 3, contact_unlock: 0 }, granted: 0, adjustments: 1, open: 1 });
  const [f] = creditsFact({ balance: { status: "ok", balance: 10, reserved: 2 }, ...sum });
  assertStringIncludes(f.text, "Balance: 10 credits available (2 reserved for work in progress).");
  assertStringIncludes(f.text, "monitoring call 3");
  assertStringIncludes(f.text, "1 manual adjustment(s) are recorded; their direction is not shown here.");
  assertStringIncludes(f.text, "1 reservation(s) are still open");
});

Deno.test("S12 facts: a failed or missing balance is said, never zero", () => {
  assertStringIncludes(creditsFact({ balance: { status: "failed" }, spentByKind: null, granted: null })[0].text, "COULD NOT BE READ");
  assertStringIncludes(creditsFact({ balance: { status: "missing" }, spentByKind: {}, granted: 0 })[0].text, "no credit balance is recorded");
});

Deno.test("verification caps ORION quotes mirror the lead pipeline's", () => {
  assertEquals({ ...ORION_VERIFY_PROPOSED_CAPS }, { ...VERIFY_PROPOSED_CAPS });
  assertEquals({ ...ORION_VERIFY_HARD_CEILINGS }, { ...VERIFY_HARD_CEILINGS });
});

// ── S2: the whole lead set ──────────────────────────────────────────────────
const S2 = "Which of our 10 existing leads best match our ICP? Rank them and explain what evidence is missing for each.";

Deno.test("S2 selection: flag off keeps the 8-record cap; flag on sees all 10 leads", () => {
  const off = selectEvidenceForQuestion(POOL, S2, ORION_EVIDENCE_MAX_ITEMS, NOW);
  assertEquals(off.length, 8, "unchanged without the executive context");
  const on = selectEvidenceForQuestion(POOL, S2, ORION_EVIDENCE_MAX_ITEMS, NOW, { task: "complex_company_qa" });
  assertEquals(on.filter((e) => e.source_type === "lead").length, 10);
  assertEquals(on.length, 10);
});

Deno.test("S2 selection: a lead set larger than the cap is not widened past it", () => {
  const big = [...POOL, ...Array.from({ length: 30 }, (_, n) => item(500 + n, "lead", `More Co ${n}`))];
  const on = selectEvidenceForQuestion(big, S2, ORION_EVIDENCE_MAX_ITEMS, NOW, { task: "complex_company_qa" });
  assertEquals(on.length, ORION_EVIDENCE_MAX_ITEMS, "40 leads: the sample stays a sample (WORKSPACE TOTALS carry the census)");
});

// ── S1: the executive question ─────────────────────────────────────────────
const S1 = "@ORION What should we focus on this week to reach our 90-day customer goal, and why?";

Deno.test("S1 selection: flag off retrieves nothing (hosted); flag on sees every lead first, plus signals", () => {
  const task = orionConverseTask(S1);
  assert(isExecutiveQuestion(S1, task));
  assertEquals(selectEvidenceForQuestion(POOL, S1, ORION_EVIDENCE_MAX_ITEMS, NOW).length, 0, "the hosted S1 result");
  const on = selectEvidenceForQuestion(POOL, S1, ORION_EVIDENCE_MAX_ITEMS, NOW, { task });
  assertEquals(on.length, 12);
  assertEquals(on.slice(0, 10).map((e) => e.source_type), Array(10).fill("lead"), "held leads before signals");
  assert(on.some((e) => e.source_type === "lisa_signal"));
});

Deno.test("S1 selection: a non-business question still gets no records with the flag on", () => {
  for (const q of ["Rewrite our company description to be shorter", "What does our Company Brain say we sell?"]) {
    assertEquals(selectEvidenceForQuestion(POOL, q, ORION_EVIDENCE_MAX_ITEMS, NOW, { task: "complex_company_qa" }).length, 0, q);
  }
});

Deno.test("S1 facts: every Brain goal gets a measure, or says it is not tracked — never a fake zero", () => {
  assertEquals(brainGoals(PROFILE).length, 5);
  const [f] = goalProgressFact(PROFILE, { totals: TOTALS, customers: 0 });
  assertStringIncludes(f.text, "0 / 50 qualified");
  // Agentory has no won-deal stage: 0 matching accounts is UNKNOWN, never "0 / 20 customers".
  assertStringIncludes(f.text, "customers won: NOT TRACKED in Agentory (target 20)");
  assertStringIncludes(f.text, "unknown, not 0");
  assertFalse(f.text.includes("0 / 20"));
  assertStringIncludes(goalProgressLine(PROFILE.goals.gtm, { totals: TOTALS, customers: 3 }), "3 / 20 accounts marked customer/won");
  assertStringIncludes(f.text, "NO START DATE is recorded");
  assertStringIncludes(f.text, "meetings booked: NOT TRACKED");
  assertStringIncludes(f.text, "hiring progress: NOT TRACKED");
  assertStringIncludes(f.text, "0 monitoring subjects enabled");
  assertStringIncludes(goalProgressLine(PROFILE.goals.gtm, { totals: TOTALS, customers: null }), "customers won: COULD NOT BE READ (not zero)");
  // Totals that could not be read at all: every measure says so, none becomes 0.
  const line = goalProgressLine(PROFILE.goals.outreach, { totals: null, customers: null });
  assertStringIncludes(line, "qualified leads: COULD NOT BE READ");
  assertStringIncludes(goalProgressLine(PROFILE.goals.outreach, { totals: { ...TOTALS, leads_qualified: { status: "failed" } }, customers: 0 }),
    "COULD NOT BE READ");
  assertStringIncludes(goalProgressFact({}, { totals: TOTALS, customers: 0 })[0].text, "records no goals");
  // A list-shaped goals field is read too.
  assertEquals(brainGoals({ goals: ["Win 5 customers", { type: "pipeline", goal: "10 qualified leads" }] }),
    [["goal 1", "Win 5 customers"], ["pipeline", "10 qualified leads"]]);
});

// ── Brain examples and signal preferences ───────────────────────────────────
Deno.test("Brain: examples and signal preferences reach ORION; empty lists say so", () => {
  const [f] = brainExamplesFact(PROFILE);
  assertStringIncludes(f.text, "Good-fit examples: none recorded.");
  assertStringIncludes(f.text, "Bad-fit examples: none recorded.");
  assertStringIncludes(f.text, "disqualifiers: Consumer retail");
  assertStringIncludes(f.text, "industries: Manufacturing, Distribution, Field Services, Contracting");
  assertStringIncludes(f.text, "outside the Brain's target size");
  const [g] = brainExamplesFact({ positive_examples: [{ name: "Acme HVAC", reason: "40 techs, dispatch pain" }], negative_examples: ["Walmart"] });
  assertStringIncludes(g.text, "Good-fit examples: Acme HVAC (40 techs, dispatch pain).");
  assertStringIncludes(g.text, "Bad-fit examples: Walmart.");
  assertStringIncludes(g.text, "Signal preferences: none recorded.");
});

Deno.test("Brain: examples and stated disqualifiers come from the canonical Brain when it is loaded", () => {
  const canonical = {
    positive_examples: ["Acme HVAC"], negative_examples: ["MegaCorp"],
    disqualifiers: { industries_explicit: ["Consumer retail", "Crypto"], company_types: ["Government"] },
  };
  // The raw profile says otherwise: the canonical (effective, approved-memory-folded) Brain wins.
  const [f] = brainExamplesFact({ ...PROFILE, positive_examples: ["stale raw example"] }, canonical);
  assertStringIncludes(f.text, "Good-fit examples: Acme HVAC.");
  assertStringIncludes(f.text, "Bad-fit examples: MegaCorp.");
  assertFalse(f.text.includes("stale raw example"));
  assertStringIncludes(f.text, "Stated disqualifiers (canonical Brain, including approved exclusions): Consumer retail, Crypto, Government.");
  assertStringIncludes(f.text, "disqualifiers: Consumer retail", "signal preferences still rendered from the effective profile");
});

// ── loader: isolation and failure ───────────────────────────────────────────
function fakeDb(tables: Record<string, { data?: unknown; error?: unknown; throws?: boolean }>) {
  const calls: Array<{ table: string; ws: unknown }> = [];
  return {
    calls,
    from(table: string) {
      const t = tables[table] ?? { data: [] };
      const q = {
        _ws: undefined as unknown,
        select() { return q; },
        eq(_c: string, v: unknown) { q._ws = v; calls.push({ table, ws: v }); return q; },
        limit() { if (t.throws) throw new Error("boom"); return Promise.resolve({ data: t.data, error: t.error ?? null }); },
        maybeSingle() { if (t.throws) throw new Error("boom"); return Promise.resolve({ data: t.data, error: t.error ?? null }); },
      };
      return q;
    },
  };
}

Deno.test("loader: reads only this workspace, renders three facts, and turns failures into 'could not be read'", async () => {
  const db = fakeDb({
    workspace_credit_balances: { data: { workspace_id: WS, balance_credits: 36, reserved_credits: 0 } },
    credit_transactions: { data: [
      { workspace_id: WS, kind: "grant", status: "granted", actual_credits: 50 },
      { workspace_id: "other", kind: "provider_call", status: "charged", actual_credits: 999 },
      { workspace_id: WS, kind: "provider_call", status: "charged", actual_credits: 14 },
    ] },
    accounts: { data: [{ workspace_id: WS, stage: "new" }, { workspace_id: "other", stage: "customer" }] },
  });
  const facts = await loadExecutiveFacts(db, { workspaceId: WS, profile: PROFILE, totals: TOTALS });
  assertEquals(facts.map((f) => f.source), ["orion_executive.goal_progress", "orion_executive.credits", "orion_executive.brain_examples"]);
  assert(db.calls.every((c) => c.ws === WS), "every read is filtered to the workspace");
  assertStringIncludes(facts[1].text, "provider call 14");
  assertFalse(facts[1].text.includes("999"), "another workspace's row never counts");
  assertStringIncludes(facts[0].text, "customers won: NOT TRACKED", "another workspace's 'customer' account never counts");

  const broken = fakeDb({ workspace_credit_balances: { throws: true }, credit_transactions: { error: { message: "denied" } }, accounts: { throws: true } });
  const f2 = await loadExecutiveFacts(broken, { workspaceId: WS, profile: PROFILE, totals: TOTALS });
  assertStringIncludes(f2[1].text, "Balance: COULD NOT BE READ");
  assertStringIncludes(f2[1].text, "by kind: could not be read");
  assertStringIncludes(f2[0].text, "customers won: COULD NOT BE READ");

  const otherRow = fakeDb({ workspace_credit_balances: { data: { workspace_id: "other", balance_credits: 500 } } });
  const f3 = await loadExecutiveFacts(otherRow, { workspaceId: WS, profile: PROFILE, totals: TOTALS });
  assertStringIncludes(f3[1].text, "no credit balance is recorded");
});

// ── END TO END: the digest loader with the executive context on and off ─────
// The shared R1.1 fixture (orionR11Fixture.ts) holds a SECOND workspace whose
// rows must never appear; credit tables are added here with rows for both.

const OTHER = "bbbbbbbb-0000-4000-8000-00000000r111";
const WITH_CREDITS = {
  ...TABLES,
  workspace_credit_balances: [
    { workspace_id: OTHER, balance_credits: 900, reserved_credits: 0 },
    { workspace_id: FIX_WS, balance_credits: 36, reserved_credits: 0 },
  ],
  credit_transactions: [
    { workspace_id: FIX_WS, kind: "grant", status: "granted", actual_credits: 50 },
    { workspace_id: FIX_WS, kind: "provider_call", status: "charged", actual_credits: 14 },
    { workspace_id: OTHER, kind: "provider_call", status: "charged", actual_credits: 777 },
  ],
};
const execSources = (d: { workspace?: { facts: Array<{ source: string }> } | null } | null) =>
  (d?.workspace?.facts ?? []).map((f) => f.source).filter((x) => x.startsWith("orion_executive."));

Deno.test("digest: executive off → no executive facts and no credit tables read (flag-off behaviour unchanged)", async () => {
  const read: string[] = [];
  const db = mockDb(WITH_CREDITS);
  const spy = { from(t: string) { read.push(t); return db.from(t); } };
  const d = await loadOrionEvidenceDigest(spy as never, { workspaceId: FIX_WS, userId: USER, message: S12, now: FIX_NOW });
  assert(d);
  assertEquals(execSources(d), []);
  assertFalse(read.includes("workspace_credit_balances") || read.includes("credit_transactions"));
});

Deno.test("digest: executive on → goal, credit and Brain facts for THIS workspace only", async () => {
  const d = await loadOrionEvidenceDigest(mockDb(WITH_CREDITS) as never,
    { workspaceId: FIX_WS, userId: USER, message: S12, now: FIX_NOW, executive: true, task: "complex_company_qa" });
  assertEquals(execSources(d), ["orion_executive.goal_progress", "orion_executive.credits", "orion_executive.brain_examples"]);
  const credits = d!.workspace!.facts.find((f) => f.source === "orion_executive.credits")!.text;
  assertStringIncludes(credits, "Balance: 36 credits available.");
  assertStringIncludes(credits, "provider call 14");
  assertFalse(credits.includes("900") || credits.includes("777"), "another workspace's balance or spend never appears");
});

Deno.test("digest: executive on, credit tables unreadable → 'could not be read', never 0", async () => {
  const d = await loadOrionEvidenceDigest(mockDb(WITH_CREDITS, ["workspace_credit_balances", "credit_transactions"]) as never,
    { workspaceId: FIX_WS, userId: USER, message: S12, now: FIX_NOW, executive: true });
  const credits = d!.workspace!.facts.find((f) => f.source === "orion_executive.credits")!.text;
  assertStringIncludes(credits, "Balance: COULD NOT BE READ");
  assertStringIncludes(credits, "by kind: could not be read");
  assertFalse(/Balance: 0\b/.test(credits));
});

Deno.test("digest: a non-member reads nothing, executive or not", async () => {
  const read: string[] = [];
  const db = mockDb(WITH_CREDITS);
  const spy = { from(t: string) { read.push(t); return db.from(t); } };
  const d = await loadOrionEvidenceDigest(spy as never, { workspaceId: FIX_WS, userId: OUTSIDER, message: S12, now: FIX_NOW, executive: true });
  assertEquals(d, null);
  assertFalse(read.includes("workspace_credit_balances") || read.includes("credit_transactions"));
});

Deno.test("digest: the hosted 61-lead workspace keeps the 8-record sample even with the executive context on", async () => {
  const d = await loadOrionEvidenceDigest(mockDb(WITH_CREDITS) as never,
    { workspaceId: FIX_WS, userId: USER, message: "Which of our leads best match our ICP? Rank them.", now: FIX_NOW, executive: true, task: "complex_company_qa" });
  assertEquals(d!.items.length, ORION_EVIDENCE_MAX_ITEMS, "61 leads > 12: a sample, with WORKSPACE TOTALS as the census");
});

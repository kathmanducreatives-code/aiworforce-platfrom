// ORION RANKED-LIST INTEGRITY (2026-12-18) — hosted acceptance of 0b8a6d75, S2 paraphrase 5: a ranking
// of the workspace's existing leads listed one company twice, placed 12-point leads above 34-point
// leads, then corrected itself in prose. The stored fit order is the contract; no score is computed.
import { assert, assertEquals, assertFalse, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { buildLeadTable, checkRankedList, rankedListFact, renderLeadTable } from "../../../supabase/functions/_shared/orionRankedList.ts";
import type { EvidenceItem } from "../../../supabase/functions/_shared/evidence/model.ts";
import { installFakeNetwork, type Row } from "../_helpers/fakeNetwork.ts";
import { CONVERSATION, modelRequest, sendTurn, SUPABASE_URL, WORKSPACE } from "../_helpers/pilotTurn.ts";

const lead = (id: string, name: string, fit: number | null, status = "pending", domain: string | null = null): EvidenceItem => ({
  id: `lead:${id}`, workspace_id: "w", source_type: "lead", source_url: null, published_at: null, retrieved_at: "2026-12-01T00:00:00Z",
  subject: { name, domain }, content: `Lead ${status}${fit == null ? "" : ` (fit ${fit})`}`, verification: "inference", confidence: "medium",
  permissions: { scope: "workspace", workspace_id: "w" }, provenance: { table: "lead_candidates", record_id: id }, score: fit,
});
// Northwind-like: two 34s, a 28, two 12s, one unscored, and a duplicate record of Acme.
const ALL = [lead("1", "Acme Fabrication", 34), lead("2", "Borealis Plastics", 34), lead("3", "Cobalt Machining", 28),
  lead("4", "Delta Castings", 12), lead("5", "Evergreen Tooling", 12), lead("6", "Foundry Six", null), lead("7", "Acme Fabrication", 30)];
const SAMPLE = ALL.slice(0, 6);
const T = buildLeadTable(ALL, SAMPLE);
const opts = { all: true, sampleSize: SAMPLE.length };

Deno.test("the table: one row per company, stored-fit order, explicit ties, unscored last, duplicates reported", () => {
  assertEquals(T.rows.map((r) => [r.position, r.name, r.fit, r.tie]), [
    [1, "Acme Fabrication", 34, true], [2, "Borealis Plastics", 34, true], [3, "Cobalt Machining", 28, false],
    [4, "Delta Castings", 12, true], [5, "Evergreen Tooling", 12, true], [6, "Foundry Six", null, false]]);
  assertEquals(T.duplicates, 1);
  assertEquals(T.rows[0].lead_ids, ["1", "7"]);
  assertEquals(T.rows[0].fits, [34, 30]);
  const fact = rankedListFact(T, { all: true, total: 7 }).text;
  assertStringIncludes(fact, "1. Acme Fabrication — not verified by ATLAS; fit 34 (records: 34, 30) (tied with Borealis Plastics)");
  assertStringIncludes(fact, "list all 6");
  assertStringIncludes(fact, "2 lead records of ONE company — list it once");
  assertStringIncludes(fact, "not a new assessment");
});

const HOSTED_FAILURE = [
  "Here is how your existing leads rank against the ICP:",
  "1. Delta Castings — fit 12 [E4]",
  "2. Evergreen Tooling — fit 12 [E5]",
  "3. Acme Fabrication — fit 34 [E1]",
  "4. Borealis Plastics — fit 34 [E2]",
  "5. Acme Fabrication — duplicate record [E1]",
  "6. Cobalt Machining — fit 28 [E3]",
  "Correction: Acme and Borealis (34) should be above the 12-point leads.",
].join("\n");

Deno.test("the hosted failure is caught: duplicate company, 12-point leads above 34-point leads, missing lead", () => {
  const c = checkRankedList(HOSTED_FAILURE, T, opts);
  assert(c.checked);
  assert(c.violations.some((v) => v.startsWith("Acme Fabrication is listed twice")), c.violations.join(" | "));
  assert(c.violations.some((v) => v.includes("Acme Fabrication (fit 34) is ranked below Delta Castings (fit 12)")), c.violations.join(" | "));
  assert(c.violations.some((v) => v.includes("missing: Foundry Six")), c.violations.join(" | "));
});

const GOOD = [
  "Ranked by the fit ATLAS stored (ties marked):",
  "1. **Acme Fabrication** — fit 34 (tie) [E1]. Missing: independent verification.",
  "2. **Borealis Plastics** — fit 34 (tie) [E2]. Missing: headcount evidence; not verified.",
  "3. Cobalt Machining — fit 28 [E3]; unverified.",
  "4. Evergreen Tooling — fit 12 [E5]",
  "5. Delta Castings — fit 12 [E4]",
  "6. Foundry Six — unscored; no fit score stored.",
  "",
  "Next steps:",
  "1. Verify Acme Fabrication and Borealis Plastics with ATLAS (needs your approval).",
].join("\n");

Deno.test("a correct answer passes: ties may swap, negated 'verified' is allowed, a later next-steps list is not a ranking", () => {
  const c = checkRankedList(GOOD, T, opts);
  assertEquals(c.violations, []);
  assertEquals(c.listed, 6);
});

Deno.test("positions, references, invented companies and unsupported claims", () => {
  const bad = [
    "1. Acme Fabrication — fit 34, verified fit [E1]",
    "3. Borealis Plastics — fit 34 [E9]",
    "4. Cobalt Machining — fit 28 [E1]",
    "5. Granite Works — strong fit",
  ].join("\n");
  const c = checkRankedList(bad, T, { all: false, sampleSize: SAMPLE.length });
  assert(c.violations.some((v) => v.startsWith("positions are not 1..3")), c.violations.join(" | "));
  assert(c.violations.some((v) => v.includes("[E9], which does not exist")), c.violations.join(" | "));
  assert(c.violations.some((v) => v.includes("Cobalt Machining cites [E1], which is about another company")), c.violations.join(" | "));
  assert(c.violations.some((v) => v.includes("Acme Fabrication is called verified")), c.violations.join(" | "));
  assert(c.violations.some((v) => v.includes("Granite Works")), c.violations.join(" | "));
  // A verified/qualified status supports the word.
  const q = buildLeadTable([lead("1", "Acme Fabrication", 34, "qualified"), lead("2", "Borealis Plastics", 20)], []);
  assertEquals(checkRankedList("1. Acme Fabrication — qualified, fit 34\n2. Borealis Plastics — fit 20", q, { all: true, sampleSize: 0 }).violations, []);
});

Deno.test("prose without a ranked list, or a list of one, is not checked", () => {
  assertFalse(checkRankedList("Acme Fabrication and Borealis Plastics are tied at 34.", T, opts).checked);
  assertFalse(checkRankedList("1. Acme Fabrication — fit 34", T, opts).checked);
});

Deno.test("the fallback is the stored order itself, labelled, with every company once and what is missing", () => {
  const out = renderLeadTable(T, { all: true, total: 7 });
  assertStringIncludes(out, "1. **Acme Fabrication** — not verified by ATLAS; fit 34 (records: 34, 30) (tied with Borealis Plastics)");
  assert(!/^\d+=\./m.test(out), "no \"N=.\" markers: Markdown does not render them as a list");
  assertStringIncludes(out, "6. **Foundry Six** — not verified by ATLAS; no fit score stored");
  assertStringIncludes(out, "not a new assessment");
  assertStringIncludes(out, "1 duplicate lead record");
  assertEquals(checkRankedList(out, T, opts).violations, [], "the fallback satisfies its own contract");
});

// ══ End to end through pilot-chat (only the network is faked) ═══════════════════════════════════
Deno.env.set("LEAD_CREDIT_ENFORCEMENT", "observe");
Deno.env.set("MODEL_SPEND_ENFORCEMENT", "observe");
const BRAIN = {
  schema_version: 2, company: { name: "Northwind", description: "Industrial software for manufacturers" },
  target_customer: { industries: ["Manufacturing"], geography: ["United States"], company_size: { min: 10, max: 200, label: "10-200" }, business_models: ["B2B"],
    disqualifiers: { industries: [], company_types: [], domains: [], keywords: [], titles: [] } },
  buyer_personas: ["VP Operations"], triggers: ["New plant"],
};
function tables(): Record<string, Row[]> {
  const leads = ALL.map((e, i) => ({ id: e.provenance.record_id, workspace_id: WORKSPACE, account_id: `a${i}`, status: "pending", fit_score: e.score,
    reason: null, created_at: "2026-12-01T09:00:00Z", accounts: { name: e.subject.name, domain: null, linkedin_url: null } }));
  return {
    conversations: [{ id: CONVERSATION, workspace_id: WORKSPACE, user_id: "user-1", title: "New chat", created_at: "2026-12-07T09:00:00Z" }],
    messages: [], workspace_members: [{ id: "wm", workspace_id: WORKSPACE, user_id: "user-1", role: "owner" }],
    company_brain: [{ id: "cb", workspace_id: WORKSPACE, onboarding_completed: true, updated_at: "2026-12-01T09:00:00Z", profile: BRAIN }],
    company_brain_memory: [], company_brain_revisions: [], company_brain_memory_proposals: [],
    lead_candidates: leads, accounts: [], contacts: [], outreach_drafts: [], saved_outputs: [], content_item: [],
    lisa_scan_runs: [], monitoring_subjects: [], monitoring_plans: [], signal_events: [], signal_event_evidence: [], signals: [],
    request_understanding_log: [], tasks: [], approvals: [], workspace_provider_connections: [],
  };
}
const S2 = "Which of our existing leads best match our ICP? Rank them and explain what evidence is missing for each.";
const READING = { ...modelRequest([{ objective: "read", entity: "company", references: [{ kind: "saved_set", value: "our existing leads", cardinality: "all" as const }] }]),
  asks: [{ text: "which best match our ICP, rank them", kind: "assess_fit", part_id: "part1" }, { text: "what evidence is missing", kind: "assess_fit", part_id: "part1" }] };

async function turn(firstAnswer: string, secondAnswer: string) {
  Deno.env.set("AGENTORY_ORION_EVIDENCE_CONTEXT", "true");
  const t = tables();
  const net = installFakeNetwork({ supabaseUrl: SUPABASE_URL, tables: t, modelReplies: [
    { when: (_u, s) => s.includes("REFERENCES — what the message points at"), content: READING },
    { when: (_u, s) => s.includes("BROKE THE RANKED LIST CONTRACT"), content: secondAnswer },
    { when: () => true, content: firstAnswer }] });
  try {
    const out = await sendTurn(S2, t, undefined, {});
    const meta = t.messages.find((m) => m.role === "assistant")?.metadata as Record<string, unknown> | undefined;
    return { out, meta, net };
  } finally { net.restore(); Deno.env.delete("AGENTORY_ORION_EVIDENCE_CONTEXT"); }
}

Deno.test("e2e: a broken ranking is regenerated once; a correct regeneration is shown", async () => {
  const { out, meta, net } = await turn(HOSTED_FAILURE, GOOD);
  assertEquals(out.status, 200);
  const rl = meta?.orion_ranked_list as Record<string, unknown>;
  assert(rl, `ranked-list contract applied: ${JSON.stringify(meta?.chat_brain)}`);
  assertEquals([rl.regenerated, rl.fallback], [true, false]);
  assertEquals(rl.violations_after, []);
  assertStringIncludes(out.content, "1. **Acme Fabrication**");
  assertFalse(out.content.includes("Correction:"));
  assertEquals(net.functionCalls.length, 0);
});

Deno.test("e2e: a regeneration that is still broken is replaced by the stored order (never a third call)", async () => {
  const { out, meta } = await turn(HOSTED_FAILURE, HOSTED_FAILURE);
  const rl = meta?.orion_ranked_list as Record<string, unknown>;
  assertEquals([rl.regenerated, rl.fallback], [true, true]);
  assertStringIncludes(out.content, "Your held leads, in stored order:");
  // Checked against this unit's table (the turn's own sample holds every lead record, so its refs go to E7).
  assertEquals(checkRankedList(out.content, T, { all: true, sampleSize: ALL.length }).violations.filter((v) => !v.includes("[E")), []);
});

Deno.test("e2e: a correct first answer costs no regeneration", async () => {
  const { out, meta } = await turn(GOOD, "unused");
  const rl = meta?.orion_ranked_list as Record<string, unknown>;
  assertEquals([rl.checked, rl.regenerated, rl.fallback], [true, false, false]);
  assertStringIncludes(out.content, "Foundry Six");
});

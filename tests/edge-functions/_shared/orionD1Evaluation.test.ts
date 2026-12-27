// ORION ON REAL DISCOVERY RESULTS (D1, 2026-12-19). Offline: stored records only, no provider, $0.
//
// What a D1 run leaves in the workspace: LISA events (some undated, most read from a newswire),
// hand-off leads linked to them by `signal_id`, ATLAS's company verification on those leads
// (qualified / pending / rejected), and older leads nobody verified. Before this patch ORION ranked
// all of them by stored fit alone — a company ATLAS rejected came first — took the wire's host as
// the company's domain, read a non-source date as the event date, filled "the three best" with
// unverified records, and called a provider-qualified lead "verified".
import { assert, assertEquals, assertFalse, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { ownSiteDomain, retrieveEvidence } from "../../../supabase/functions/_shared/evidence/retrieve.ts";
import { buildLeadTable, checkRankedList, rankedListFact, recommendable, renderLeadTable, type LeadTable } from "../../../supabase/functions/_shared/orionRankedList.ts";
import { buildOrionEvidenceDigest, selectEvidenceForQuestion } from "../../../supabase/functions/_shared/orionEvidenceContext.ts";
import type { EvidenceItem } from "../../../supabase/functions/_shared/evidence/model.ts";
import { installFakeNetwork, type Row } from "../_helpers/fakeNetwork.ts";
import { CONVERSATION, modelRequest, sendTurn, SUPABASE_URL, WORKSPACE } from "../_helpers/pilotTurn.ts";

const WS = "11111111-1111-4111-8111-111111111111";
const NOW = new Date("2026-12-20T12:00:00Z");

// Rows as PostgREST returns the retrieval's select (the verification read through aliased JSON paths).
type Lead = Record<string, unknown>;
// A hand-off lead as lead-pipeline writes it: the LISA event is on its discovery PLAN
// (task_plans.plan.lead_pipeline.source_signal.id) and `signal_id` is empty. `direct` sets signal_id instead.
const lead = (id: string, name: string, domain: string, fit: number | null, status: string, created: string,
  v: { verdict?: string; at?: string; stale?: string; signal?: string; direct?: boolean } = {}): Lead => ({
  id, status, fit_score: fit, reason: `stored reason for ${name}`, created_at: created,
  signal_id: v.signal && v.direct ? v.signal : null, plan_id: v.signal && !v.direct ? `plan-${v.signal}` : null,
  atlas_verdict: v.verdict ?? null, atlas_verified_at: v.at ?? null, atlas_verification_stale: v.stale ?? null,
  accounts: { name, domain, linkedin_url: null },
});
const signal = (id: string, company: string | null, url: string, o: { occurred?: string | null; basis?: string | null; eventDate?: string; domain?: string } = {}): Lead => ({
  id, signal_type: "expansion", lifecycle_status: "active", verification_status: "self_reported", confidence: "medium",
  occurred_at: o.occurred ?? null, occurred_at_basis: o.basis ?? null, observed_at: "2026-12-20T08:00:00Z", source_url: url,
  subject_key: (company ?? "topic").toLowerCase(), provider: "firecrawl",
  normalized_value: { lisa: { company: { name: company, ...(o.domain ? { domain: o.domain } : {}) }, title: `${company} expansion`, verification: { level: "single_source" },
    ...(o.eventDate ? { event_date: o.eventDate } : {}) } },
});

// A D1-shaped workspace: 2 older leads nobody verified (12-04), 3 hand-off leads ATLAS verified (12-20).
const D1_LEADS = [
  lead("L1", "Old Fab Co", "oldfab.com", 34, "new", "2026-12-04T10:00:00Z"),
  lead("L2", "Provider Qualified Inc", "pq.com", 30, "qualified", "2026-12-04T10:00:00Z"),
  lead("L3", "Prairie Metalworks", "prairiemetal.com", 22, "qualified", "2026-12-20T09:00:00Z", { verdict: "qualified", at: "2026-12-20T10:00:00Z", signal: "S1" }),
  lead("L4", "Megacorp Industries", "megacorp.com", 40, "rejected", "2026-12-20T09:00:00Z", { verdict: "rejected", at: "2026-12-20T10:00:00Z", signal: "S2" }),
  lead("L5", "Riverbend Plastics", "riverbend.com", 22, "new", "2026-12-20T09:00:00Z", { verdict: "pending", at: "2026-12-20T10:00:00Z", signal: "S3" }),
];
const plansFor = (leads: Lead[], ws = WS) => leads.filter((l) => l.plan_id).map((l) => ({ id: l.plan_id, workspace_id: ws,
  plan: { lead_pipeline: { plan_hash: "h", source_signal: { id: String(l.plan_id).replace(/^plan-/, ""), kind: "expansion" } } } }));
const D1_SIGNALS = [
  // The event name differs from the account name: the link is the record (signal_id), not the name.
  signal("S1", "Prairie Metalworks Inc.", "https://www.prnewswire.com/news/prairie-opens-plant", { occurred: "2026-12-10T00:00:00Z", basis: "source_reported", eventDate: "2026-12-10" }),
  signal("S2", "Megacorp Industries", "https://www.prnewswire.com/news/megacorp-expands", { basis: "unknown" }),
  signal("S3", "Riverbend Plastics", "https://www.prnewswire.com/news/riverbend-line", { occurred: "2026-12-20T08:00:00Z", basis: "observed" }),
];

// A query builder that returns the given rows for any chain (the retrieval's filters are tested elsewhere).
type Query = { [k: string]: unknown; then: (r: (x: unknown) => unknown) => unknown };
function fakeDb(tables: Record<string, unknown[]>): { from(t: string): Query } {
  const q = (rows: unknown[]): Query => {
    const b: Query = { select: () => b, eq: () => b, order: () => b, limit: () => b, in: () => b, gte: () => b,
      maybeSingle: async () => ({ data: null, error: null }), then: (r: (x: unknown) => unknown) => r({ data: rows, error: null }) };
    return b;
  };
  return { from: (t: string) => q(tables[t] ?? []) };
}
async function retrieve(leads = D1_LEADS, signals = D1_SIGNALS, plans: unknown[] = plansFor(leads)): Promise<EvidenceItem[]> {
  const got = await retrieveEvidence(fakeDb({ lead_candidates: leads.map((l) => ({ ...l, workspace_id: WS })), signal_events: signals, task_plans: plans }),
    { workspaceId: WS, skipMembershipCheck: true, limit: 50, perSourceLimit: 50, now: NOW });
  assert(got.ok);
  return got.items;
}
const byName = (items: EvidenceItem[], src: string, name: string) => items.find((e) => e.source_type === src && e.subject.name === name)!;
const MSG = "Recommend the three best companies to approach from the expansion run.";
async function d1Table(): Promise<{ items: EvidenceItem[]; sample: EvidenceItem[]; t: LeadTable }> {
  const items = await retrieve();
  const sample = selectEvidenceForQuestion(items, MSG, 8, NOW, { task: "complex_company_qa" });
  return { items, sample, t: buildLeadTable(items, sample) };
}
const refOf = (sample: EvidenceItem[], src: string, name: string) => sample.findIndex((e) => e.source_type === src && e.subject.name === name) + 1;

// ══ Retrieval: what ATLAS and LISA stored, read as stored ═══════════════════════════════════════

Deno.test("retrieval: a hand-off lead is linked to its LISA event through its plan, or directly by signal_id", async () => {
  const leads = [
    lead("P", "Via Plan Co", "viaplan.com", 20, "new", "2026-12-20T09:00:00Z", { signal: "S1" }),
    lead("D", "Direct Co", "direct.com", 20, "new", "2026-12-20T09:00:00Z", { signal: "S2", direct: true }),
    lead("N", "No Handoff Co", "nohandoff.com", 20, "new", "2026-12-04T09:00:00Z"),
  ];
  const items = await retrieve(leads, []);
  assertEquals(["Via Plan Co", "Direct Co", "No Handoff Co"].map((n) => byName(items, "lead", n).atlas?.signal_id), ["S1", "S2", null]);
  // A plan of ANOTHER workspace links nothing; an unreadable plan table links nothing and fails nothing.
  const foreign = await retrieve(leads, [], plansFor(leads, "22222222-2222-4222-8222-222222222222"));
  assertEquals(byName(foreign, "lead", "Via Plan Co").atlas?.signal_id, null);
  assertEquals(byName(foreign, "lead", "Direct Co").atlas?.signal_id, "S2");
});

Deno.test("retrieval: ATLAS's verification is read from the verification record, never from the lead's status", async () => {
  const items = await retrieve();
  assertEquals(byName(items, "lead", "Prairie Metalworks").atlas, { verdict: "qualified", verified_at: "2026-12-20T10:00:00Z", stale: false, signal_id: "S1" });
  assertEquals(byName(items, "lead", "Megacorp Industries").atlas?.verdict, "rejected");
  assertEquals(byName(items, "lead", "Riverbend Plastics").atlas?.verdict, "pending");
  // Status "qualified" from a provider-reported discovery reading is not a verification.
  assertEquals(byName(items, "lead", "Provider Qualified Inc").atlas, { verdict: null, verified_at: null, stale: false, signal_id: null });
});

Deno.test("retrieval: a verification past its 90-day window, or marked stale by a later discovery, is stale", async () => {
  const items = await retrieve([
    lead("A", "Aged Verification Co", "aged.com", 20, "qualified", "2026-08-01T00:00:00Z", { verdict: "qualified", at: "2026-08-01T00:00:00Z" }),
    lead("B", "Marked Stale Co", "marked.com", 20, "qualified", "2026-12-01T00:00:00Z", { verdict: "qualified", at: "2026-12-01T00:00:00Z", stale: "true" }),
    lead("C", "Current Co", "current.com", 20, "qualified", "2026-12-01T00:00:00Z", { verdict: "qualified", at: "2026-12-01T00:00:00Z" }),
  ], []);
  assertEquals(["Aged Verification Co", "Marked Stale Co", "Current Co"].map((n) => byName(items, "lead", n).atlas?.stale), [true, true, false]);
});

Deno.test("retrieval: only a source-reported date is an event date; an observed or unknown basis leaves the event undated", async () => {
  const items = await retrieve([], [
    ...D1_SIGNALS,
    // A legacy row with no basis keeps its occurred_at (nothing says it is not the event date).
    signal("S4", "Legacy Row Co", "https://legacyrow.com/news", { occurred: "2026-11-01T00:00:00Z", basis: null }),
  ]);
  assertEquals(byName(items, "lisa_signal", "Prairie Metalworks Inc.").published_at, "2026-12-10");
  assertEquals(byName(items, "lisa_signal", "Megacorp Industries").published_at, null);
  assertEquals(byName(items, "lisa_signal", "Riverbend Plastics").published_at, null, "observed 12-20 is not an event on 12-20");
  assertEquals(byName(items, "lisa_signal", "Legacy Row Co").published_at, "2026-11-01T00:00:00Z");
});

Deno.test("retrieval: a newswire's host is not the company's domain; the company's own site is", async () => {
  const items = await retrieve([], D1_SIGNALS);
  for (const n of ["Prairie Metalworks Inc.", "Megacorp Industries", "Riverbend Plastics"]) assertEquals(byName(items, "lisa_signal", n).subject.domain, null, n);
  assertEquals(ownSiteDomain("https://www.acme.com/news/plant", "Acme Fabrication"), "acme.com");
  assertEquals(ownSiteDomain("https://acme-fab.com/press", "Acme Fabrication"), "acme-fab.com");
  assertEquals(ownSiteDomain("https://www.industryweek.com/a", "Industry Corp"), null, "a word in common is not the company's site");
  assertEquals(ownSiteDomain("https://www.prnewswire.com/x", "Megacorp Industries"), null);
  assertEquals(ownSiteDomain("https://ford.com/x", "Ford"), "ford.com");
  // A stored company domain always wins.
  const own = await retrieve([], [signal("S9", "Delta Castings", "https://www.prnewswire.com/d", { domain: "deltacastings.com" })]);
  assertEquals(byName(own, "lisa_signal", "Delta Castings").subject.domain, "deltacastings.com");
});

// ══ The evidence ORION reads ══════════════════════════════════════════════════════════════════

Deno.test("digest: each lead says what ATLAS's verification stored; an undated event's freshness is unproven", async () => {
  const { sample } = await d1Table();
  const d = buildOrionEvidenceDigest({ items: sample, brain: null, sources: {}, now: NOW });
  const line = (src: string, name: string) => d.facts.find((f) => f.text.includes(`] ${name} (${src}`))!.text;
  assertStringIncludes(line("ATLAS lead record", "Prairie Metalworks"), "ATLAS verified it eligible on 2026-12-20");
  assertStringIncludes(line("ATLAS lead record", "Megacorp Industries"), "REJECTED by ATLAS verification on 2026-12-20: do not recommend pursuing it");
  assertStringIncludes(line("ATLAS lead record", "Riverbend Plastics"), "ATLAS verification pending on 2026-12-20");
  assertStringIncludes(line("ATLAS lead record", "Provider Qualified Inc"), "ATLAS has not verified this company");
  assertStringIncludes(line("LISA signal", "Megacorp Industries"), "FRESHNESS UNPROVEN: not evidence of a current buying trigger");
  assertStringIncludes(line("LISA signal", "Riverbend Plastics"), "event date not recorded");
  assertFalse(line("LISA signal", "Riverbend Plastics").includes("event date 2026-12-20"));
  assertStringIncludes(line("LISA signal", "Prairie Metalworks Inc."), "event date 2026-12-10, 10 days ago");
  assertFalse(line("LISA signal", "Prairie Metalworks Inc.").includes("FRESHNESS UNPROVEN"));
  // Referents never carry the publisher's domain.
  assertFalse(d.subjects.some((x) => x.domain === "prnewswire.com"), JSON.stringify(d.subjects));
});

Deno.test("digest: a stale verification is labelled stale, never as current", () => {
  const e: EvidenceItem = { id: "lead:x", workspace_id: WS, source_type: "lead", source_url: null, published_at: null, retrieved_at: "2026-08-01T00:00:00Z",
    subject: { name: "Aged Co", domain: null }, content: "Lead qualified", verification: "stale", confidence: "medium",
    permissions: { scope: "workspace", workspace_id: WS }, provenance: { table: "lead_candidates", record_id: "x" },
    atlas: { verdict: "qualified", verified_at: "2026-08-01T00:00:00Z", stale: true, signal_id: null } };
  const text = buildOrionEvidenceDigest({ items: [e], brain: null, sources: {}, now: NOW }).facts[0].text;
  assertStringIncludes(text, "ATLAS verification qualified on 2026-08-01 is STALE");
  assertFalse(text.includes("verified it eligible"));
});

// ══ The ranked-list contract ══════════════════════════════════════════════════════════════════

Deno.test("table: verification tier first (eligible, not verified/pending, rejected); the stored score never orders", async () => {
  const { t } = await d1Table();
  assertEquals(t.rows.map((r) => [r.position, r.name, r.verdict, r.tier]), [
    [1, "Prairie Metalworks", "qualified", 0],
    [2, "Old Fab Co", "not_verified", 1],
    [3, "Provider Qualified Inc", "not_verified", 1],
    [4, "Riverbend Plastics", "pending", 1],
    [5, "Megacorp Industries", "rejected", 2]]);
  // "Verified" needs ATLAS's verification; "qualified" may also come from the status.
  const pq = t.rows.find((r) => r.name === "Provider Qualified Inc")!;
  assertEquals([pq.supports_verified, pq.supports_qualified], [false, true]);
  assertEquals(t.rows[0].supports_verified, true);
  // Inside the unverified tier nothing separates the three yet; a verified or rejected company never ties with them.
  assertEquals(t.rows.filter((r) => r.tie).map((r) => r.name), ["Old Fab Co", "Provider Qualified Inc", "Riverbend Plastics"]);
});

Deno.test("table: the buying trigger is linked by signal_id, even when the event names the company differently", async () => {
  const { sample, t } = await d1Table();
  const prairie = t.rows.find((r) => r.name === "Prairie Metalworks")!;
  const ref = refOf(sample, "lisa_signal", "Prairie Metalworks Inc.");
  assert(ref > 0, "the event is in the sample");
  assertEquals(prairie.trigger_refs, [ref]);
  assert(prairie.refs.includes(ref));
  const fact = rankedListFact(t, { all: false, total: 5, count: 3 }).text;
  assertStringIncludes(fact, `buying trigger [E${ref}] (the LISA event this lead came from — give its event date, or say it has none)`);
  // Leads without a hand-off have no trigger.
  assertEquals(t.rows.find((r) => r.name === "Old Fab Co")!.trigger_refs, []);
});

Deno.test("contract: the count is a maximum, only verified companies are recommended, product fit is not assessed", async () => {
  const { t } = await d1Table();
  const fact = rankedListFact(t, { all: false, total: 5, count: 3 }).text;
  assertStringIncludes(fact, "1 verified eligible by ATLAS, 1 rejected by ATLAS verification");
  assertStringIncludes(fact, "1. Prairie Metalworks — ATLAS verified eligible on 2026-12-20;");
  assertStringIncludes(fact, "5. Megacorp Industries — REJECTED by ATLAS verification on 2026-12-20 — never recommend;");
  assertStringIncludes(fact, "list AT MOST 3. It is a maximum, not a target — fewer (even none) is the right answer");
  assertStringIncludes(fact, "1 company is verified eligible by ATLAS: recommend ONLY it (at most 3)");
  assertStringIncludes(fact, "product fit (NOT ASSESSED: no commercial assessment exists on this deployment");
  // Without a count, no count rule.
  assertFalse(rankedListFact(t, { all: false, total: 5 }).text.includes("list AT MOST"));
});

// ══ The checker ═══════════════════════════════════════════════════════════════════════════════

Deno.test("checker: a verification-first answer of one verified company passes (one line is checked with a count)", async () => {
  const { sample, t } = await d1Table();
  const reply = [
    `1. **Prairie Metalworks** — ATLAS verified it eligible on 2026-12-20; trigger: opened a plant (event date 2026-12-10) [E${refOf(sample, "lisa_signal", "Prairie Metalworks Inc.")}]. Product fit not assessed.`,
    "",
    "Not recommended yet: Old Fab Co, Provider Qualified Inc and Riverbend Plastics need ATLAS verification first; Megacorp Industries was rejected.",
  ].join("\n");
  const c = checkRankedList(reply, t, { all: false, sampleSize: sample.length, count: 3 });
  assertEquals([c.checked, c.listed, c.violations], [true, 1, []]);
});

Deno.test("checker: the pre-D1 answer (rejected first, four listed, provider status called verified) is caught", async () => {
  const { sample, t } = await d1Table();
  const reply = ["1. Megacorp Industries — fit 40", "2. Old Fab Co — fit 34", "3. Provider Qualified Inc — verified, fit 30", "4. Prairie Metalworks — fit 22"].join("\n");
  const v = checkRankedList(reply, t, { all: false, sampleSize: sample.length, count: 3 }).violations;
  for (const want of [
    "Megacorp Industries was rejected by ATLAS verification and must not be recommended",
    "4 companies are listed; at most 3 were asked for",
    "Prairie Metalworks (verified eligible) is ranked below Megacorp Industries (rejected by ATLAS)",
    "Old Fab Co is recommended, but not verified by ATLAS; with verified companies held, recommend only those and name the others after the list",
    "Provider Qualified Inc is called verified, but not verified by ATLAS (status qualified)",
  ]) assert(v.includes(want), `${want}\n— got: ${v.join(" | ")}`);
});

Deno.test("checker: a single recommendation of a rejected company is checked and refused", async () => {
  const { sample, t } = await d1Table();
  const c = checkRankedList("1. Megacorp Industries — the biggest expansion", t, { all: false, sampleSize: sample.length, count: 3 });
  assert(c.checked);
  assert(c.violations.includes("Megacorp Industries was rejected by ATLAS verification and must not be recommended"), c.violations.join(" | "));
});

Deno.test("checker: zero is a valid answer — a reply recommending none is not a violation", async () => {
  const { sample, t } = await d1Table();
  const c = checkRankedList("None of the companies from this run can be recommended yet: ATLAS verified none of them eligible.", t,
    { all: false, sampleSize: sample.length, count: 3 });
  assertEquals(c.violations, []);
});

Deno.test("checker: 'qualified' from the status is allowed; 'verified' is not", async () => {
  const { sample, t } = await d1Table();
  const base = (claim: string) => checkRankedList(["1. Prairie Metalworks — verified eligible", `2. Provider Qualified Inc — ${claim}`].join("\n"), t,
    { all: false, sampleSize: sample.length }).violations.filter((x) => x.startsWith("Provider Qualified Inc is called"));
  assertEquals(base("qualified by its stored status"), []);
  assertEquals(base("verified"), ["Provider Qualified Inc is called verified, but not verified by ATLAS (status qualified)"]);
  assertEquals(base("not yet verified"), []);
});

Deno.test("checker: 'list all our leads' lists a rejected company too — last, labelled — without a violation", async () => {
  const { sample, t } = await d1Table();
  const out = renderLeadTable(t, { all: true, total: 5 });
  assertStringIncludes(out, "5. **Megacorp Industries** — REJECTED by ATLAS verification");
  assertEquals(checkRankedList(out, t, { all: true, sampleSize: sample.length }).violations, []);
});

// ══ The deterministic fallback ════════════════════════════════════════════════════════════════

Deno.test("fallback with a count: verified only, the rest named as not recommended, and it satisfies its own contract", async () => {
  const { sample, t } = await d1Table();
  const out = renderLeadTable(t, { all: false, total: 5, count: 3 });
  assertStringIncludes(out, "Up to 3 of your held leads, in ranked order:");
  assertStringIncludes(out, "1. **Prairie Metalworks** — ATLAS verified eligible on 2026-12-20");
  assertFalse(/^2\. /m.test(out), "only one company can be recommended");
  assertStringIncludes(out, "Only 1 company can be recommended of the 3 asked for.");
  assertStringIncludes(out, "Not recommended until ATLAS verifies them: Old Fab Co, Provider Qualified Inc, Riverbend Plastics (pending).");
  assertStringIncludes(out, "Not recommended (rejected by ATLAS verification): Megacorp Industries.");
  assertStringIncludes(out, "Product fit is not assessed");
  assertEquals(checkRankedList(out, t, { all: false, sampleSize: sample.length, count: 3 }).violations, []);
});

Deno.test("fallback: every company rejected — none can be recommended, and nothing is listed", async () => {
  const items = await retrieve([
    lead("R1", "Rejected One", "r1.com", 40, "rejected", "2026-12-20T09:00:00Z", { verdict: "rejected", at: "2026-12-20T10:00:00Z" }),
    lead("R2", "Rejected Two", "r2.com", 35, "rejected", "2026-12-20T09:00:00Z", { verdict: "rejected", at: "2026-12-20T10:00:00Z" }),
  ], []);
  const t = buildLeadTable(items, items);
  assertEquals(recommendable(t), []);
  const out = renderLeadTable(t, { all: false, total: 2, count: 3 });
  assertStringIncludes(out, "None of the held companies can be recommended: every one was rejected by ATLAS verification.");
  assertFalse(/^\d+\. /m.test(out));
});

Deno.test("ties: a tie the count cuts through is said; a tie across tiers is not a tie", async () => {
  const items = await retrieve([
    lead("A", "Alpha Plant", "alpha.com", 30, "qualified", "2026-12-20T09:00:00Z", { verdict: "qualified", at: "2026-12-20T10:00:00Z" }),
    lead("B", "Beta Plant", "beta.com", 25, "qualified", "2026-12-20T09:00:00Z", { verdict: "qualified", at: "2026-12-20T10:00:00Z" }),
    lead("C", "Gamma Plant", "gamma.com", 25, "qualified", "2026-12-20T09:00:00Z", { verdict: "qualified", at: "2026-12-20T10:00:00Z" }),
    lead("D", "Delta Plant", "delta.com", 25, "new", "2026-12-04T09:00:00Z"),
  ], []);
  const t = buildLeadTable(items, items);
  assertEquals(t.rows.map((r) => [r.name, r.tie]), [["Alpha Plant", true], ["Beta Plant", true], ["Gamma Plant", true], ["Delta Plant", false]]);
  const fact = rankedListFact(t, { all: false, total: 4, count: 2 }).text;
  assertStringIncludes(fact, "Position 2 (Beta Plant) is tied with Gamma Plant, which falls outside the 2 asked for: say so in words");
  assertStringIncludes(fact, "2. Beta Plant (tied with Alpha Plant, Gamma Plant) — ATLAS verified eligible on 2026-12-20;");
  assertFalse(fact.includes("tied with Delta Plant"), "an unverified company is not tied with a verified one");
  const out = renderLeadTable(t, { all: false, total: 4, count: 2 });
  assertStringIncludes(out, "Beta Plant is tied with Gamma Plant, which is not shown: the stored record does not separate them.");
  assert(!/^\d+=\./m.test(out));
  // Either side of the tie may be listed second.
  const swapped = ["1. Alpha Plant — verified eligible", "2. Gamma Plant — verified eligible (tied with Beta Plant)"].join("\n");
  assertEquals(checkRankedList(swapped, t, { all: false, sampleSize: items.length, count: 2 }).violations, []);
});

Deno.test("control: a workspace nobody verified is still listed, each company called not verified", async () => {
  const items = await retrieve([
    lead("1", "Acme Fabrication", "acme.com", 34, "new", "2026-12-04T10:00:00Z"),
    lead("2", "Borealis Plastics", "borealis.com", 28, "new", "2026-12-04T10:00:00Z"),
    lead("3", "Cobalt Machining", "cobalt.com", 12, "new", "2026-12-04T10:00:00Z"),
  ], []);
  const t = buildLeadTable(items, items);
  assertEquals(t.rows.map((r) => [r.name, r.tier]), [["Acme Fabrication", 1], ["Borealis Plastics", 1], ["Cobalt Machining", 1]]);
  const fact = rankedListFact(t, { all: false, total: 3, count: 2 }).text;
  assertStringIncludes(fact, "No company is verified eligible by ATLAS. Any company you list must be called \"not verified\"");
  const reply = ["1. Acme Fabrication — not verified", "2. Borealis Plastics — not verified"].join("\n");
  assertEquals(checkRankedList(reply, t, { all: false, sampleSize: items.length, count: 2 }).violations, []);
  const out = renderLeadTable(t, { all: false, total: 3, count: 2 });
  assertStringIncludes(out, "2. **Borealis Plastics** (tied with Acme Fabrication, Cobalt Machining) — not verified by ATLAS;");
  assertEquals(checkRankedList(out, t, { all: false, sampleSize: items.length, count: 2 }).violations, []);
});

// ══ End to end through pilot-chat (only the network is faked; $0) ═════════════════════════════

const BRAIN = {
  schema_version: 2, company: { name: "Northwind", description: "Industrial software for manufacturers" },
  target_customer: { industries: ["Manufacturing"], geography: ["United States"], company_size: { min: 10, max: 200, label: "10-200" }, business_models: ["B2B"],
    disqualifiers: { industries: [], company_types: [], domains: [], keywords: [], titles: [] } },
  buyer_personas: ["VP Operations"], triggers: ["New plant"],
};
function e2eTables(): Record<string, Row[]> {
  return {
    conversations: [{ id: CONVERSATION, workspace_id: WORKSPACE, user_id: "user-1", title: "New chat", created_at: "2026-12-07T09:00:00Z" }],
    messages: [], workspace_members: [{ id: "wm", workspace_id: WORKSPACE, user_id: "user-1", role: "owner" }],
    company_brain: [{ id: "cb", workspace_id: WORKSPACE, onboarding_completed: true, updated_at: "2026-12-01T09:00:00Z", profile: BRAIN }],
    company_brain_memory: [], company_brain_revisions: [], company_brain_memory_proposals: [], brain_decision_events: [],
    lead_candidates: D1_LEADS.map((l, i) => ({ ...l, workspace_id: WORKSPACE, account_id: `a${i}` })) as Row[], accounts: [], contacts: [], outreach_drafts: [], saved_outputs: [], content_item: [],
    lisa_scan_runs: [], monitoring_subjects: [], monitoring_plans: [], signal_events: D1_SIGNALS.map((s) => ({ ...s, workspace_id: WORKSPACE })) as Row[], signal_event_evidence: [], signals: [],
    request_understanding_log: [], tasks: [], approvals: [], workspace_provider_connections: [],
    task_plans: plansFor(D1_LEADS, WORKSPACE) as Row[],
  };
}
const E2E_MSG = "Of the companies we already hold, recommend the three best to approach.";
const E2E_READING = { ...modelRequest([{ objective: "read", entity: "company", count: 3, references: [{ kind: "saved_set", value: "the companies we already hold", cardinality: "all" as const }] }]),
  asks: [{ text: "recommend the three best to approach", kind: "evaluate_recommend", part_id: "part1" }] };
const PRE_D1_ANSWER = ["Here are the three best:", "1. Megacorp Industries — fit 40, biggest expansion", "2. Old Fab Co — fit 34", "3. Provider Qualified Inc — verified, fit 30"].join("\n");

async function e2e(first: string, second: string) {
  Deno.env.set("AGENTORY_ORION_EVIDENCE_CONTEXT", "true");
  Deno.env.set("LEAD_CREDIT_ENFORCEMENT", "observe");
  Deno.env.set("MODEL_SPEND_ENFORCEMENT", "observe");
  const t = e2eTables();
  const prompts: string[] = [];
  const net = installFakeNetwork({ supabaseUrl: SUPABASE_URL, tables: t, modelReplies: [
    { when: (_u, s) => s.includes("REFERENCES — what the message points at"), content: E2E_READING },
    { when: (_u, s) => { if (s.includes("RANKED LIST CONTRACT")) prompts.push(s); return s.includes("BROKE THE RANKED LIST CONTRACT"); }, content: second },
    { when: () => true, content: first }] });
  try {
    const out = await sendTurn(E2E_MSG, t, undefined, {});
    const meta = t.messages.find((m) => m.role === "assistant")?.metadata as Record<string, unknown> | undefined;
    return { out, meta, net, prompts };
  } finally { net.restore(); Deno.env.delete("AGENTORY_ORION_EVIDENCE_CONTEXT"); }
}

Deno.test("e2e: the count reaches ORION's contract, and a pre-D1 answer twice ends in the verified-only fallback", async () => {
  const { out, meta, net, prompts } = await e2e(PRE_D1_ANSWER, PRE_D1_ANSWER);
  assertEquals(out.status, 200);
  const rl = meta?.orion_ranked_list as Record<string, unknown>;
  assert(rl, `ranked-list contract applied: ${JSON.stringify(meta?.chat_brain)}`);
  assertEquals([rl.version, rl.count, rl.verified_rows, rl.rejected_rows, rl.regenerated, rl.fallback], ["orion-ranked-list-v3", 3, 1, 1, true, true]);
  assert((rl.violations as string[]).includes("Megacorp Industries was rejected by ATLAS verification and must not be recommended"));
  assert(prompts.some((p) => p.includes("list AT MOST 3")), "the count is in the prompt ORION answered");
  // The hand-off link resolved through task_plans over the (faked) REST API: Prairie Metalworks' row names its trigger.
  assert(prompts.some((p) => /Prairie Metalworks — ATLAS verified eligible[^\n]*buying trigger \[E\d+\]/.test(p)), "the trigger link reached the prompt");
  assertStringIncludes(out.content, "1. **Prairie Metalworks** — ATLAS verified eligible");
  assertFalse(/^\d+\. \*\*Megacorp/m.test(out.content));
  assertStringIncludes(out.content, "Not recommended (rejected by ATLAS verification): Megacorp Industries.");
  assertEquals(net.functionCalls.length, 0, "no function (and so no provider) was called");
});

Deno.test("e2e: a correct verification-first answer with why it matters, why now and the next step costs no regeneration", async () => {
  const good = ["1. **Prairie Metalworks** — ATLAS verified it eligible.",
    "   - Why it matters: it meets every required Company Brain rule on the stored verification [E1].",
    "   - Why now: its plant opening has an event date (2026-12-10), the event this lead came from.",
    "   - Next step: ATLAS finds the VP Operations there — needs your approval; LYRA then drafts an approach for your review.", "",
    "Old Fab Co, Provider Qualified Inc and Riverbend Plastics (pending) need verification before anyone approaches them. Product fit is not assessed."].join("\n");
  const { meta } = await e2e(good, "unused");
  const rl = meta?.orion_ranked_list as Record<string, unknown>;
  assertEquals([rl.checked, rl.violations, rl.regenerated, rl.fallback], [true, [], false, false]);
  const rec = rl.recommendations as Record<string, unknown>;
  assertEquals([rec.version, rec.cards, rec.checked, rec.violations, rec.appended], ["orion-recommendations-v3", 1, true, [], false]);
});

Deno.test("e2e: an answer without why now / next step, twice, keeps ORION's correct order and appends the stored cards", async () => {
  const bare = ["1. **Prairie Metalworks** — ATLAS verified it eligible.", "",
    "Old Fab Co, Provider Qualified Inc and Riverbend Plastics (pending) need verification before anyone approaches them."].join("\n");
  const { out, meta, prompts, net } = await e2e(bare, bare);
  const rl = meta?.orion_ranked_list as Record<string, unknown>;
  const rec = rl.recommendations as Record<string, unknown>;
  assertEquals([rl.regenerated, rl.fallback, rec.appended], [true, false, true]);
  assert((rec.violations as string[]).some((v) => v.includes("Why now")), JSON.stringify(rec.violations));
  assert(prompts.some((p) => p.includes("RECOMMENDATION CARDS (1 of 1 recommendable")), "the cards reached ORION's prompt");
  assertStringIncludes(out.content, "1. **Prairie Metalworks** — ATLAS verified it eligible.");
  assertStringIncludes(out.content, "Recommendations from stored records (1), in ranked order:");
  assertStringIncludes(out.content, "Why it matters: ATLAS verified it meets every required Company Brain rule on 2026-12-20");
  assertStringIncludes(out.content, "Why now: ");
  assertStringIncludes(out.content, "2026-12-10");
  assertStringIncludes(out.content, "the event this lead came from");
  assertStringIncludes(out.content, "Next step: ATLAS: find the decision-maker at prairiemetal.com");
  assertStringIncludes(out.content, "needs your approval; spends provider credit");
  assertFalse(/Megacorp/.test(out.content.split("Recommendations from stored records")[1]), "a rejected company never gets a card");
  assertEquals(net.functionCalls.length, 0, "no function (and so no provider) was called");
});

// ── Isolation: the cards read only this workspace, and only for a member ─────────────────────────
const OTHER_WS = "99999999-9999-4999-8999-999999999999";
async function e2eWith(mutate: (t: Record<string, Row[]>) => void, answer: string) {
  Deno.env.set("AGENTORY_ORION_EVIDENCE_CONTEXT", "true");
  Deno.env.set("LEAD_CREDIT_ENFORCEMENT", "observe");
  Deno.env.set("MODEL_SPEND_ENFORCEMENT", "observe");
  const t = e2eTables();
  mutate(t);
  const prompts: string[] = [];
  const net = installFakeNetwork({ supabaseUrl: SUPABASE_URL, tables: t, modelReplies: [
    { when: (_u, s) => s.includes("REFERENCES — what the message points at"), content: E2E_READING },
    { when: (_u, s) => { prompts.push(s); return true; }, content: answer }] });
  try {
    const out = await sendTurn(E2E_MSG, t, undefined, {});
    const meta = t.messages.find((m) => m.role === "assistant")?.metadata as Record<string, unknown> | undefined;
    return { out, meta, prompts };
  } finally { net.restore(); Deno.env.delete("AGENTORY_ORION_EVIDENCE_CONTEXT"); }
}

Deno.test("isolation e2e: another workspace's verified lead, signal and Brain goal never reach this workspace's cards", async () => {
  const { meta, prompts } = await e2eWith((t) => {
    t.lead_candidates.push({ ...lead("FX", "Foreign Verified Co", "foreign.com", 99, "qualified", "2026-12-20T09:00:00Z", { verdict: "qualified", at: "2026-12-20T10:00:00Z", signal: "SX", direct: true }), workspace_id: OTHER_WS, account_id: "fx" } as Row);
    t.signal_events.push({ ...signal("SX", "Foreign Verified Co", "https://foreign.com/news", { occurred: "2026-12-21T00:00:00Z", basis: "source_reported" }), workspace_id: OTHER_WS } as Row);
    t.company_brain_memory.push({ id: "gx", workspace_id: OTHER_WS, category: "goals", kind: "fact", fact_key: "goal", value: { text: "Win foreign plants" }, status: "approved", created_at: "2026-12-01T00:00:00Z" } as Row);
  }, "1. **Prairie Metalworks** — ATLAS verified it eligible.");
  const cardsPrompt = prompts.find((p) => p.includes("RECOMMENDATION CARDS")) ?? "";
  assert(cardsPrompt, "the cards were built");
  assertFalse(cardsPrompt.includes("Foreign Verified Co"));
  assertFalse(cardsPrompt.includes("Win foreign plants"));
  assertEquals((meta?.orion_ranked_list as Record<string, unknown>).verified_rows, 1);
});

Deno.test("isolation e2e: a user who is not a member gets no evidence, no ranked list and no cards", async () => {
  const { meta, prompts } = await e2eWith((t) => { t.workspace_members = [{ id: "wm", workspace_id: WORKSPACE, user_id: "someone-else", role: "owner" }]; }, "ok");
  assertFalse(prompts.some((p) => p.includes("RECOMMENDATION CARDS") || p.includes("Prairie Metalworks")));
  assertFalse(!!meta?.orion_ranked_list);
});

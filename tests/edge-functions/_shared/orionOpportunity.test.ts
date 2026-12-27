// OPPORTUNITY DIMENSIONS through the real ORION path (docs/architecture/opportunity-intelligence). Each audited
// fault has its own test, so a regression names the fault. $0: no network, no model.
import { assert, assertEquals, assertFalse, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { contactSwing, run } from "../../../scripts/dev/opportunity/compare.ts";
import { type CCompany, COMPARISONS, type CScenario } from "../../../scripts/dev/opportunity/scenarios.ts";
import { checkRankedList, rankedListFact, renderLeadTable } from "../../../supabase/functions/_shared/orionRankedList.ts";
import { buildRecommendations, recommendationFact, recommendationView, renderRecommendations } from "../../../supabase/functions/_shared/orionRecommendations.ts";
import { buildLeadTable } from "../../../supabase/functions/_shared/orionRankedList.ts";
import { orionAssessmentFor } from "../../../supabase/functions/_shared/orionAssessmentReadModel.ts";
import { collectExecutiveContext } from "../../../supabase/functions/_shared/executiveBriefContext.ts";
import { resultFromSavedLead } from "../../../supabase/functions/_shared/collab/atlasMissionLink.ts";
import { renderMemoryForPrompt } from "../../../supabase/functions/_shared/memoryReader.ts";
import { loadWorkspaceFacts } from "../../../supabase/functions/_shared/orionWorkspaceFacts.ts";
import { retrieveEvidence } from "../../../supabase/functions/_shared/evidence/retrieve.ts";
import { type DimensionInput, opportunityDimensions } from "../../../supabase/functions/_shared/opportunityDimensions.ts";
import { loadTeamRejections, teamRejectionText } from "../../../supabase/functions/_shared/teamRejections.ts";
import type { EvidenceItem } from "../../../supabase/functions/_shared/evidence/model.ts";

const NOW = new Date("2026-12-26T12:00:00Z"), WS = "aaaaaaaa-0000-4000-8000-000000000001";
const ok = { size: "ok", sizeBy: "proven", hq: "ok", hqBy: "proven", label: "Machinery Manufacturing" } as const;
const one = (c: CCompany, more: CCompany[] = []) => {
  const r = run({ id: "t", asks: "", companies: [c, ...more], above: [], action: {} } as CScenario);
  return { ...r, card: r.cards.find((x) => x.name === c.name)!, row: r.table.rows.find((x) => x.name === c.name)! };
};

for (const s of COMPARISONS) Deno.test(`scenario · ${s.id}: ${s.asks}`, () => assertEquals(run(s).fails, []));

Deno.test("changing only the person on file changes no order, tier, fit, confidence, intent or decision", () => {
  const { moved, companies } = contactSwing();
  assert(companies > 25, String(companies));
  assertEquals(moved, []);
});

// What the pipeline stores: the outreach rank, its explanation, and a founder with a phone.
const discoveryLead = (over: Record<string, unknown> = {}) => ({ id: "L1", workspace_id: WS, account_id: "A1", contact_id: "C1", lead_type: "lead_pipeline", status: "new", fit_score: 87,
  reason: "Ranked 87: founder title (+40), phone listed (+20), formerly Staffing and Recruiting", created_at: "2026-12-20T00:00:00Z", contact_verification: "verified", outreach_readiness: "blocked",
  accounts: { name: "Kestrel Forge", domain: "kestrel.example", industry: "Metal Manufacturing" }, contacts: { title: "Founder, formerly Staffing and Recruiting" }, ...over });
/** A chainable stand-in for the PostgREST client: every filter returns the table's rows. */
const db = (tables: Record<string, unknown[]>) => ({ from: (t: string) => { const rows = tables[t] ?? [];
  const b: Record<string, unknown> = { then: (f: (v: unknown) => unknown) => Promise.resolve({ data: rows, error: null }).then(f) };
  for (const k of ["select", "eq", "order", "limit", "in", "gte", "lte", "lt", "gt", "is", "not", "neq", "or", "range"]) b[k] = () => b;
  b.maybeSingle = () => Promise.resolve({ data: rows[0] ?? null, error: null });
  return b; } });
async function retrieved(lead: Record<string, unknown>): Promise<EvidenceItem> {
  const got = await retrieveEvidence(db({ lead_candidates: [lead] }) as never, { workspaceId: WS, skipMembershipCheck: true, limit: 50, perSourceLimit: 50, now: NOW });
  assert(got.ok);
  return got.items.find((e) => e.source_type === "lead")!;
}

Deno.test("the evidence ORION reads carries neither the outreach rank nor its explanation nor the title in its text", async () => {
  const e = await retrieved(discoveryLead());
  assertEquals(e.content, "Lead new — provider-reported industry Metal Manufacturing");
  assertFalse(/87|founder|phone|staffing/i.test(JSON.stringify({ ...e, person: null })), JSON.stringify(e));
  assertEquals(e.person, { title: "Founder, formerly Staffing and Recruiting", role_verified: true, readiness: "blocked" });
  // Another agent's lead keeps its reason: that text is about the company.
  assertStringIncludes((await retrieved(discoveryLead({ lead_type: "research", reason: "Opened a plant in Ohio" }))).content, "Opened a plant in Ohio");
});

Deno.test("fault 4: the text exclusions are matched against no longer contains the contact's title", async () => {
  const e = await retrieved(discoveryLead());
  const seen: string[] = [];
  buildRecommendations({ table: buildLeadTable([e], [e]), sample: [e], all: [e], goals: [], now: NOW, excluded: (x) => { seen.push(JSON.stringify(x)); return null; } });
  assert(seen.length > 0);
  assert(seen.every((x) => !/staffing/i.test(x)), seen.join());
});

Deno.test("fault 1: a company proven to fail a required rule is barred from the reply, the cards and the fallback", () => {
  const { table, card, row, all } = one({ name: "Bigfield Industries", ...ok, size: "bad", title: "Founder & CEO", phone: true }, [{ name: "Harbor Fasteners", ...ok }]);
  assertEquals([row.tier, card.recommendable], [2, false]);
  const rules = { all: false, sampleSize: all.length };
  assert(checkRankedList("1. Harbor Fasteners — ready to review\n2. Bigfield Industries — larger", table, rules).violations.some((v) => v.startsWith("Bigfield Industries is not eligible")));
  assertStringIncludes(rankedListFact(table, { all: false, total: 2 }).text, "Bigfield Industries — NOT ELIGIBLE");
  assertStringIncludes(renderLeadTable(table, { ...rules, count: 2 }), "Not recommended (not eligible): Bigfield Industries");
});

Deno.test("fault 2: a contradicted event is no reason to act, in the order or in the commercial assessment", () => {
  const ev = (level: "corroborated" | "contradicted") => one({ name: "Summit Presswork", ...ok, verdict: "qualified", signals: [{ type: "expansion", title: "Summit Presswork opens a plant", days: 5, level, handoff: true }] });
  const good = ev("corroborated"), bad = ev("contradicted");
  assertEquals([good.row.dimensions!.buying_intent.level, bad.row.dimensions!.buying_intent.level], ["confirmed", "unknown"]);
  assertEquals(bad.card.why_now.status, "none");
  const score = (r: typeof good) => { const lead = r.all.find((e) => e.source_type === "lead")!, signal = r.all.find((e) => e.source_type === "lisa_signal")!;
    const of = (s: EvidenceItem | null) => JSON.stringify(orionAssessmentFor({ lead, d2: lead.d2!, signal: s, profile: null, buyerPersonas: [], now: NOW }).opportunity); return [of(signal), of(null)]; };
  assertEquals(score(bad)[0], score(bad)[1], "worth exactly as much as no event");
  assert(score(good)[0] !== score(good)[1], "a sound event still counts");
});

Deno.test("fault 3: a newer event is shown instead of the old one that created the lead", () => {
  const { card } = one({ name: "Lakeshore Molding", ...ok, verdict: "qualified", signals: [
    { type: "expansion", title: "Lakeshore Molding opened a plant", days: 300, level: "corroborated", handoff: true },
    { type: "leadership_change", title: "Lakeshore Molding names a new COO", days: 9, level: "single_source" }] });
  assertStringIncludes(card.why_now.summary!, "new COO");
  assertEquals([card.why_now.status, card.why_now.link], ["recent", "same_company"]);
});

Deno.test("fault 5: a rule a person marked mandatory that nobody checked is unknown, so the company is not eligible", async () => {
  const e: EvidenceItem = { ...(await retrieved(discoveryLead())), atlas: { verdict: null, verified_at: null, stale: false, signal_id: null } };
  const profile = { target_customer: { industries: ["Manufacturing"], geography: ["United States"], company_size: { min: 10, max: 200 }, strength: { geography: { level: "mandatory", basis: "user_declared", restriction_basis: "operational" }, company_size: { level: "mandatory", basis: "user_declared" } } } };
  const at = (atlas: EvidenceItem["atlas"]) => orionAssessmentFor({ lead: { ...e, atlas }, d2: { ...e.d2!, qualification_checks: [], verification_checks: null }, signal: null, profile, buyerPersonas: [], now: NOW });
  const a = at(e.atlas);
  const mandatory = a.rules.filter((r) => r.strength === "mandatory");
  assert(mandatory.length >= 2, JSON.stringify(a.rules));
  assert(mandatory.every((r) => r.result === "unknown"), JSON.stringify(mandatory));
  assert(a.eligibility.status !== "eligible", a.eligibility.text);
  assertFalse(at({ verdict: "qualified", verified_at: "2026-12-20T00:00:00Z", stale: false, signal_id: null }).rules.some((r) => r.label.includes("not checked")), "ATLAS's own verdict already covers the Brain");
});

Deno.test("the person decides the next step only: a blocked contact is a review, a missing one is a search", () => {
  const signals = [{ type: "expansion", title: "Tallgrass Metalworks opens a plant", days: 5, level: "corroborated" as const }];
  const nobody = one({ name: "Tallgrass Metalworks", ...ok, verdict: "qualified", signals });
  const blocked = one({ name: "Tallgrass Metalworks", ...ok, verdict: "qualified", signals, title: "COO", roleVerified: true, blocked: true });
  assertEquals(nobody.row.dimensions!.decision, blocked.row.dimensions!.decision);
  assertStringIncludes(nobody.card.next_action.action, "find the decision-maker");
  assertStringIncludes(blocked.card.next_action.action, "outreach blocker");
  assertEquals([blocked.card.next_action.paid, blocked.row.dimensions!.buyer_suitability.level], [false, "matches_verified"]);
});

const QUALIFIED = { atlas_verdict: "qualified", atlas_verified_at: "2026-12-24T00:00:00Z" };
const cardFor = async (over: Record<string, unknown>, rejected?: () => string | null) => { const e = await retrieved(discoveryLead(over));
  return buildRecommendations({ table: buildLeadTable([e], [e]), sample: [e], all: [e], goals: [], now: NOW, rejected })[0]; };

Deno.test("a closed lead stays closed when ATLAS says qualified; only ATLAS's own out-of-date rejection is checked again", async () => {
  for (const atlas of [{}, QUALIFIED, { ...QUALIFIED, atlas_verdict: "pending" }]) {
    for (const status of ["rejected", "disqualified", "dismissed", "archived"]) {
      const c = await cardFor({ status, ...atlas });
      assertEquals([c.dimensions.decision.action, c.recommendable], ["exclude", false], `${status} ${JSON.stringify(atlas)}`);
      assertStringIncludes(c.not_recommended_because!, `its saved status is "${status}"`);
    }
  }
  const stale = await cardFor({ status: "rejected", atlas_verdict: "rejected", atlas_verified_at: "2026-06-01T00:00:00Z" });
  assertEquals(stale.dimensions.decision.action, "qualify_further");
  assertEquals((await cardFor({ status: "new" })).dimensions.decision.action, "qualify_further");
});

Deno.test("a person's rejection beats ATLAS's qualified verdict on the card, and without it the company is offered", async () => {
  const no = "rejected by a person on your team on 2026-12-25";
  const c = await cardFor({ status: "qualified", ...QUALIFIED }, () => no);
  assertEquals([c.recommendable, c.dimensions.decision.action, c.dimensions.company_fit.level, c.not_recommended_because], [false, "exclude", "not_eligible", `not actionable: ${no}`]);
  assert((await cardFor({ status: "qualified", ...QUALIFIED }, () => null)).recommendable);
});

const answer = (over: Partial<DimensionInput>) => opportunityDimensions({ excluded_by: null, atlas: { verdict: null, stale: false },
  rules: [{ label: "industry", strength: "mandatory", result: "met", basis: "proven" }, { label: "company size", strength: "mandatory", result: "met", basis: "proven" }],
  signals: [{ status: "recent", verification: "verified", summary: "opened a plant" }], buyer: { title: null, personas: [], role_verified: false }, contact: { on_file: false, readiness: null }, ...over });
const EXCLUSION = { label: "excluded company type (Consumer Retail)", strength: "excluded", basis: "provider_reported" } as const;

Deno.test("an unanswered exclusion, or ATLAS's own pending verdict, keeps a company out of 'prioritize for review'", () => {
  const rules = answer({}).decision.action === "prioritize_for_review" ? [{ label: "industry", strength: "mandatory", result: "met", basis: "proven" } as const] : [];
  assertEquals(rules.length, 1, "without either, the same company is prioritized");
  const open = answer({ rules: [...rules, { ...EXCLUSION, result: "unknown" }] });
  assertEquals([open.decision.action, open.evidence_confidence.level], ["qualify_further", "partly_verified"]);
  assertStringIncludes(open.decision.why, "Consumer Retail");
  assertEquals(answer({ rules: [...rules, { ...EXCLUSION, result: "met", basis: "proven" }] }).decision.action, "prioritize_for_review", "answered: not excluded");
  assertEquals(answer({ rules: [...rules, { ...EXCLUSION, result: "unknown" }], atlas: { verdict: "qualified", stale: false } }).decision.action, "prioritize_for_review", "ATLAS's current verdict settles it");
  const pending = answer({ atlas: { verdict: "pending", stale: false } });
  assertEquals([pending.decision.action, pending.decision.why], ["qualify_further", "ATLAS verification is pending: not every criterion is confirmed"]);
});

const events = (rows: Array<[string, string, string, string]>) => rows.map(([subject_kind, subject_ref, outcome, decided_at], n) => ({ id: `d${n}`, subject_kind, subject_ref, outcome, decided_at }));
Deno.test("team rejections: the latest decision about the company stands; a read that fails is not 'none'", async () => {
  const t = await loadTeamRejections(db({ brain_decision_events: events([
    ["recommendation", "kestrel.example", "rejected", "2026-01-02T10:00:00Z"], ["recommendation", "lifted.example", "rejected", "2026-12-01T10:00:00Z"],
    ["account", "A9", "accepted", "2026-12-02T10:00:00Z"]]), lead_candidates: [] }), WS);
  assertEquals(t.of({ domain: "https://www.Kestrel.example/about" })?.at, "2026-01-02T10:00:00.000Z", "it does not expire");
  assertEquals(t.of({ domain: "lifted.example", account_ids: ["A9"] }), null, "a later Good fit on the same company lifts it");
  assertEquals([t.readable, t.of({ domain: "other.example" })], [true, null]);
  // One decision on a lead reaches every other record of that account.
  const byLead = await loadTeamRejections(db({ brain_decision_events: events([["lead", "L1", "rejected", "2026-12-02T10:00:00Z"]]), lead_candidates: [{ id: "L1", account_id: "A1" }] }), WS);
  assert(byLead.of({ lead_ids: ["L2"], account_ids: ["A1"] }));
  // A decision saved in Company Brain memory counts the same.
  const saved = [{ scope: "account", scope_ref: "A1", value: { outcome: "rejected" }, updated_at: "2026-12-03T00:00:00Z" }] as never;
  assert((await loadTeamRejections(db({}), WS, saved)).of({ account_ids: ["A1"] }));
  const failing = (error: unknown) => { const q: Record<string, unknown> = { then: (f: (v: unknown) => unknown) => Promise.resolve({ data: null, error }).then(f) };
    for (const k of ["select", "eq", "in", "order", "limit", "lte"]) q[k] = () => q; return { from: () => q } as never; };
  const down = await loadTeamRejections(failing({ message: "timeout" }), WS);
  assertEquals([down.readable, teamRejectionText(down, { domain: "x.example" })], [false, "your team's earlier rejections could not be read just now"]);
  assert((await loadTeamRejections(failing({ code: "PGRST205", message: "Could not find the table" }), WS)).readable, "not installed here: no decisions to read");
});

Deno.test("no prompt, card or fallback says a fit number, and the panel gets the answers apart", () => {
  for (const s of COMPARISONS) {
    const r = run(s), opts = { all: true, sampleSize: r.all.length, total: r.table.rows.length };
    const text = [rankedListFact(r.table, opts).text, recommendationFact(r.cards).text, renderLeadTable(r.table, opts), renderRecommendations(r.cards)].join("\n");
    assertFalse(/\bfit(?: score)?[: ]+\d/i.test(text), s.id);
    for (const c of recommendationView(r.cards)) assertEquals(Object.keys(c.dimensions!).sort(), ["buyer_suitability", "buying_intent", "company_fit", "contact_readiness", "decision", "evidence_confidence"]);
  }
});

Deno.test("the brief and the ATLAS hand-off no longer read the outreach rank as fit or confidence", async () => {
  const row = { id: "L1", workspace_id: WS, account_id: "A1", lead_type: "lead_pipeline", status: "new", fit_score: 87, reason: "Ranked 87: founder title", priority: null, next_action: null, signal_id: null, created_at: "2026-12-25T00:00:00Z", updated_at: "2026-12-25T00:00:00Z" };
  const held = db({ lead_candidates: [row, { ...row, id: "L2", lead_type: "research", reason: "Opened a plant" }], accounts: [{ id: "A1", workspace_id: WS, name: "Kestrel Forge" }] });
  const brief = JSON.stringify(await collectExecutiveContext(held as never, WS, { now: NOW } as never));
  assertFalse(brief.includes("Ranked 87"), brief.slice(0, 600));
  assertStringIncludes(brief, "Opened a plant");

  const handoff = { id: "H1", decided_at: "2026-12-01T00:00:00Z", signal_ids: ["S1"], company: { name: "Kestrel Forge", domain: "kestrel.example" } };
  const conf = (over: Record<string, unknown>) => resultFromSavedLead(handoff as never, [{ id: "L1", status: "qualified", reason: null, created_at: "2026-12-20T00:00:00Z", account_id: "A1", accounts: { domain: "kestrel.example" }, ...over }] as never)!.confidence;
  assertEquals([conf({ fit_score: 99 }), conf({ atlas_verdict: "qualified" }), conf({ atlas_verdict: "qualified", atlas_verification_stale: "true" }), conf({ checks: [{ actor: "apify_linkedin_company_details", result: "pass" }] })], ["low", "high", "low", "medium"]);
});

Deno.test("workspace facts name the stored number for what it is: an outreach rank, never fit", async () => {
  const f = await loadWorkspaceFacts(db({ accounts: [{ id: "A1", workspace_id: WS, name: "Kestrel Forge", domain: "kestrel.example" }],
    lead_candidates: [{ id: "L1", workspace_id: WS, account_id: "A1", status: "new", fit_score: 87, rank_factors: [{ points: 40 }] }] }) as never, { workspaceId: WS, message: "What about Kestrel Forge?", now: NOW });
  const text = f.facts.map((x) => x.text).join("\n");
  assertStringIncludes(text, "outreach rank 87 (discovery order by contact title, phone and industry words; not company fit)");
  assertFalse(/\bfit(?: score)?[: ]+\d|stored fit/i.test(text), text);
});

Deno.test("the conversation memory in Pilot's prompt never calls the outreach order fit, nor repeats its explanation", () => {
  const lead = { id: "L1", plan_id: null, lead_type: "lead_pipeline", status: "new", fit_score: 87, priority: null, reason: "Ranked 87: founder title (+40)", account: { name: "Kestrel Forge" }, contact: null };
  const memory = { lead_candidates: [lead, { ...lead, id: "L2", lead_type: "research", reason: "Opened a plant" }], accounts: [], contacts: [], outreach_drafts: [], saved_outputs: [], last_plan_id: null, has_any_memory: true };
  const text = renderMemoryForPrompt(memory as never);
  assertFalse(text.includes("Ranked 87"), text);
  assertStringIncludes(text, '"outreach_order_not_company_fit": 87');
  assertStringIncludes(text, "Opened a plant");
  assertEquals(memory.lead_candidates[0].fit_score, 87, "the stored order still picks who to contact first");
});

Deno.test("an exclusion only a label points to: verify first, never excluded, never called verified, and gone once settled", () => {
  const rule = (basis: "proven" | "provider_reported") => ({ label: 'your exclusion "industry Staffing"', strength: "excluded" as const, result: "not_met" as const, basis });
  const met = { label: "company size", strength: "mandatory" as const, result: "met" as const, basis: "proven" as const };
  const recent = [{ status: "recent" as const, verification: "verified" as const, summary: "opens a plant" }];
  const of = (rules: DimensionInput["rules"]) => answer({ rules, signals: recent, atlas: { verdict: "qualified", stale: false } });
  assertEquals([of([met]).decision.action, of([met]).order_key[0]], ["prioritize_for_review", 0]);
  const label = of([met, rule("provider_reported")]);
  assertEquals([label.decision.action, label.order_key[0], label.evidence_confidence.level], ["qualify_further", 1, "partly_verified"]);
  assertStringIncludes(label.decision.why, 'verify first: it may match your exclusion "industry Staffing", but only a stored label or text says so');
  assertEquals(of([met, rule("proven")]).decision.action, "exclude", "ATLAS's own proof still excludes");
});

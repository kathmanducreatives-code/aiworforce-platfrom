// D2 · mandatory/preferred criteria, the four-question assessment, the shared commercial assessment
// on M0's single-flight store, the account-based decision-maker path and the ORION brief.
// Everything is mocked: no provider, model or database call.
import { assert, assertEquals, assertMatch, assertNotMatch } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { resolveStrengths, type CriterionInput } from "../../../supabase/functions/_shared/commercial/criteriaStrength.ts";
import { assessCompany, personaFor, type CompanyAssessmentInput, type CompanyAssessmentD2 } from "../../../supabase/functions/_shared/commercial/companyAssessment.ts";
import { assessmentContextInputs, brainSlice, runSharedAssessment, validateCommercialResponse } from "../../../supabase/functions/_shared/commercial/sharedAssessment.ts";
import type { AssessmentStore, BudgetLine, ClaimOutcome } from "../../../supabase/functions/_shared/commercial/assessmentStore.ts";
import { ModelCallError, contextHash } from "../../../supabase/functions/_shared/commercial/assessmentStore.ts";
import { canonicalDomain, dmIdempotencyKey, dmSigner, DM_HARD_CAPS, planDecisionMakers, runDecisionMakers, type DmLedger, type DmResult, type DmRunDeps } from "../../../supabase/functions/_shared/commercial/accountDecisionMakers.ts";
import { planSigner } from "../../../supabase/functions/_shared/leadPipeline/planToken.ts";
import { orionCompanyBrief } from "../../../supabase/functions/_shared/commercial/orionCommercialBrief.ts";

const WS = "b808bdab-224a-4dff-84e1-35273cd2b2d7";
const OTHER_WS = "00000000-0000-4000-8000-000000000999";
const ACC = "11111111-1111-4111-8111-111111111111";
const SECRET = "test-secret-not-a-real-key-0123456789";
const PERSONAS = ["CEO", "Founder", "Operations Director", "Head of Operations"];

// ── criteria strength ────────────────────────────────────────────────────────

const CRIT: CriterionInput[] = [
  { id: "geo", kind: "hard", dimension: "geography", label: "United States", source: "company_brain_policy" },
  { id: "size", kind: "hard", dimension: "company_size", label: "10–200 employees", source: "company_brain_policy" },
  { id: "ind", kind: "hard", dimension: "industry", label: "Manufacturing", source: "user_explicit" },
  { id: "bm", kind: "target", dimension: "business_model", label: "B2B", source: "company_brain_preference" },
  { id: "x", kind: "hard", dimension: "exclusion", label: "Warehousing", source: "company_brain_policy" },
];
const brainWith = (strength: Record<string, unknown>) => ({ target_customer: { strength } });

Deno.test("criteria: request-stated → mandatory; Brain mandatory only when a person set it; size preferred for Northwind", () => {
  const s = resolveStrengths(CRIT, brainWith({
    geography: { level: "mandatory", basis: "user_declared", restriction_basis: "legal" },
    company_size: { level: "preferred", basis: "user_declared" },
  }));
  const by = Object.fromEntries(s.map((c) => [c.id, c]));
  assertEquals([by.geo.strength, by.geo.restriction_basis], ["mandatory", "legal"]);
  assertEquals(by.size.strength, "preferred");
  assertEquals([by.ind.strength, by.ind.basis], ["mandatory", "request_stated"]);
  assertEquals(by.bm.strength, "preferred");
  assertEquals(by.x.strength, "excluded");
});

Deno.test("criteria negatives: AI-set mandatory ignored; geography without restriction basis not enforced; no entry = ambiguous_legacy with a warning", () => {
  const s = resolveStrengths(CRIT, brainWith({
    geography: { level: "mandatory", basis: "user_declared" },          // no restriction_basis
    company_size: { level: "mandatory", basis: "ai_draft" },            // not a person
  }));
  const by = Object.fromEntries(s.map((c) => [c.id, c]));
  assertEquals(by.geo.strength, "preferred"); assert(by.geo.warnings[0].includes("restriction basis"));
  assertEquals(by.size.strength, "preferred"); assert(by.size.warnings[0].includes("without a person's approval"));
  const legacy = resolveStrengths(CRIT, {}).find((c) => c.id === "size")!;
  assertEquals([legacy.strength, legacy.basis], ["mandatory", "ambiguous_legacy"]);
  assert(legacy.warnings.length === 1);
  const inferred = resolveStrengths([{ id: "i", kind: "hard", dimension: "industry", label: "SaaS", source: "user_inferred" }], {})[0];
  assertEquals(inferred.strength, "preferred");
});

// ── fixtures ─────────────────────────────────────────────────────────────────

const STRENGTHS = resolveStrengths(CRIT, brainWith({
  geography: { level: "mandatory", basis: "user_declared", restriction_basis: "operational" },
  company_size: { level: "preferred", basis: "user_declared" },
}));
const EVIDENCE = [
  { id: "ev:rec", kind: "verification_record" as const, url: "https://www.linkedin.com/company/brightline-machining", observed_at: "2026-12-19T10:00:00Z", excerpt: "Brightline Machining · 140 employees · Dayton, Ohio" },
  { id: "ev:web", kind: "website" as const, url: "https://brightlinemachining.com/about", observed_at: "2026-12-19T10:01:00Z", excerpt: "precision parts for industrial OEMs" },
  { id: "ev:sig", kind: "lisa_signal" as const, url: "https://news.example-wire.com/brightline-new-plant", observed_at: "2026-12-18T08:00:00Z", excerpt: "opens a 60,000 sq ft plant" },
  { id: "ev:lo", kind: "provider_record" as const, url: null, observed_at: "2026-12-19T10:02:00Z" },
];
function input(over: Partial<CompanyAssessmentInput> = {}): CompanyAssessmentInput {
  return {
    workspace_id: WS, account_id: ACC, company: { name: "Brightline Machining", domain: "brightlinemachining.com" },
    criteria: STRENGTHS,
    checks: [
      { criterion_id: "geo", result: "pass", basis: "proven", reason: "Dayton, Ohio", evidence_ids: ["ev:rec"] },
      { criterion_id: "size", result: "fail", basis: "proven", reason: "about 240 employees, above 200", evidence_ids: ["ev:rec"] },
      { criterion_id: "ind", result: "pass", basis: "proven", reason: "precision machining", evidence_ids: ["ev:web"] },
      { criterion_id: "bm", result: "unknown", basis: "proven", reason: "", evidence_ids: [] },
      { criterion_id: "x", result: "pass", basis: "proven", reason: "not a warehouse", evidence_ids: ["ev:web"] },
    ],
    evidence: EVIDENCE,
    signals: [
      { id: "sig1", kind: "expansion", event_date: "2026-12-17", date_basis: "published", verification: "corroborated", in_scope: true, evidence_ids: ["ev:sig"] },
      { id: "sig2", kind: "expansion", event_date: null, date_basis: null, verification: "unverified", in_scope: true, prospect_status: "not_a_prospect", evidence_ids: ["ev:sig"] },
    ],
    people: [
      { name: "Dana Ruiz", title: "Co-Founder & CEO", source: "leadocean", company_domain: "brightlinemachining.com", evidence_ids: ["ev:lo"] },
      { name: "Sam Lee", title: "Head of Sales", source: "leadocean", company_domain: "brightlinemachining.com", evidence_ids: ["ev:lo"] },
    ],
    buyer_personas: PERSONAS,
    commercial: { state: "none" },
    user_decision: { state: "none" },
    ...over,
  };
}

Deno.test("assessment: four questions stay separate; a preferred deviation never rejects; product fit not assessed", () => {
  const a = assessCompany(input());
  assertEquals(a.eligibility.status, "eligible");
  assertEquals(a.alignment.summary, { aligned: 0, deviation: 1, unknown: 1 });
  assertEquals(a.buying_trigger.status, "present");
  assertEquals(a.buying_trigger.signals.map((s) => s.id), ["sig1"]);             // not_a_prospect is never a trigger
  assertEquals(a.buyer_fit.status, "reported_unverified");
  assertEquals(a.buyer_fit.people.map((p) => p.persona), ["CEO"]);              // Head of Sales is not a persona
  assertEquals(a.product_fit.status, "not_assessed");
  assert(a.actionable);
  assert(!("qualified" in a));
});

Deno.test("assessment negatives: provider-only failure → pending; proven exclusion → ineligible; unknown evidence ids → unknown, counted", () => {
  const prov = assessCompany(input({ checks: input().checks.map((c) => c.criterion_id === "geo" ? { ...c, result: "fail", basis: "provider_reported", reason: "HQ listed in Canada" } : c) }));
  assertEquals([prov.eligibility.status, prov.eligibility.basis], ["pending", "provider_reported"]);
  assert(prov.actionable);
  const exc = assessCompany(input({ checks: input().checks.map((c) => c.criterion_id === "x" ? { ...c, result: "fail", reason: "3PL warehouse" } : c) }));
  assertEquals(exc.eligibility.status, "ineligible"); assert(exc.eligibility.excluded_by); assert(!exc.actionable);
  const ghost = assessCompany(input({ checks: input().checks.map((c) => c.criterion_id === "geo" ? { ...c, result: "fail", evidence_ids: ["ev:does-not-exist"] } : c) }));
  assertEquals(ghost.eligibility.status, "pending");                             // a check without evidence decides nothing
  assert(ghost.dropped_evidence_refs >= 1);
  const rejected = assessCompany(input({ user_decision: { state: "rejected", reason: "competitor" } }));
  assert(!rejected.actionable);
  assertEquals(personaFor("Head of Sales", ["Head of Operations"]), null);
  assertEquals(personaFor("VP, Operations", ["Operations Director"]), null);
});

// ── shared commercial assessment on an in-memory M0 store ────────────────────

function memStore() {
  const rows = new Map<string, { id: string; status: string; result?: unknown; response?: unknown; attempts: number }>();
  const spend = new Map<string, number>();
  let n = 0;
  const calls: string[] = [];
  const store: AssessmentStore = {
    async claim(i): Promise<ClaimOutcome> {
      calls.push("claim");
      const k = `${i.workspaceId}|${i.accountId}|${i.contextHash}`;
      const r = rows.get(k);
      if (r?.status === "current") return { outcome: "reuse", assessment_id: r.id, status: "current", result: r.result };
      if (r?.status === "failed") return { outcome: "refused", reason: "failed", assessment_id: r.id };
      const used = spend.get(i.budget.line_id) ?? 0;
      if (used + i.reserveUsd > i.budget.line_cap_usd) return { outcome: "refused", reason: "budget_line_exhausted" };
      spend.set(i.budget.line_id, used + i.reserveUsd);
      const row = r ?? { id: `as-${++n}`, status: "computing", attempts: 0 };
      row.attempts++; rows.set(k, row);
      return { outcome: "call", assessment_id: row.id, call_id: `call-${n}-${row.attempts}`, attempt: row.attempts, attempt_key: `${row.id}:${row.attempts}` };
    },
    async recordResponse() { calls.push("record"); return { ok: true, accepted: true }; },
    async failCall() { calls.push("fail"); return { ok: true }; },
    async complete(i) {
      calls.push(`complete:${i.outcome}`);
      for (const r of rows.values()) if (r.id === i.assessmentId) { r.status = i.outcome; r.result = i.result; }
      return { ok: true, status: i.outcome };
    },
  };
  return { store, calls, spend };
}
const BUDGET: BudgetLine = { line_id: "verify:plan1:assessmentModelUsd", line_cap_usd: 0.02 };
const MODEL = { model: "gpt-5.6-luna", prompt_version: "orion-commercial-draft-0", params: { max_output_tokens: 900 } };
const GOOD = {
  headline: "Expanding precision machinist with a new plant",
  product_fit: { summary: "a new plant needs dispatch coordination from day one", evidence_ids: ["ev:sig"] },
  commercial_reasons: [{ text: "Opening a 60,000 sq ft plant", evidence_ids: ["ev:sig"] }, { text: "Has 900 trucks", evidence_ids: ["ev:rec"] }],
  deviation_assessment: [{ criterion_id: "size", matters: false, why: "240 is close to the preferred 200 ceiling", evidence_ids: ["ev:rec"] }],
  risks: ["single plant"], open_questions: ["who runs dispatch?"], confidence: "medium",
};

Deno.test("shared assessment: one model call, validated, then reused at $0 by a second consumer (task kind not in the hash)", async () => {
  const a = assessCompany(input());
  const ctx = await assessmentContextInputs(a, brainSlice(STRENGTHS, PERSONAS), MODEL);
  const { store, calls, spend } = memStore();
  let modelCalls = 0;
  const deps = { store, worker: "w1", reserveUsd: 0.006, budget: BUDGET, call: { model: MODEL.model, prompt_version: MODEL.prompt_version, schema_version: "x", input_summary: {} },
    callModel: async () => { modelCalls++; return { response: GOOD, usage: { in: 1000, out: 300 } }; }, price: () => 0.0006 };
  const first = await runSharedAssessment(deps, a, ctx);
  assertEquals(first.state, "current");
  const r = (first as { result: { commercial_reasons: { text: string }[]; dropped: { reasons: number }; product_fit: unknown } }).result;
  assertEquals(r.commercial_reasons.map((x) => x.text), ["Opening a 60,000 sq ft plant"]);   // "900 trucks" is not in the input
  assertEquals(r.dropped.reasons, 1);
  const again = await runSharedAssessment(deps, a, ctx);
  assertEquals([again.state, (again as { reused: boolean }).reused, modelCalls], ["current", true, 1]);
  assertEquals(spend.get(BUDGET.line_id), 0.006);
  assert(calls.includes("complete:current"));
  // ORION reads the assessment back as product fit, with its evidence.
  const withPf = assessCompany(input({ commercial: { state: "current", assessment_id: "as-1", product_fit: r.product_fit as { summary: string; evidence_ids: string[] } } }));
  assertEquals(withPf.product_fit.status, "assessed");
  // A Brain change makes a new context.
  const ctx2 = await assessmentContextInputs(a, brainSlice(STRENGTHS, [...PERSONAS, "Plant Manager"]), MODEL);
  assert(await contextHash(ctx) !== await contextHash(ctx2));
});

Deno.test("shared assessment negatives: never for non-actionable; budget refusal → not_assessed_budget; no retry; forbidden answers fail", async () => {
  const { store } = memStore();
  let modelCalls = 0;
  const base = { store, worker: "w", reserveUsd: 0.006, budget: BUDGET, call: { model: "m", prompt_version: "p", schema_version: "s", input_summary: {} }, price: () => 0.001 };
  const excluded = assessCompany(input({ checks: input().checks.map((c) => c.criterion_id === "x" ? { ...c, result: "fail" } : c) }));
  const ctxX = await assessmentContextInputs(excluded, brainSlice(STRENGTHS, PERSONAS), MODEL);
  const nx = await runSharedAssessment({ ...base, callModel: async () => { modelCalls++; return { response: GOOD, usage: {} }; } }, excluded, ctxX);
  assertEquals([nx.state, modelCalls], ["not_actionable", 0]);

  const a = assessCompany(input());
  const ctx = await assessmentContextInputs(a, brainSlice(STRENGTHS, PERSONAS), MODEL);
  const tight = await runSharedAssessment({ ...base, budget: { line_id: "tiny", line_cap_usd: 0.001 }, callModel: async () => { modelCalls++; return { response: GOOD, usage: {} }; } }, a, ctx);
  assertEquals([tight.state, modelCalls], ["not_assessed_budget", 0]);

  const flaky = await runSharedAssessment({ ...base, budget: { line_id: "flaky", line_cap_usd: 1 }, callModel: async () => { modelCalls++; throw new ModelCallError("timeout", "timeout", true); } }, a, ctx);
  assertEquals([flaky.state, (flaky as { reason: string }).reason, modelCalls], ["failed", "transport_failed", 1]);

  assertEquals(validateCommercialResponse({ ...GOOD, eligibility: "eligible" }, a).ok, false);
  assertEquals(validateCommercialResponse({ ...GOOD, headline: "A qualified lead", commercial_reasons: [{ text: "Fully qualified buyer", evidence_ids: ["ev:sig"] }], product_fit: null }, a).ok, false);
  assertEquals(validateCommercialResponse({ ...GOOD, deviation_assessment: [] }, a).ok, false);           // must cover the deviation
  const mand = validateCommercialResponse({ ...GOOD, deviation_assessment: [...GOOD.deviation_assessment, { criterion_id: "geo", matters: true, why: "Ohio", evidence_ids: ["ev:rec"] }] }, a);
  assert(mand.ok && mand.result.dropped.deviations === 1);                                               // never re-argues a mandatory rule
});

// ── account-based decision-makers ────────────────────────────────────────────

function dmWorld(over: Partial<{ role: string; assessment: CompanyAssessmentD2 | null; domain: string | null; accWs: string; unit: number | null; personas: string[] }> = {}) {
  const assessment = over.assessment === undefined ? assessCompany(input()) : over.assessment;
  const ledger = new Map<string, { state: "in_progress" | "settled" | "failed"; result?: DmResult; cost?: number | null }>();
  const providerCalls: { domain: string; titles: string[]; limit: number; idempotencyKey: string }[] = [];
  let providerResponse: { people: Record<string, unknown>[]; cost_usd: number } | Error = {
    cost_usd: 0.05,
    people: [
      { name: "Dana Ruiz", title: "Co-Founder & CEO", company_domain: "brightlinemachining.com", email: "dana@brightlinemachining.com", phone: "+1 555 0100", profile_url: "https://www.linkedin.com/in/dana" },
      { name: "Pat Kim", title: "Head of Operations", company_domain: "https://www.brightlinemachining.com/" },
      { name: "Lee Park", title: "Head of Sales", company_domain: "brightlinemachining.com" },
      { name: "Imposter", title: "CEO", company_domain: "brightline-holdings.com" },
    ],
  };
  const dmLedger: DmLedger = {
    async claim({ key }) {
      const r = ledger.get(key);
      if (r?.state === "settled") return { state: "settled", result: r.result! };
      if (r?.state === "failed") return { state: "failed", code: "unexpected_charge" };
      if (r) return { state: "in_progress" };
      ledger.set(key, { state: "in_progress" });
      return { state: "new" };
    },
    async settle({ key, result, costUsd }) { ledger.set(key, { state: "settled", result, cost: costUsd }); },
    async fail({ key, costUsd }) { ledger.set(key, { state: "failed", cost: costUsd }); },
  };
  const deps = async (): Promise<DmRunDeps> => ({
    loadAccount: async (ws, id) => id === ACC ? { id: ACC, workspace_id: over.accWs ?? WS, name: "Brightline Machining", domain: over.domain === undefined ? "brightlinemachining.com" : over.domain } : null,
    loadAssessment: async () => assessment,
    buyerPersonas: async () => over.personas ?? PERSONAS,
    capability: async () => ({ provider: "leadocean", enabled: over.unit !== null, unit_usd: over.unit === undefined ? 0.01 : over.unit, reason: "LeadOcean is not connected" }),
    signer: await dmSigner(SECRET),
    ledger: dmLedger,
    searchPeople: async (i) => { providerCalls.push(i); if (providerResponse instanceof Error) throw providerResponse; return providerResponse as { people: never[]; cost_usd: number }; },
    now: () => new Date("2026-12-19T12:00:00Z"),
  });
  return { deps, ledger, providerCalls, setResponse: (r: typeof providerResponse) => { providerResponse = r; } };
}

async function approve(d: DmRunDeps, planHash: string, role = "owner", ws = WS, account = ACC) {
  return await d.signer.sign({ workspaceId: ws, accountId: account, planHash, approvedBy: "user-1", role }, new Date("2026-12-19T11:00:00Z"));
}

Deno.test("decision-makers: plan → approval → one provider call; same-domain personas only; no contact fields; replay buys nothing", async () => {
  const w = dmWorld();
  const d = await w.deps();
  const p = await planDecisionMakers(d, { workspaceId: WS, role: "owner", accountId: ACC });
  assert(p.ok);
  assertEquals([p.plan.domain, p.plan.max_people, p.plan.max_usd, p.plan.contact_enrichment, p.plan.outreach], ["brightlinemachining.com", 5, 0.05, false, false]);
  assertEquals(p.plan.evidence_ids, ["ev:rec", "ev:sig", "ev:web"]);
  const token = await approve(d, p.plan.plan_hash);
  const r = await runDecisionMakers(d, { workspaceId: WS, role: "owner", accountId: ACC, planHash: p.plan.plan_hash, approval: token });
  assert(r.ok);
  assertEquals(r.result.people.map((x) => [x.name, x.persona]), [["Dana Ruiz", "CEO"], ["Pat Kim", "Head of Operations"]]);
  assertEquals(r.result.dropped, { other_company: 1, no_persona: 1, over_limit: 0 });
  assertNotMatch(JSON.stringify(r.result), /email|phone|555/);
  assert(r.result.people.every((x) => x.verified === false && x.label.includes("not verified")));
  assertEquals(w.providerCalls.length, 1);
  assertEquals(w.providerCalls[0].idempotencyKey, dmIdempotencyKey(WS, ACC, p.plan.plan_hash));
  const again = await runDecisionMakers(d, { workspaceId: WS, role: "owner", accountId: ACC, planHash: p.plan.plan_hash, approval: token });
  assert(again.ok && again.replayed);
  assertEquals(w.providerCalls.length, 1);
});

Deno.test("decision-makers negatives: role, workspace, identity, evidence, actionability, capability and hard caps refused before any spend", async () => {
  const cases: [string, ReturnType<typeof dmWorld>, Record<string, unknown>, string][] = [
    ["viewer", dmWorld(), { role: "viewer" }, "role_not_allowed"],
    ["editor", dmWorld(), { role: "editor" }, "role_not_allowed"],
    ["foreign account", dmWorld({ accWs: OTHER_WS }), {}, "wrong_workspace"],
    ["no domain", dmWorld({ domain: null }), {}, "no_canonical_identity"],
    ["free mail", dmWorld({ domain: "gmail.com" }), {}, "no_canonical_identity"],
    ["placeholder", dmWorld({ domain: "brightline.example.com" }), {}, "no_canonical_identity"],
    ["no assessment", dmWorld({ assessment: null }), {}, "not_assessed"],
    ["identity mismatch", dmWorld({ assessment: assessCompany(input({ company: { name: "Brightline", domain: "brightline-holdings.com" } })) }), {}, "identity_mismatch"],
    ["excluded", dmWorld({ assessment: assessCompany(input({ checks: input().checks.map((c) => c.criterion_id === "x" ? { ...c, result: "fail" } : c) })) }), {}, "not_actionable"],
    ["rejected", dmWorld({ assessment: assessCompany(input({ user_decision: { state: "rejected" } })) }), {}, "not_actionable"],
    ["no https evidence", dmWorld({ assessment: assessCompany(input({ evidence: [{ id: "ev:lo", kind: "provider_record", url: null, observed_at: null }], checks: [], signals: [], people: [] })) }), {}, "no_linked_evidence"],
    ["no personas", dmWorld({ personas: [] }), {}, "no_buyer_personas"],
    ["not connected", dmWorld({ unit: null }), {}, "capability_unavailable"],
    ["too many people", dmWorld(), { maxPeople: DM_HARD_CAPS.maxPeople + 1 }, "over_hard_cap"],
    ["cap above hard cap", dmWorld(), { maxUsd: 0.5 }, "over_hard_cap"],
    ["estimate over cap", dmWorld({ unit: 0.05 }), { maxUsd: 0.1 }, "cost_cap"],
  ];
  for (const [name, w, extra, code] of cases) {
    const d = await w.deps();
    const p = await planDecisionMakers(d, { workspaceId: WS, role: "owner", accountId: ACC, ...extra } as never);
    assert(!p.ok, name);
    assertEquals(p.code, code, name);
    assertEquals(w.providerCalls.length, 0, name);
  }
  assertEquals(canonicalDomain("HTTPS://WWW.Acme.co.uk/about"), "acme.co.uk");
  assertEquals(canonicalDomain("10.0.0.1"), null);
});

Deno.test("decision-makers negatives at run: forged, foreign, other-kind, stale-plan and non-owner approvals; unexpected charge and provider error stop", async () => {
  const w = dmWorld();
  const d = await w.deps();
  const p = await planDecisionMakers(d, { workspaceId: WS, role: "owner", accountId: ACC });
  assert(p.ok);
  const h = p.plan.plan_hash;
  const run = (approval: string, extra: Record<string, unknown> = {}) => runDecisionMakers(d, { workspaceId: WS, role: "owner", accountId: ACC, planHash: h, approval, ...extra } as never);
  const good = await approve(d, h);
  const [body, sig] = good.split(".");
  const forged = `${body.slice(0, -2)}AA.${sig}`;
  const discoveryToken = await (await planSigner(SECRET)).sign({ workspaceId: WS, walkId: "w", plannedBy: "u", planHash: h, query: "q", requestedCount: 1, replay: { proposal: null, brain: { status: "x", fields: [], context: null }, advice: null } });
  for (const [name, tok, code] of [
    ["forged", forged, "approval_invalid"],
    ["discovery token reused", discoveryToken, "approval_invalid"],
    ["other workspace", await approve(d, h, "owner", OTHER_WS), "approval_invalid"],
    ["other account", await approve(d, h, "owner", WS, "22222222-2222-4222-8222-222222222222"), "approval_invalid"],
    ["other plan", await approve(d, "f".repeat(64)), "approval_invalid"],
  ] as const) {
    const r = await run(tok);
    assert(!r.ok, name); assertEquals((r as { code: string }).code, code, name);
  }
  let threw = false;
  try { await approve(d, h, "editor"); } catch { threw = true; }
  assert(threw, "an editor cannot sign an approval");
  const caller = await run(good, { role: "viewer" });
  assert(!caller.ok && caller.code === "role_not_allowed");
  const changed = await run(good, { maxPeople: 3 });                               // caps changed → different plan
  assert(!changed.ok && changed.code === "plan_changed");
  assertEquals(w.providerCalls.length, 0);

  w.setResponse({ people: [], cost_usd: 0.09 });                                  // above the approved $0.05
  const over = await run(good);
  assert(!over.ok && over.code === "unexpected_charge");
  assertEquals(w.ledger.get(dmIdempotencyKey(WS, ACC, h))?.cost, 0.09);           // recorded at its real value
  const after = await run(good);
  assert(!after.ok && after.code === "attempt_failed");                            // never retried automatically
  assertEquals(w.providerCalls.length, 1);

  const w2 = dmWorld(); const d2 = await w2.deps();
  const p2 = await planDecisionMakers(d2, { workspaceId: WS, role: "admin", accountId: ACC }); assert(p2.ok);
  w2.setResponse(new Error("503 upstream"));
  const err = await runDecisionMakers(d2, { workspaceId: WS, role: "admin", accountId: ACC, planHash: p2.plan.plan_hash, approval: await approve(d2, p2.plan.plan_hash, "admin") });
  assert(!err.ok && err.code === "provider_error");
});

// ── end to end: LISA signal + verification → assessment → decision-makers → ORION ──

Deno.test("end to end (mocked): ORION receives four separate answers with resolvable [E#] references and explicit uncertainty", async () => {
  const w = dmWorld(); const d = await w.deps();
  const p = await planDecisionMakers(d, { workspaceId: WS, role: "owner", accountId: ACC }); assert(p.ok);
  const dm = await runDecisionMakers(d, { workspaceId: WS, role: "owner", accountId: ACC, planHash: p.plan.plan_hash, approval: await approve(d, p.plan.plan_hash) });
  assert(dm.ok);
  const dmEvidence = dm.result.people.map((x) => ({ id: x.evidence_id, kind: "provider_record" as const, url: x.profile_url, observed_at: x.observed_at }));
  const a = assessCompany(input({
    evidence: [...EVIDENCE, ...dmEvidence],
    people: dm.result.people.map((x) => ({ name: x.name, title: x.title, source: x.source, company_domain: "brightlinemachining.com", evidence_ids: [x.evidence_id] })),
  }));
  const brief = orionCompanyBrief(a);
  assert(brief.recommendable);
  assertMatch(brief.text, /^Company eligibility: meets every mandatory rule/m);
  assertMatch(brief.text, /^Preferred profile: 0 aligned, 1 outside, 1 unknown/m);
  assertMatch(brief.text, /^Buying trigger: expansion on 2026-12-17 \(date published\), corroborated \[E\d\]/m);
  assertMatch(brief.text, /^Buyer: Dana Ruiz, Co-Founder & CEO — role reported by leadocean, not verified/m);
  assertMatch(brief.text, /^Product fit: not assessed \(no commercial assessment has been made\)\.$/m);
  assertNotMatch(brief.text, /\bqualified\b/i);
  for (const m of brief.text.matchAll(/\[(E\d+)\]/g)) assert(brief.references.some((r) => r.ref === m[1]), `${m[1]} resolves`);
  const excluded = orionCompanyBrief(assessCompany(input({ checks: input().checks.map((c) => c.criterion_id === "x" ? { ...c, result: "fail" } : c) })));
  assert(!excluded.recommendable);
  assertMatch(excluded.text, /Not offered as a recommendation/);
});

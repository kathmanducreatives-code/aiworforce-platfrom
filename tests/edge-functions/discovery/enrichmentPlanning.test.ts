// ATLAS ENRICHMENT & DECISION-MAKER PLANNING · OFFLINE (2026-12-23). No real people search and no
// contact enrichment runs: the provider is a stub that records each call. Persons are SYNTHETIC.
// Path under test: D2 account-based decision-makers (commercial/accountDecisionMakers.ts) — the only
// path that buys people for a company ATLAS has already resolved; it never requests email or phone.
import { assert, assertEquals, assertFalse, assertNotMatch } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { assessCompany, personaFor, type CompanyAssessmentD2, type CompanyAssessmentInput } from "../../../supabase/functions/_shared/commercial/companyAssessment.ts";
import { dmIdempotencyKey, dmSigner, DM_HARD_CAPS, planDecisionMakers, runDecisionMakers, type DmLedger, type DmResult, type DmRunDeps } from "../../../supabase/functions/_shared/commercial/accountDecisionMakers.ts";

const WS = "22222222-2222-4222-8222-222222222222", ACC = "acct-syn-0001", DOMAIN = "syn-co-0001.example";
const PERSONAS = ["Operations Manager", "Head of Operations", "COO", "Plant Manager"];
const EV = [{ id: "ev:rec", kind: "verification_record" as const, url: "https://www.linkedin.com/company/syn-co-0001", observed_at: "2026-12-23T12:00:00Z" }];
function assessment(over: Partial<CompanyAssessmentInput> = {}): CompanyAssessmentD2 {
  return assessCompany({ workspace_id: WS, account_id: ACC, company: { name: "Synthetic Valve Works 0001", domain: DOMAIN },
    criteria: [{ id: "size", dimension: "company_size", label: "10–200", strength: "mandatory", basis: "request_stated", restriction_basis: null, warnings: [] }],
    checks: [{ criterion_id: "size", result: "pass", basis: "proven", reason: "51-200", evidence_ids: ["ev:rec"] }],
    evidence: EV, signals: [], people: [], buyer_personas: PERSONAS, commercial: { state: "none" }, user_decision: { state: "none" }, ...over });
}
const P = (name: string | null, title: string, domain = DOMAIN, extra: Record<string, unknown> = {}) => ({ name, title, company_domain: domain, ...extra });
function world(o: { a?: CompanyAssessmentD2 | null; unit?: number | null; people?: Record<string, unknown>[]; cost?: number; fail?: boolean } = {}) {
  const ledger = new Map<string, { state: "in_progress" | "settled" | "failed"; result?: DmResult }>();
  const calls: { domain: string; titles: string[]; limit: number; idempotencyKey: string }[] = [];
  const dmLedger: DmLedger = {
    async claim({ key }) { const r = ledger.get(key); if (r?.state === "settled") return { state: "settled", result: r.result! }; if (r?.state === "failed") return { state: "failed", code: "provider_error" }; if (r) return { state: "in_progress" }; ledger.set(key, { state: "in_progress" }); return { state: "new" }; },
    async settle({ key, result }) { ledger.set(key, { state: "settled", result }); },
    async fail({ key }) { ledger.set(key, { state: "failed" }); },
  };
  const deps = async (): Promise<DmRunDeps> => ({
    loadAccount: async (_ws, id) => id === ACC ? { id: ACC, workspace_id: WS, name: "Synthetic Valve Works 0001", domain: DOMAIN } : null,
    loadAssessment: async () => o.a === undefined ? assessment() : o.a,
    buyerPersonas: async () => PERSONAS,
    capability: async () => ({ provider: "leadocean", enabled: o.unit !== null, unit_usd: o.unit === undefined ? 0.01 : o.unit, reason: "people search price unknown / not connected" }),
    signer: await dmSigner("offline-test-secret-not-a-real-key-000000"), ledger: dmLedger, allowFixtureDomains: true,
    searchPeople: async (i) => { calls.push(i); if (o.fail) throw new Error("provider timeout"); return { people: (o.people ?? []) as never[], cost_usd: o.cost ?? 0.03 }; },
    now: () => new Date("2026-12-23T12:00:00Z"),
  });
  return { deps, calls, ledger };
}
const approve = (d: DmRunDeps, planHash: string) => d.signer.sign({ workspaceId: WS, accountId: ACC, planHash, approvedBy: "u-owner", role: "owner" }, new Date("2026-12-23T11:00:00Z"));
async function planAndRun(w: ReturnType<typeof world>, caps: { maxPeople?: number; maxUsd?: number } = {}) {
  const d = await w.deps();
  const p = await planDecisionMakers(d, { workspaceId: WS, role: "owner", accountId: ACC, ...caps });
  if (!p.ok) return { d, p, r: null };
  const token = await approve(d, p.plan.plan_hash);
  return { d, p, token, r: await runDecisionMakers(d, { workspaceId: WS, role: "owner", accountId: ACC, planHash: p.plan.plan_hash, approval: token, ...caps }) };
}

Deno.test("EN1 · buyer-persona criteria: every word of the persona must appear; 'Head of Operations' never matches 'Head of Sales'; abbreviations resolve", () => {
  assertEquals(personaFor("VP Operations & COO", PERSONAS), "COO");
  assertEquals(personaFor("Chief Operating Officer", PERSONAS), "COO");
  assertEquals(personaFor("Head of Sales", PERSONAS), null);
  assertEquals(personaFor("Plant Manager — Tulsa", PERSONAS), "Plant Manager");
  assertEquals(personaFor(null, PERSONAS), null);
});

Deno.test("EN2 · stale employment never matches: Former / Ex- / Retired / a closed year range", () => {
  for (const t of ["Former COO", "Ex-Head of Operations", "ex COO", "Retired Plant Manager", "COO (2015–2019)", "Previously Operations Manager"]) assertEquals(personaFor(t, PERSONAS), null, t);
  assertEquals(personaFor("COO (2019–present)", PERSONAS), "COO");
});

Deno.test("EN3 · multiple candidates: same-domain persona matches only, capped at the approved number; the rest are counted, not kept", async () => {
  const w = world({ people: [P("A One", "COO"), P("B Two", "Head of Operations"), P("C Three", "Plant Manager"), P("D Four", "Operations Manager"), P("E Five", "Head of Sales")], cost: 0.02 });
  const { r, p } = await planAndRun(w, { maxPeople: 2 });
  assert(r?.ok, JSON.stringify(r ?? p));
  assertEquals(r.result.people.map((x) => x.persona), ["COO", "Head of Operations"]);
  assertEquals(r.result.dropped, { other_company: 0, no_persona: 1, over_limit: 2 });
});

Deno.test("EN4 · no matching decision-maker: an empty result is reported as such (with its real cost); nothing is invented", async () => {
  const w = world({ people: [P("X", "Head of Sales"), P("Y", "Former COO")], cost: 0.02 });
  const { r } = await planAndRun(w);
  assert(r?.ok);
  assertEquals([r.result.people.length, r.result.dropped.no_persona, r.result.cost_usd], [0, 2, 0.02]);
});

Deno.test("EN5 · conflicting affiliation: a person whose employer domain differs is dropped as another company", async () => {
  const w = world({ people: [P("Imposter", "COO", "syn-co-0001-holdings.example"), P("Real", "COO")] });
  const { r } = await planAndRun(w);
  assert(r?.ok);
  assertEquals([r.result.people.map((x) => x.name), r.result.dropped.other_company], [["Real"], 1]);
});

Deno.test("EN6 · missing contact details stay missing; supplied ones are never kept; every role is 'reported, not verified'", async () => {
  const w = world({ people: [P(null, "COO", DOMAIN, { email: "coo@syn-co-0001.example", phone: "+1 555 0199", mobile: "555" }), P("N", "Plant Manager")] });
  const { r } = await planAndRun(w);
  assert(r?.ok);
  assertNotMatch(JSON.stringify(r.result), /email|phone|mobile|555|@/);
  assertEquals(r.result.people[0].name, null);
  assert(r.result.people.every((x) => !x.verified && x.label.includes("not verified")));
});

Deno.test("EN7 · unknown enrichment cost: no price → refused before any call", async () => {
  const w = world({ unit: null });
  const { p } = await planAndRun(w);
  assertFalse(p.ok); assertEquals(p.code, "capability_unavailable");
  assertEquals(w.calls.length, 0);
});

Deno.test("EN8 · insufficient budget: estimate above the cap, a cap above the hard cap, too many people — all refused before any call", async () => {
  for (const [caps, unit, code] of [[{ maxUsd: 0.02 }, 0.01, "cost_cap"], [{ maxUsd: DM_HARD_CAPS.maxUsd * 2 }, 0.01, "over_hard_cap"], [{ maxPeople: DM_HARD_CAPS.maxPeople + 1 }, 0.01, "over_hard_cap"]] as const) {
    const w = world({ unit });
    const { p } = await planAndRun(w, caps);
    assertFalse(p.ok, code); assertEquals(p.code, code);
    assertEquals(w.calls.length, 0);
  }
});

Deno.test("EN8b · a provider charge above the approved cap is recorded at its real value and stops the run", async () => {
  const w = world({ people: [P("A", "COO")], cost: 0.09 });
  const { r } = await planAndRun(w, { maxPeople: 2 });
  assertFalse(r!.ok); assertEquals([(r as { code: string }).code, (r as { cost_usd: number }).cost_usd], ["unexpected_charge", 0.09]);
});

Deno.test("EN9 · duplicate requests: a replay returns the settled result and buys nothing; a failed attempt is never retried automatically", async () => {
  const w = world({ people: [P("A", "COO")] });
  const { d, p, token } = await planAndRun(w);
  assert(p.ok);
  const again = await runDecisionMakers(d, { workspaceId: WS, role: "owner", accountId: ACC, planHash: p.plan.plan_hash, approval: token! });
  assert(again.ok && again.replayed);
  assertEquals(w.calls.length, 1);
  assertEquals(w.calls[0].idempotencyKey, dmIdempotencyKey(WS, ACC, p.plan.plan_hash));
  const f = world({ fail: true });
  const one = await planAndRun(f);
  assertFalse(one.r!.ok);
  const retry = await runDecisionMakers(one.d, { workspaceId: WS, role: "owner", accountId: ACC, planHash: (one.p as { plan: { plan_hash: string } }).plan.plan_hash, approval: one.token! });
  assertFalse(retry.ok); assertEquals((retry as { code: string }).code, "attempt_failed");
  assertEquals(f.calls.length, 1);
});

Deno.test("EN10 · explicit approval: no token, a forged token or a changed plan is refused before any call", async () => {
  const w = world({ people: [P("A", "COO")] });
  const d = await w.deps();
  const p = await planDecisionMakers(d, { workspaceId: WS, role: "owner", accountId: ACC });
  assert(p.ok);
  const forged = await runDecisionMakers(d, { workspaceId: WS, role: "owner", accountId: ACC, planHash: p.plan.plan_hash, approval: "forged.token" });
  assertFalse(forged.ok);
  const other = await approve(d, "0".repeat(64));
  const wrong = await runDecisionMakers(d, { workspaceId: WS, role: "owner", accountId: ACC, planHash: "0".repeat(64), approval: other });
  assertFalse(wrong.ok); assertEquals((wrong as { code: string }).code, "plan_changed");
  assertEquals(w.calls.length, 0);
});

Deno.test("EN11 · GAP (pinned): a company whose eligibility is only PENDING is 'actionable', so people search can be planned for it", async () => {
  const pending = assessment({ checks: [{ criterion_id: "size", result: "unknown", basis: "proven", reason: "no band", evidence_ids: ["ev:rec"] }] });
  assertEquals([pending.eligibility.status, pending.actionable], ["pending", true]);
  const { p } = await planAndRun(world({ a: pending }));
  assert(p.ok, "today: allowed — recommendation: require eligibility 'eligible' before paying for people");
});

Deno.test("EN12 · a proven-ineligible or excluded company can never be enriched", async () => {
  const inel = assessment({ checks: [{ criterion_id: "size", result: "fail", basis: "proven", reason: "1001-5000", evidence_ids: ["ev:rec"] }] });
  const { p } = await planAndRun(world({ a: inel }));
  assertFalse(p.ok); assertEquals(p.code, "not_actionable");
});

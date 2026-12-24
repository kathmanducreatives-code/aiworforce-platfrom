// Priority 2 acceptance — BROAD DISCOVERY → VERIFY → QUALIFY → ASSESS (offline, $0, synthetic).
// Real handler, real verification service, real shared engine, real persistence, real D2; fake
// Apify, synthetic websites and a synthetic grounder at the boundary (broadQualificationWorld.ts).
//
// What is proven here is BEHAVIOUR on synthetic data: that industry, exclusions and business model
// are decided by the company's own record and website, never by a provider label; that a large
// discovery is verified in bounded, advancing batches; that nothing is bought twice, nothing outside
// the approved caps is spent, and no decision-maker research runs. It is NOT evidence that any live
// provider or grounder classifies real companies correctly.
import { assert, assertEquals, assertFalse, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { universe, type SyntheticCompany } from "../../fixtures/discovery-synthetic/broadDiscovery.ts";
import { assess, discoverAndStore, DISCOVERY_PLAN_ID, handleVerifyRequest, planReq, runReq, verifyDeps, type ChainOptions } from "./broadQualificationWorld.ts";
import { parseVerifyRequest, pickVerificationBatch } from "../../../supabase/functions/_shared/leadPipeline/verifyService.ts";
import { industryStatus, VERIFY_VERSION, type VerifyLead } from "../../../supabase/functions/_shared/leadPipeline/verifyExisting.ts";
import { VERIFIED_BY } from "../../../supabase/functions/_shared/commercial/discoveryBridge.ts";
import { quoteMentions } from "../../../supabase/functions/_shared/candidateEligibility.ts";
import { WS } from "./broadWorld.ts";

// Response bodies are read deep and loosely here; their shapes are asserted field by field.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Body = Record<string, any>;
const U40 = universe(40);
const cv = (r: VerifyLead) => (r.leadRaw as Body).agentory_pipeline.company_verification as Body | undefined;

/** Discover, then verify the whole discovery batch by batch until nothing is left. */
async function chain(o: ChainOptions, batch = 10) {
  const s = await discoverAndStore(o);
  const v = verifyDeps(o, s.w, s.rows);
  const batches: { size: number; remaining: number; counts: Body }[] = [];
  for (let i = 0; i < 20; i++) {
    const p = await handleVerifyRequest(planReq({ plan_id: DISCOVERY_PLAN_ID, batch }), v.d) as { status: number; body: Body };
    if (p.body.status === "complete") break;
    assertEquals(p.status, 200, JSON.stringify(p.body).slice(0, 400));
    assertEquals(p.body.status, "ready", p.body.blocked_reason);
    const r = await handleVerifyRequest(runReq(p), v.d) as { status: number; body: Body };
    assertEquals(r.status, 200, JSON.stringify(r.body).slice(0, 400));
    batches.push({ ...p.body.verification.batch, counts: r.body.counts, spend: r.body.spend } as never);
  }
  const byName = (n: string) => s.rows.filter((r) => r.name === n);
  return { ...s, v, batches, byName };
}
const named = (c: SyntheticCompany) => c.name;

Deno.test("P2 · discover → verify: one Workbench plan links the discovery to its verification; batches advance to the end and never repeat a company", async () => {
  const c = await chain({ universe: U40 });
  assertEquals(c.recorded.length, 1, "the run is recorded as ONE Workbench plan");
  assert(c.rows.length > 25, `a discovery larger than one verification (${c.rows.length})`);
  assert(c.rows.every((r) => r.planId === DISCOVERY_PLAN_ID), "every saved lead carries the plan id");
  // As DISCOVERY saved them (before verification): review-only qualifies nobody.
  assert(c.written.every((r) => ((r.lead_candidate as Body).raw.agentory_pipeline.statuses.qualification) === "pending"), "review-only discovery qualifies nobody");
  // Batches: bounded, strictly shrinking, covering every lead exactly once.
  assert(c.batches.every((b) => b.size <= 10));
  for (let i = 1; i < c.batches.length; i++) assertEquals(c.batches[i].remaining, c.batches[i - 1].remaining - c.batches[i - 1].size);
  assertEquals(c.batches.reduce((n, b) => n + b.size, 0), c.rows.length);
  assert(c.rows.every((r) => cv(r)?.version === VERIFY_VERSION), "every company was verified once");
  // A record is bought once per company; a page read once per company with a website.
  const recordUrls = c.v.calls.filter((x) => x.actor === "apify_linkedin_company_details").flatMap((x) => x.urls);
  assertEquals(recordUrls.length, new Set(recordUrls).size, "no company record bought twice");
  // Then: nothing left to plan.
  const done = await handleVerifyRequest(planReq({ plan_id: DISCOVERY_PLAN_ID, batch: 10 }), c.v.d) as { status: number; body: Body };
  assertEquals(done.body.status, "complete");
  assertEquals(done.body.code, "nothing_left");
});

Deno.test("P2 · qualify: industry, exclusions and business model come from the company's own record and website — the outcome follows the ground truth", async () => {
  const c = await chain({ universe: U40 });
  const verdicts = new Map(U40.map((u) => [u.slug, c.rows.filter((r) => r.linkedinUrl?.endsWith(`/${u.slug}`)).map((r) => cv(r)!.verdict)]));
  const qualified = c.rows.filter((r) => cv(r)!.verdict === "qualified");
  assert(qualified.length >= 6, `valid manufacturers qualify on evidence (${qualified.length})`);
  // PRECISION: every qualified company is truly valid (ground truth), and each rests on proven checks.
  for (const r of qualified) {
    const truth = U40.find((u) => r.linkedinUrl?.endsWith(`/${u.slug}`))!;
    assertEquals(truth.kind, "valid", `${r.name} qualified but is ${truth.kind}`);
    const v = cv(r)!;
    assertEquals(v.facts.headquarters.status, "verified");
    assert(["source_backed", "corroborated"].includes(v.facts.industry.status), v.facts.industry.status);
    const consumer = v.checks.find((x: Body) => x.criterion_id === "exclusion:industry:consumer_retail");
    assertEquals(consumer.result, "pass");
    assertStringIncludes(consumer.reason, "business customers", "the consumer exclusion is passed by the company's own words");
  }
  // Every off-ICP kind ends rejected or pending — never qualified.
  for (const u of U40.filter((x) => x.kind !== "valid" && x.kind !== "legal_variant")) {
    for (const v of verdicts.get(u.slug) ?? []) assert(v !== "qualified", `${u.name} (${u.kind}) must not qualify`);
  }
  // The consumer retailers are rejected on their OWN website (who they sell to), not the label.
  for (const r of c.rows.filter((x) => /Home Goods Store/.test(x.name ?? ""))) {
    assertEquals(cv(r)!.verdict, "rejected");
    assertStringIncludes(JSON.stringify(cv(r)!.checks), "the company's own pages describe a consumer business");
  }
});

Deno.test("P2 · evidence, not labels: four companies whose label and website disagree are decided by the website (or held for review)", async () => {
  const U = universe(20);
  const n = (i: number) => U[i].name;
  const c = await chain({ universe: U, sites: {
    // 1 · labelled "Industrial Machinery Manufacturing", sells to homeowners → rejected by its own pages.
    [U[1].slug]: { text: `${n(1)} sells valves direct to homeowners in our online store. Free shipping for families.`, value: "consumer" },
    // 3 · labelled a manufacturer, describes itself as a staffing agency → review, never qualified.
    [U[3].slug]: { text: `${n(3)} is a staffing agency placing temporary workers with factories.`, value: "b2b_service" },
    // 11 · labelled a manufacturer, its own page says cryptocurrency mining → review, never qualified.
    [U[11].slug]: { text: `${n(11)} is a cryptocurrency mining company serving institutional investors.`, value: "b2b_service" },
    // 9 · labelled "Retail", supplies businesses → NOT rejected by the label (review: industry unproven).
    [U[9].slug]: { text: `${n(9)} supplies store fixtures and shelving to retail chains and contractors.`, value: "b2b_service" },
  } }, 25);
  const one = (i: number) => cv(c.byName(n(i))[0])!;
  assertEquals(one(1).verdict, "rejected");
  assertStringIncludes(JSON.stringify(one(1).checks), "consumer business");
  assertEquals(one(3).verdict, "pending");
  assertStringIncludes(JSON.stringify(one(3).checks), "the company's own website mentions staffing");
  assertEquals(one(11).verdict, "pending");
  assertStringIncludes(JSON.stringify(one(11).checks), "the company's own website mentions cryptocurrency");
  assertEquals(one(9).verdict, "pending", "a Retail label alone never rejects a company that sells to businesses");
  assertFalse(JSON.stringify(one(9).checks).includes("names consumer retail"));
});

Deno.test("P2 · assess: the D2 assessment reads verified evidence as proven (website and record), so verification reaches ORION", async () => {
  const U = universe(20);
  const c = await chain({ universe: U, sites: { [U[1].slug]: { text: `${U[1].name} sells valves direct to homeowners in our online store.`, value: "consumer" } } }, 25);
  const qualified = c.rows.filter((r) => cv(r)!.verdict === "qualified");
  assert(qualified.length >= 1);
  for (const r of qualified) {
    const { a, b, score } = assess(r, c.requirements);
    assertEquals(a.eligibility.status, "eligible", `${r.name}: ${JSON.stringify(a.eligibility.pending_on)}`);
    assertEquals(a.eligibility.basis, "proven");
    assert(b.input.evidence.some((e) => e.kind === "website" && !!e.excerpt), "the website quote travels with the assessment");
    assert(b.input.evidence.some((e) => e.kind === "verification_record"));
    assert(b.notes.some((x) => x.includes("rest on ATLAS verification")));
    assert(b.synthetic, "synthetic data stays flagged");
    assertEquals(score.synthetic, true);
  }
  // The disguised consumer: verification rejected it on its own pages → D2 excludes it on PROVEN evidence.
  const consumer = c.byName(U[1].name)[0];
  const { a } = assess(consumer, c.requirements);
  assertEquals(a.eligibility.status, "ineligible");
  assertEquals(a.eligibility.excluded_by?.criterion_id, "exclusion:industry:consumer_retail");
  // A pending company stays pending in D2 (never upgraded by the bridge).
  const pending = c.rows.find((r) => cv(r)!.verdict === "pending")!;
  assert(assess(pending, c.requirements).a.eligibility.status !== "eligible");
});

Deno.test("P2 · safeguards: within the approved caps, never LeadOcean, Firecrawl or people research; another workspace cannot verify this discovery", async () => {
  const c = await chain({ universe: U40 });
  const actors = new Set(c.v.calls.map((x) => x.actor));
  assertEquals([...actors].sort(), ["apify_linkedin_company_details", "apify_website_content"], "only the company record and its website — no decision-maker research");
  for (const b of c.batches as unknown as { spend: Body }[]) {
    assertEquals(b.spend.leadoceanRecords, 0);
    assertEquals(b.spend.firecrawlCalls, 0);
    assert(b.spend.estimated.apifyUsd <= b.spend.approved_caps.apifyUsd + 1e-9);
    assert(b.spend.estimated.modelUsd <= b.spend.approved_caps.modelUsd + 1e-9);
  }
  // Another workspace naming the plan id: refused as not a member, nothing loaded.
  const other = parseVerifyRequest({ action: "verify_plan", workspace_id: "88def1a7-a9b8-4445-9ea1-f42aece359bb", selection: { plan_id: DISCOVERY_PLAN_ID, batch: 5 } })!;
  const r = await handleVerifyRequest(other, c.v.d) as { status: number };
  assert(r.status === 403 || r.status === 404, String(r.status));
});

Deno.test("P2 · batch selection: bounded size, validated input, fresh verifications skipped, stale ones re-planned", () => {
  assertEquals(parseVerifyRequest({ action: "verify_plan", workspace_id: WS, selection: { plan_id: DISCOVERY_PLAN_ID, batch: 0 } }), null);
  assertEquals(parseVerifyRequest({ action: "verify_plan", workspace_id: WS, selection: { plan_id: DISCOVERY_PLAN_ID, batch: 26 } }), null);
  assertEquals(parseVerifyRequest({ action: "verify_plan", workspace_id: WS, selection: { plan_id: DISCOVERY_PLAN_ID, batch: 2.5 } }), null);
  const ok = parseVerifyRequest({ action: "verify_plan", workspace_id: WS, selection: { plan_id: DISCOVERY_PLAN_ID, batch: 25 } })!;
  assertEquals(ok.selection, { kind: "plan", planId: DISCOVERY_PLAN_ID, batch: 25 });
  const now = new Date("2026-12-24T12:00:00Z");
  const lead = (id: string, at: string, extra: Body = {}): VerifyLead => ({ leadId: id, accountId: `a-${id}`, contactId: null, status: "new", planId: DISCOVERY_PLAN_ID,
    leadType: "lead_pipeline", name: id, domain: null, linkedinUrl: null, providerIndustry: null, providerEmployees: null, providerLocation: null,
    leadRaw: { agentory_pipeline: { statuses: { qualification: "pending" }, ...extra } }, accountRaw: {}, createdAt: at });
  const fresh = { company_verification: { version: VERIFY_VERSION, verified_at: "2026-12-20T00:00:00Z", record: { observed_at: "2026-12-20T00:00:00Z" } } };
  const stale = { company_verification: { version: VERIFY_VERSION, verified_at: "2025-01-01T00:00:00Z", record: { observed_at: "2025-01-01T00:00:00Z" } } };
  const leads = [lead("c", "2026-12-23T10:00:02Z"), lead("a", "2026-12-23T10:00:00Z"), lead("b", "2026-12-23T10:00:01Z", fresh), lead("d", "2026-12-23T10:00:03Z", stale),
    { ...lead("e", "2026-12-23T10:00:04Z"), leadRaw: { agentory_pipeline: { statuses: { qualification: "eligible" } } } }];
  const p = pickVerificationBatch(leads, 2, now);
  assertEquals(p.picked.map((l) => l.leadId), ["a", "c"], "oldest first; the fresh verification and the decided lead are skipped");
  assertEquals(p.remaining, 3, "a, c and the stale d");
});

Deno.test("P2 · corroboration is of the record's own value: a 'Retail' label is not corroborated by a page that describes manufacturing", () => {
  const record = { identity: "match", observed_at: "2026-12-23T12:00:00Z", facts: null, evidence: [{ evidence_id: "r1", company_key: "k", dimension: "industry", value: "Retail", status: "proven",
    source: { provider: "apify", actor: "apify_linkedin_company_details", provider_call_id: null, url: null, excerpt: null }, method: "provider_field", observed_at: "2026-12-23T12:00:00Z", valid_until: null }] };
  const website = { item: { evidence_id: "w1", company_key: "k", dimension: "business_model", value: "b2b service", status: "proven",
    source: { provider: "engine", actor: "grounded_evidence_evaluation", provider_call_id: null, url: "https://x.example/", excerpt: "X manufactures industrial valves for OEM customers." }, method: "model_extraction", observed_at: "2026-12-23T12:00:00Z", valid_until: null },
    status: "verified_b2b", quote: "X manufactures industrial valves for OEM customers.", url: "https://x.example/", observed_at: "2026-12-23T12:00:00Z", reason: "" };
  const crit = [{ id: "industry:manufacturing", kind: "hard", dimension: "industry", value: "manufacturing", label: "Industry: manufacturing" }];
  const lead = { providerIndustry: "Retail" } as VerifyLead;
  const f = industryStatus(lead, crit as never, record as never, website as never, new Date("2026-12-24T12:00:00Z"));
  assertEquals(f.value, "Retail", `the record's industry is read (${f.status}: ${f.reason})`);
  assert(f.status !== "corroborated", f.reason);
  assertEquals(f.status, "contested", f.reason);
  assertStringIncludes(f.reason, "manufacturing");
});

Deno.test("P2 · quote mentions: key words by stem, review-only; the bridge's verification version tracks the verifier's", () => {
  assert(quoteMentions("Acme is a staffing agency placing temporary workers.", "staffing and recruiting"));
  assert(quoteMentions("A recruitment firm for engineers.", "staffing and recruiting"));
  assert(quoteMentions("We run a crypto exchange.", "cryptocurrency"));
  assertFalse(quoteMentions("We manufacture valves for OEM customers.", "staffing and recruiting"));
  assertFalse(quoteMentions("", "cryptocurrency"));
  assertEquals(VERIFIED_BY, VERIFY_VERSION);
});

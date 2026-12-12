// LISA → ATLAS OFFLINE ACCEPTANCE (docs/integration/ATLAS_LISA_INTEGRATION_PLAN_2026-12-12.md §5).
//
// Market relevance is not customer qualification. These scenarios drive the REAL handoff builder
// (signalHandoff.ts / collab/signalToAtlas.ts) and the REAL verification planner and engine
// (verify_plan / verify_run through verifyWorld.ts: only Apify and the model are fakes) with
// LISA V2.2 signals, and pin four outcomes before any LISA → ATLAS integration code is written:
//
//   S2  a large enterprise outside the employee range   → rejected on LISA's quoted fact, nothing bought
//   S4  a company with insufficient size evidence      → pending with an explicit size gap, never qualified
//   S5  an excluded industry                           → refused at the handoff (or rejected at qualification)
//   S8  strong market signal, poor ICP fit             → confidence, relevance and investment never qualify
//
// Plus the gate the live Brain TEST data hits today: an unverified event cannot start discovery.
import { assert, assertEquals, assertFalse, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { buildSignalAtlasHandoff, HELD_FACTS_VERSION, type CanonicalSignalRow, type HeldFact } from "../../../../supabase/functions/_shared/signalHandoff.ts";
import { signalToAtlasHandoff } from "../../../../supabase/functions/_shared/collab/signalToAtlas.ts";
import { handleVerifyRequest } from "../../../../supabase/functions/_shared/leadPipeline/verifyService.ts";
import { lisaEvidence, type LisaHeldForLead } from "../../../../supabase/functions/_shared/leadPipeline/lisaHeldEvidence.ts";
import { qualifyWith, verdictOf, type VerifyLead } from "../../../../supabase/functions/_shared/leadPipeline/verifyExisting.ts";
import { CRITERIA, PLAN, planReq, runReq, WS, world, type PlanCompany, type Res, type RunCompany } from "../../../fixtures/verifyWorld.ts";

// ── fixtures ────────────────────────────────────────────────────────────────────────────────────
const KETTLE = "Kettle Valve Works";
const SRC = "https://kettle.example/news/new-plant";
const NOW = new Date("2026-12-05T12:00:00Z");

const fact = (value: string | number, o: Partial<HeldFact> = {}): HeldFact => ({
  value, unit: null, scope: "company", qualifier: "exact", precision: null, excerpt: `Kettle Valve Works … ${value} …`, source_url: SRC, ...o,
});
function held(facts: Record<string, HeldFact>, o: { contradicted?: boolean } = {}): LisaHeldForLead {
  return { signal_id: "sig-kettle", contradicted: o.contradicted ?? false,
    held: { version: HELD_FACTS_VERSION, read_at: "2026-12-01T09:00:00Z", source_url: SRC, source_class: "company_own",
      facts: { company_name: fact(KETTLE), company_domain: fact("kettle.example"), ...facts }, assessment: null } };
}

type FactRow = { field: string; value: string | number; unit?: string | null; scope?: string | null; qualifier?: string | null };
/** A stored LISA V2.2 `signal_events` row (the shape lisa-monitor writes), Northwind workspace. */
function signal(o: {
  id?: string; workspace?: string; level?: string; verification_status?: string; industry?: string;
  facts?: FactRow[]; band?: string; score?: number; assessment?: Record<string, unknown> | null; source_url?: string;
}): CanonicalSignalRow {
  const url = o.source_url ?? SRC;
  return {
    id: o.id ?? "5e000000-0000-4000-8000-000000000001", workspace_id: o.workspace ?? WS,
    signal_type: "geographic_expansion", signal_category: "growth", origin: "manual_scan", subject_type: "company", subject_key: "kettle.example",
    account_id: null, occurred_at: "2026-11-28T00:00:00Z", occurred_at_basis: "announcement", observed_at: "2026-12-01T09:00:00Z",
    verification_status: o.verification_status ?? "self_reported", confidence: "high", provider: "firecrawl", source_url: url,
    lifecycle_status: "active", dedupe_key: "kettle:new-plant",
    normalized_value: {
      ...(o.industry ? { industry: o.industry } : {}),
      lisa: {
        schema: "lisa-v2.2", company: { name: KETTLE, domain: "kettle.example" },
        verification: { level: o.level ?? "self_reported" },
        relevance: { band: o.band ?? "high", score: o.score ?? 88, reasons: ["Matches your target industry: Manufacturing", "New US facility"] },
        event_date: "2026-11-28",
        evidence: [{ url, excerpt: "Kettle Valve Works announces a new plant", source_type: "press_release" }],
        facts: { read_at: "2026-12-01T09:00:00Z", source_url: url, source_class: "company_own",
          facts: (o.facts ?? []).map((f) => ({ unit: null, scope: "company", qualifier: "exact", excerpt: `Kettle Valve Works … ${f.value} …`, source_url: url, ...f })) },
        ...(o.assessment === null ? {} : { assessment: o.assessment ?? { prospect_status: "unqualified", icp_fit: { status: "pending", mismatches: [], gaps: ["company size"] },
          event_confidence: { level: "high" }, timing: { status: "current" } } }),
      },
    },
  };
}

function withLisa(lisa: LisaHeldForLead, opts: Parameters<typeof world>[0] = {}) {
  const w = world(opts);
  for (const r of w.rows) if (r.name === KETTLE) (r as { lisa?: LisaHeldForLead }).lisa = lisa;
  return w;
}
const plan = async (w: ReturnType<typeof world>) => {
  const p = await handleVerifyRequest(planReq({ plan_id: PLAN }), w.d) as Res;
  assertEquals(p.status, 200, JSON.stringify(p.body));
  const by = Object.fromEntries(p.body.verification.companies.map((c: PlanCompany) => [String(c.name), c])) as Record<string, PlanCompany>;
  return { p, by };
};
const run = async (w: ReturnType<typeof world>, p: Res) => {
  const r = await handleVerifyRequest(runReq(p), w.d) as Res;
  assertEquals(r.status, 200, JSON.stringify(r.body));
  const all = [...r.body.results.qualified, ...r.body.results.pending, ...r.body.results.rejected] as RunCompany[];
  return { r, of: (name: string) => all.find((x) => x.name === name)! };
};
const boughtRecordFor = (w: ReturnType<typeof world>, slug: string) =>
  w.ap.calls.some((c) => c.actor === "apify_linkedin_company_details" && c.urls.some((u) => u.endsWith(`/${slug}`)));
const boughtPagesFor = (w: ReturnType<typeof world>, host: string) =>
  w.ap.calls.some((c) => c.actor === "apify_website_content" && c.urls.some((u) => new URL(u).host === host));

// ── the gate the live data hits ─────────────────────────────────────────────────────────────────
Deno.test("gate · an UNVERIFIED event cannot start discovery (15 of 17 live Brain TEST signals today); a fixture is dry-run only", () => {
  const unverified = buildSignalAtlasHandoff(signal({ level: "single_source", verification_status: "unverified" }), WS, null);
  assertFalse(unverified.ok);
  if (!unverified.ok) assertEquals(unverified.reason, "not_verified");
  const other = buildSignalAtlasHandoff(signal({}), "88def1a7-a9b8-4445-9ea1-f42aece359bb", null);
  assertFalse(other.ok, "another workspace's signal never builds a handoff");
  const fixture = buildSignalAtlasHandoff(signal({ source_url: "https://kettle.example.test/news" }), WS, null);
  assert(fixture.ok);
  if (fixture.ok) {
    assertEquals(fixture.handoff.is_fixture, true);
    assertEquals(fixture.handoff.recommended_discovery_action.mode, "dry_run_only");
  }
});

// ── S2 · large enterprise outside the employee range ────────────────────────────────────────────
Deno.test("S2 · large enterprise: LISA's assessment of a confirmed mismatch refuses the handoff — no plan, nothing bought", () => {
  const r = buildSignalAtlasHandoff(signal({
    facts: [{ field: "employee_count", value: 40_000, scope: "global", qualifier: "approximate", unit: "employees" },
      { field: "investment", value: 500_000_000, unit: "USD" }],
    assessment: { prospect_status: "not_a_prospect", icp_fit: { status: "mismatch", mismatches: ["about 40,000 employees worldwide, outside 10–200"], gaps: [] },
      event_confidence: { level: "high" }, timing: { status: "current" } },
  }), WS, null);
  assertFalse(r.ok);
  if (!r.ok) {
    assertEquals(r.reason, "icp_mismatch");
    assertStringIncludes(r.detail, "40,000 employees");
  }
});

Deno.test("S2 · large enterprise: the global headcount LISA quoted rejects it in verification before any purchase; investment and planned jobs are never size", async (t) => {
  await t.step("≈40,000 worldwide (with a $500M investment and 300 planned site jobs alongside)", async () => {
    const w = withLisa(held({
      employee_count: fact(40_000, { scope: "global", qualifier: "approximate", unit: "employees" }),
      investment: fact(500_000_000, { unit: "USD" }),
      planned_jobs: fact(300, { scope: "site", qualifier: "planned", unit: "jobs" }),
    }));
    const { p, by } = await plan(w);
    assertEquals(by[KETTLE].record, "not_needed");
    assertEquals(by[KETTLE].website, "not_needed");
    assertStringIncludes(by[KETTLE].reused.join(" "), "hard mismatch");
    const { of } = await run(w, p);
    const k = of(KETTLE);
    assertEquals(k.verdict, "rejected");
    assertStringIncludes(JSON.stringify(k.checks.find((c) => c.dimension === "company_size")), "fail");
    assertFalse(boughtRecordFor(w, "kettle"), "no company record bought");
    assertFalse(boughtPagesFor(w, "kettle.example"), "no website read bought");
    assertFalse(w.modelCalls.includes("kettle.example"), "no model reading bought");
  });
  await t.step("'more than 1,000 employees' is already outside 10–200", async () => {
    const w = withLisa(held({ employee_count: fact(1_000, { qualifier: "at_least", unit: "employees" }) }));
    const { by } = await plan(w);
    assertEquals(by[KETTLE].record, "not_needed", JSON.stringify(by[KETTLE]));
    assertStringIncludes(by[KETTLE].reused.join(" "), "hard mismatch");
  });
  await t.step("the evidence ATLAS takes from LISA never includes investment or planned jobs", () => {
    const e = lisaEvidence({ leadId: "l", name: KETTLE, domain: "kettle.example" }, held({
      investment: fact(500_000_000, { unit: "USD" }), planned_jobs: fact(300, { scope: "site", qualifier: "planned", unit: "jobs" }),
    }), NOW);
    assertFalse(e.covers.includes("company_size"), "money and planned jobs never settle company size");
    assertFalse(e.items.some((i) => i.dimension === "company_size_band"));
  });
});

// ── S4 · insufficient size evidence ─────────────────────────────────────────────────────────────
Deno.test("S4 · insufficient size evidence: a site headcount and a record with no headcount leave the company PENDING with a size gap — never qualified", async () => {
  // Geography + size only, so the one undecided criterion is size.
  const criteria = CRITERIA.filter((c) => c.dimension === "geography" || c.dimension === "company_size");
  const lisa = held({
    employee_count: fact(300, { scope: "site", unit: "employees" }),
    planned_jobs: fact(300, { scope: "site", qualifier: "planned", unit: "jobs" }),
  });
  const w = withLisa(lisa, { criteria, recordOverrides: { kettle: { employeeCount: null, employeeCountRange: null } } });
  const { p, by } = await plan(w);
  assertEquals(by[KETTLE].record, "buy", "LISA cannot answer size → the record is researched");
  assertStringIncludes(JSON.stringify(by[KETTLE].gaps), "not the whole company");
  const { of } = await run(w, p);
  const k = of(KETTLE);
  assertEquals(k.verdict, "pending", JSON.stringify(k.checks));
  assertEquals(k.checks.find((c) => c.dimension === "company_size")?.result, "unknown");
  assert(k.facts.company_size.status !== "verified", "no size is claimed as verified");
  assert(JSON.stringify(k.remaining_gaps).includes("company_size"), JSON.stringify(k.remaining_gaps));
  assert(boughtRecordFor(w, "kettle"), "the gap was researched, within the approved caps");
});

// ── S5 · excluded industry ──────────────────────────────────────────────────────────────────────
Deno.test("S5 · excluded industry: a Company Brain exclusion refuses the handoff before anything is planned (aliases included)", async (t) => {
  const scope = { excluded_industries: ["Consumer Retail", "crypto"] };
  for (const [industry, expected] of [["Consumer Retail", "Consumer Retail"], ["Cryptocurrency", "crypto"]] as const) {
    await t.step(industry, () => {
      const r = buildSignalAtlasHandoff(signal({ industry }), WS, scope);
      assertFalse(r.ok);
      if (!r.ok) {
        assertEquals(r.reason, "excluded");
        assertStringIncludes(r.detail, expected);
      }
    });
  }
  await t.step("whole words only: an unrelated industry is not excluded", () => {
    const r = buildSignalAtlasHandoff(signal({ industry: "Industrial Machinery Manufacturing" }), WS, scope);
    assert(r.ok);
    if (r.ok) assertEquals(r.handoff.exclusion_check.checked, true);
  });
  await t.step("without the Brain scope the handoff says the exclusion was NOT checked (never claims it was)", () => {
    const r = buildSignalAtlasHandoff(signal({ industry: "Consumer Retail" }), WS, null);
    assert(r.ok, "today lead-pipeline builds handoffs without scope (plan gap 5); qualification still applies the exclusion");
    if (r.ok) assertEquals(r.handoff.exclusion_check, { checked: false, matched: null });
  });
});

Deno.test("S5 · excluded industry: a consumer business that reaches verification is rejected there, and never qualifies", async () => {
  const w = world();
  const { p } = await plan(w);
  const { of } = await run(w, p);
  const harbor = of("Harbor Kids");
  assertEquals(harbor.verdict, "rejected", JSON.stringify(harbor.checks));
  const ex = harbor.checks.find((c) => c.criterion_id === "brain:exclusion:industry:consumer_retail");
  assertEquals(ex?.result, "fail", JSON.stringify(harbor.checks));
  assertStringIncludes(ex!.reason, "Consumer Retail is excluded");
});

// ── S8 · strong market signal, poor ICP fit ─────────────────────────────────────────────────────
Deno.test("S8 · strong signal, poor fit: corroborated, high relevance and a $500M investment still never qualify a company", async (t) => {
  const strong = { level: "corroborated", verification_status: "provider_verified", band: "high", score: 96 };
  await t.step("LISA's confirmed mismatch refuses the handoff whatever the event's confidence", () => {
    const r = buildSignalAtlasHandoff(signal({ ...strong,
      facts: [{ field: "employee_count", value: 40_000, scope: "global", qualifier: "approximate" }, { field: "investment", value: 500_000_000, unit: "USD" }],
      assessment: { prospect_status: "not_a_prospect", icp_fit: { status: "mismatch", mismatches: ["consumer-only brand", "about 40,000 employees"], gaps: [] },
        event_confidence: { level: "high" }, timing: { status: "current" } } }), WS, null);
    assertFalse(r.ok);
    if (!r.ok) assertEquals(r.reason, "icp_mismatch");
  });
  await t.step("a handoff that does go ahead carries relevance as context and states fit is UNCHECKED", () => {
    const r = signalToAtlasHandoff(signal({ ...strong, facts: [{ field: "investment", value: 500_000_000, unit: "USD" }] }), WS, null, "fp-1");
    assert(r.ok);
    if (r.ok) {
      const h = r.handoff;
      assertEquals(h.requires_approval, true);
      assertEquals(h.payload.signal_handoff.icp_relevance.band, "high", "relevance travels as context…");
      assertStringIncludes(h.verification.inferred.join(" "), "ATLAS has not checked yet", "…and is never a verdict");
      assertFalse(JSON.stringify(h.verification.confirmed).toLowerCase().includes("qualified"));
      assertEquals(h.payload.signal_handoff.guardrails, { contact_enrichment: false, outreach: false,
        note: "A signal is a reason to research a company, not permission to contact anyone." });
    }
  });
  await t.step("on LISA's evidence alone (investment, event facts, high relevance) the verdict is pending, not qualified", () => {
    const w = world();
    const lisa = held({ investment: fact(500_000_000, { unit: "USD" }), facility_country: fact("United States"), industry: fact("Consumer Goods") });
    const lead = { ...(w.rows.find((r) => r.name === KETTLE)! as unknown as VerifyLead), lisa };
    const items = lisaEvidence({ leadId: lead.leadId, name: KETTLE, domain: lead.domain }, lisa, NOW).items;
    const q = qualifyWith(lead, CRITERIA as never, null, null, NOW, items);
    assert(verdictOf(q.eligibility) !== "qualified", JSON.stringify(q.checks.map((c) => [c.dimension, c.result])));
    assertEquals(q.checks.find((c) => c.dimension === "geography")?.result, "unknown", "a facility's country is never the HQ");
  });
  await t.step("verification rejects the poor fit on the size LISA quoted — the market signal changes nothing", async () => {
    const w = withLisa(held({ employee_count: fact(40_000, { scope: "global", qualifier: "approximate" }), investment: fact(500_000_000, { unit: "USD" }) }));
    const { p } = await plan(w);
    const { of } = await run(w, p);
    assertEquals(of(KETTLE).verdict, "rejected");
    assertFalse(boughtRecordFor(w, "kettle"));
  });
});

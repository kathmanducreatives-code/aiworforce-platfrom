// Priority 3 (the part outside the Brain strategic-intelligence branch) — ATLAS VERIFICATION
// REACHES ORION AS VERIFIED, and ORION keeps eligibility, product fit, buying trigger and
// commercial actionability apart. Offline, $0, synthetic.
//
// The chain: broad discovery → batched ATLAS verification (P2, broadQualificationWorld.ts) → the
// stored rows as PostgREST returns ORION's lead select (evidence/retrieve.ts) → the D2 read model
// (orionAssessmentReadModel.ts) → ORION's cards (orionRecommendations.ts, read here, not changed).
//
// Before this change ORION's read model handed D2 the verification's CHECKS without the
// verification RECORD (who decided, which verifier, identity match, website reading), so the bridge
// could not weigh them by evidenceAuthority: every ATLAS-qualified company read "pending" in ORION.
import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { retrieveEvidence } from "../../../supabase/functions/_shared/evidence/retrieve.ts";
import type { EvidenceItem } from "../../../supabase/functions/_shared/evidence/model.ts";
import { buildLeadTable } from "../../../supabase/functions/_shared/orionRankedList.ts";
import { orionAssessmentFor, type OrionAssessmentView } from "../../../supabase/functions/_shared/orionAssessmentReadModel.ts";
import { assessmentText, buildRecommendations, type RecommendationCard } from "../../../supabase/functions/_shared/orionRecommendations.ts";
import { universe } from "../../fixtures/discovery-synthetic/broadDiscovery.ts";
import type { VerifyLead } from "../../../supabase/functions/_shared/leadPipeline/verifyExisting.ts";
import { discoverAndStore, DISCOVERY_PLAN_ID, handleVerifyRequest, planReq, runReq, verifyDeps } from "./broadQualificationWorld.ts";
import { NOW, PROFILE } from "./discoveryWorld.ts";
import { WS } from "./broadWorld.ts";

type Row = Record<string, unknown>;
const obj = (v: unknown): Row => (v && typeof v === "object" && !Array.isArray(v) ? v as Row : {});
const PERSONAS = ["Head of Operations"];
const BRAIN = { ...PROFILE, buyer_personas: PERSONAS };

/** Discover 20 synthetic companies and verify them all (one batch). */
async function verified(o: Parameters<typeof discoverAndStore>[0] = { universe: universe(20) }) {
  const s = await discoverAndStore(o);
  const v = verifyDeps(o, s.w, s.rows);
  const p = await handleVerifyRequest(planReq({ plan_id: DISCOVERY_PLAN_ID, batch: 25 }), v.d) as { status: number; body: Row };
  assertEquals(p.body.status, "ready");
  const r = await handleVerifyRequest(runReq(p), v.d) as { status: number };
  assertEquals(r.status, 200);
  return s.rows;
}

/** A stored row as PostgREST returns ORION's lead select: the aliased paths only, never the whole raw. */
function selectShape(r: VerifyLead, over: { stale?: boolean } = {}): Row {
  const ap = obj(obj(r.leadRaw).agentory_pipeline);
  const cv = obj(ap.company_verification);
  const web = obj(cv.website);
  return {
    id: r.leadId, account_id: r.accountId, workspace_id: WS, status: r.status, fit_score: null, reason: null,
    created_at: r.createdAt ?? "2026-12-23T12:00:00Z", signal_id: null, plan_id: r.planId,
    atlas_verdict: cv.verdict ?? null, atlas_verified_at: cv.verified_at ?? null, atlas_verification_stale: over.stale ? "true" : null,
    d2_eligibility: obj(ap.statuses).qualification ?? null, d2_qualification_checks: obj(ap.qualification).checks ?? null,
    d2_verification_checks: cv.checks ?? null, d2_verification_facts: cv.facts ?? null,
    d2_decided_by: obj(ap.qualification).decided_by ?? null, d2_verification_version: cv.version ?? null,
    d2_verification_identity: obj(cv.record).identity ?? null,
    d2_website_status: obj(web.item).status ?? null,
    d2_website_quote: web.quote ?? null, d2_website_url: web.url ?? null,
    accounts: { name: r.name, domain: r.domain, linkedin_url: r.linkedinUrl, industry: r.providerIndustry, employee_count: null },
  };
}
function fakeDb(tables: Record<string, unknown[]>) {
  type Q = { [k: string]: unknown; then: (r: (x: unknown) => unknown) => unknown };
  const q = (rows: unknown[]): Q => {
    const b: Q = { select: () => b, eq: () => b, order: () => b, limit: () => b, in: () => b, gte: () => b,
      maybeSingle: async () => ({ data: null, error: null }), then: (r: (x: unknown) => unknown) => r({ data: rows, error: null }) };
    return b;
  };
  return { from: (t: string) => q(tables[t] ?? []) };
}
async function orion(rows: Row[], signals: Row[] = []) {
  const got = await retrieveEvidence(fakeDb({ lead_candidates: rows, signal_events: signals }), { workspaceId: WS, skipMembershipCheck: true, limit: 50, perSourceLimit: 50, now: NOW() });
  assert(got.ok);
  const items: EvidenceItem[] = got.items;
  const leads = items.filter((e) => e.source_type === "lead");
  const views = new Map<string, OrionAssessmentView>(leads.map((l) => [l.provenance.record_id,
    orionAssessmentFor({ lead: l, d2: l.d2!, signal: null, profile: BRAIN, buyerPersonas: PERSONAS, now: NOW() })]));
  const cards = buildRecommendations({ table: buildLeadTable(items, items), sample: items, all: items, goals: [], now: NOW(), assessments: views });
  return { items, leads, views, cards };
}
const verdictOf = (r: VerifyLead) => String(obj(obj(obj(r.leadRaw).agentory_pipeline).company_verification).verdict);

Deno.test("P3 · ATLAS and ORION agree: verified-qualified is eligible on PROVEN evidence in D2; pending stays pending; rejected is never actionable", async () => {
  const rows = await verified();
  const { leads, views } = await orion(rows.map((r) => selectShape(r)));
  assertEquals(leads.length, rows.length);
  let qualified = 0;
  for (const r of rows) {
    const v = views.get(r.leadId)!;
    assertEquals(v.eligibility.checks_from, "atlas_verification", r.name ?? "");
    const atlas = verdictOf(r);
    if (atlas === "qualified") {
      qualified++;
      assertEquals(v.eligibility.status, "eligible", `${r.name}: ${v.eligibility.text}`);
      assertEquals(v.eligibility.basis, "proven");
      assert(v.actionable);
    } else if (atlas === "pending") {
      assert(v.eligibility.status !== "eligible", `${r.name} is pending in ATLAS but ${v.eligibility.text} in ORION`);
    } else {
      assertEquals(atlas, "rejected");
      assert(v.eligibility.status !== "eligible");
    }
    assert(v.synthetic, "synthetic data stays flagged");
  }
  assert(qualified >= 3, `qualified companies to check (${qualified})`);
});

Deno.test("P3 · without a current record nothing is upgraded: a stale verification, or checks without their record, leave D2 short of proven", async () => {
  const rows = await verified();
  const q = rows.filter((r) => verdictOf(r) === "qualified");
  assert(q.length >= 1);
  // Stale: ORION's retrieval marks it, the read model falls back to the discovery run's checks.
  const stale = await orion(q.map((r) => selectShape(r, { stale: true })));
  for (const r of q) assert(stale.views.get(r.leadId)!.eligibility.status !== "eligible" || stale.views.get(r.leadId)!.eligibility.checks_from !== "atlas_verification");
  // The old shape (checks without the record) cannot be proven either: nothing is inferred.
  const bare = await orion(q.map((r) => ({ ...selectShape(r), d2_decided_by: null, d2_verification_version: null, d2_verification_identity: null, d2_website_status: null })));
  for (const r of q) assertEquals(bare.views.get(r.leadId)!.eligibility.status, "pending");
});

Deno.test("P3 · the four questions stay apart on ORION's cards: eligible ≠ product fit ≠ buying trigger ≠ actionable now", async () => {
  const rows = await verified();
  const { cards, views } = await orion(rows.map((r) => selectShape(r)));
  const byName = (n: string | null) => cards.find((c) => c.name === n)!;
  const q = rows.filter((r) => verdictOf(r) === "qualified");
  for (const r of q) {
    const c: RecommendationCard = byName(r.name);
    const v = views.get(r.leadId)!;
    // 1 · Eligibility: proven by ATLAS.
    assertStringIncludes(c.why_it_matters.eligibility, "ATLAS verified it meets every required Company Brain rule");
    // 2 · Product fit: never implied by eligibility.
    assertEquals(v.product_fit.status, "not_assessed");
    assertStringIncludes(assessmentText(v), "Product fit: not assessed");
    // 3 · Buying trigger: none stored, said so, never implied by eligibility.
    assertEquals(c.why_now.status, "none");
    // 4 · Actionability: eligible but no trigger → the next step is LISA research (approval, paid),
    //     not decision-maker research or outreach.
    assertEquals(c.next_action.department, "LISA");
    assert(c.next_action.requires_approval);
    assertStringIncludes(c.next_action.action, "buying trigger");
    assertStringIncludes(assessmentText(v), "Eligibility (D2): eligible");
  }
  // A pending company is never sent past verification, whatever else it has.
  for (const r of rows.filter((x) => verdictOf(x) === "pending")) {
    const c = byName(r.name);
    if (!c.recommendable) continue;
    assertEquals(c.next_action.department, "ATLAS");
    assertStringIncludes(c.next_action.action, "verify");
  }
  // A rejected company is not a recommendation and has no next step.
  for (const r of rows.filter((x) => verdictOf(x) === "rejected")) {
    const c = byName(r.name);
    assertEquals(c.recommendable, false);
    assertEquals(c.next_action.department, null);
  }
});

Deno.test("P3 · ORION's retrieval reads the verification record by named paths only, never the whole raw", async () => {
  const src = await Deno.readTextFile(new URL("../../../supabase/functions/_shared/evidence/retrieve.ts", import.meta.url));
  const start = src.indexOf('.from("lead_candidates")');
  const block = src.slice(start, src.indexOf(".eq(", start)).split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
  const fields = [...block.matchAll(/"([^"]*)"/g)].map((m) => m[1]).join("").split(",").map((f) => f.trim()).filter(Boolean);
  for (const want of ["d2_decided_by", "d2_verification_version", "d2_verification_identity", "d2_website_status", "d2_website_quote", "d2_website_url"]) {
    assert(fields.some((f) => f.startsWith(`${want}:raw->`)), `${want} is selected by path`);
  }
  for (const f of fields.filter((x) => x.includes("raw"))) {
    assert(/:raw->/.test(f), `"${f}" reads raw only through a path`);
    assert(!/->(company_verification|website|record)$/.test(f), `"${f}" selects a whole object`);
  }
});

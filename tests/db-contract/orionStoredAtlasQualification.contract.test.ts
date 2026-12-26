// ORION CONSUMES STORED ATLAS QUALIFICATION — on real Postgres + real PostgREST, no model.
//
// orionVerifiedAssessment.test.ts proves the D2 chain with a hand-built PostgREST response. This
// contract proves the part a hand-built response cannot: that ORION's lead select (evidence/retrieve.ts)
// parses on PostgREST and that its named JSON paths find the values ATLAS's verifier actually stores.
// The `raw` written here is exactly what the verification run produced (the synthetic world's
// lead_candidates.raw after discover → batched verify), inserted as it would be stored.
//
// Spend: none. No model, no provider: every outbound request is recorded and must be the local
// PostgREST.

import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { closeHarness, seedWorkspace, serviceClient, sql } from "./lib/harness.ts";
import { retrieveEvidence } from "../../supabase/functions/_shared/evidence/retrieve.ts";
import { buildLeadTable } from "../../supabase/functions/_shared/orionRankedList.ts";
import { orionAssessmentFor, type OrionAssessmentView } from "../../supabase/functions/_shared/orionAssessmentReadModel.ts";
import { buildRecommendations } from "../../supabase/functions/_shared/orionRecommendations.ts";
import { universe } from "../fixtures/discovery-synthetic/broadDiscovery.ts";
import { discoverAndStore, DISCOVERY_PLAN_ID, handleVerifyRequest, planReq, runReq, verifyDeps } from "../edge-functions/discovery/broadQualificationWorld.ts";
import { NOW, PROFILE } from "../edge-functions/discovery/discoveryWorld.ts";

type Row = Record<string, unknown>;
const obj = (v: unknown): Row => (v && typeof v === "object" && !Array.isArray(v) ? v as Row : {});
const PERSONAS = ["Head of Operations"];
const BRAIN = { ...PROFILE, buyer_personas: PERSONAS };

/** Every request leaving the process. The only allowed destination is the local PostgREST. */
function recordFetches(): { hosts: Set<string>; restore: () => void } {
  const hosts = new Set<string>(), real = globalThis.fetch;
  globalThis.fetch = ((input: Request | URL | string, init?: RequestInit) => {
    const u = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    hosts.add(u.hostname);
    return real(input, init);
  }) as typeof fetch;
  return { hosts, restore: () => { globalThis.fetch = real; } };
}

async function storedVerification() {
  const o = { universe: universe(20) };
  const s = await discoverAndStore(o);
  const v = verifyDeps(o, s.w, s.rows);
  const p = await handleVerifyRequest(planReq({ plan_id: DISCOVERY_PLAN_ID, batch: 25 }), v.d) as { status: number; body: Row };
  assertEquals(p.body.status, "ready");
  assertEquals((await handleVerifyRequest(runReq(p), v.d) as { status: number }).status, 200);
  // accounts are unique per (workspace, name): the universe repeats a few names; keep the first.
  const seen = new Set<string>();
  return s.rows.filter((r) => { const k = r.name ?? ""; if (seen.has(k)) return false; seen.add(k); return true; });
}

Deno.test("ORION reads ATLAS's stored verification through PostgREST: the six record paths resolve, verdicts carry over, no model is called", async () => {
  const rows = await storedVerification();
  const ws = await seedWorkspace(), other = await seedWorkspace();
  const net = recordFetches();
  try {
    const idOf = new Map<string, { verdict: string; name: string }>();
    for (const r of rows) {
      const [acc] = await sql`insert into public.accounts (workspace_id, name, domain, industry)
        values (${ws}, ${r.name ?? "unnamed"}, ${r.domain}, ${r.providerIndustry ?? null}) returning id`;
      const [lead] = await sql`insert into public.lead_candidates (workspace_id, account_id, status, fit_score, reason, raw)
        values (${ws}, ${acc.id}, ${r.status}, 0, 'stored ATLAS verification (synthetic)', ${sql.json(r.leadRaw as never)}) returning id`;
      const verdict = String(obj(obj(obj(r.leadRaw).agentory_pipeline).company_verification).verdict);
      idOf.set(String(lead.id), { verdict, name: r.name ?? "" });
    }
    // Another tenant's copy of the first company: never read.
    const r0 = rows[0];
    const [oacc] = await sql`insert into public.accounts (workspace_id, name, domain) values (${other}, ${r0.name ?? "x"}, 'other-tenant.example') returning id`;
    await sql`insert into public.lead_candidates (workspace_id, account_id, status, fit_score, raw) values (${other}, ${oacc.id}, ${r0.status}, 0, ${sql.json(r0.leadRaw as never)})`;

    const db = await serviceClient();
    const got = await retrieveEvidence(db as never, { workspaceId: ws, skipMembershipCheck: true, limit: 50, perSourceLimit: 50, now: NOW() });
    assert(got.ok, JSON.stringify(got));
    const leads = got.items.filter((e) => e.source_type === "lead");
    // A select PostgREST rejects drops every lead silently (retrieve.ts skips on error): count them.
    assertEquals(leads.length, rows.length, "every stored lead came back through the select");
    assert(!JSON.stringify(got.items).includes("other-tenant.example"), "workspace isolation");

    const views = new Map<string, OrionAssessmentView>();
    let qualified = 0, pending = 0, rejected = 0;
    for (const l of leads) {
      const want = idOf.get(l.provenance.record_id)!;
      assert(want, `lead ${l.provenance.record_id} is one this test stored`);
      const d2 = l.d2!;
      if (want.verdict === "qualified") {
        qualified++;
        // The paths ab043e29 added find the stored values (a wrong path reads null here).
        assertEquals(d2.decided_by, "lead-verify-v1", `${want.name}: qualification.decided_by`);
        assert(d2.verification?.version, `${want.name}: company_verification.version`);
        assert(d2.verification?.identity, `${want.name}: company_verification.record.identity`);
      }
      const v = orionAssessmentFor({ lead: l, d2, signal: null, profile: BRAIN, buyerPersonas: PERSONAS, now: NOW() });
      views.set(l.provenance.record_id, v);
      assertEquals(v.eligibility.checks_from, "atlas_verification", want.name);
      if (want.verdict === "qualified") {
        assertEquals(v.eligibility.status, "eligible", `${want.name}: ${v.eligibility.text}`);
        assertEquals(v.eligibility.basis, "proven");
      } else if (want.verdict === "pending") {
        pending++;
        assert(v.eligibility.status !== "eligible", `${want.name} is pending in ATLAS but eligible in ORION`);
      } else {
        rejected++;
        assertEquals(want.verdict, "rejected");
        assert(v.eligibility.status !== "eligible");
      }
    }
    assert(qualified >= 3 && pending + rejected >= 1, `mix to check: ${qualified} qualified, ${pending} pending, ${rejected} rejected`);

    const cards = buildRecommendations({ table: buildLeadTable(got.items, got.items), sample: got.items, all: got.items, goals: [], now: NOW(), assessments: views });
    for (const [id, want] of idOf) {
      const c = cards.find((x) => x.name === want.name);
      if (!c) continue;
      if (want.verdict === "rejected") assertEquals(c.recommendable, false, `${want.name} (rejected) is not recommended`);
      if (want.verdict === "qualified") assert(c.why_it_matters.eligibility.includes("ATLAS verified"), `${want.name}: ${c.why_it_matters.eligibility} (${id})`);
    }

    const rest = new URL(Deno.env.get("DB_CONTRACT_REST_URL")!).hostname;
    assertEquals([...net.hosts].filter((h) => h !== rest), [], "no request left for a model or provider");
  } finally {
    net.restore();
    await sql`delete from public.lead_candidates where workspace_id in (${ws}, ${other})`;
    await sql`delete from public.accounts where workspace_id in (${ws}, ${other})`;
  }
});

Deno.test({ name: "close", fn: closeHarness, sanitizeOps: false, sanitizeResources: false });

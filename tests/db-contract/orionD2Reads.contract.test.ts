// ORION's D2 reads (2026-12-23) through REAL PostgREST: the lead select in evidence/retrieve.ts and
// the leads select in orionWorkspaceFacts.ts both use alias + JSON-path projections
// (`d2_eligibility:raw->agentory_pipeline->statuses->>qualification`, …), which the offline fakes
// accept without checking. Here they run against the migrated schema with a stored D1-shaped row,
// and another workspace's row must never come back.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { closeHarness, seedWorkspace, serviceClient, sql } from "./lib/harness.ts";
import { retrieveEvidence } from "../../supabase/functions/_shared/evidence/retrieve.ts";
import { loadWorkspaceFacts } from "../../supabase/functions/_shared/orionWorkspaceFacts.ts";

const NOW = new Date("2026-12-23T12:00:00Z");
const RAW = { agentory_pipeline: {
  statuses: { qualification: "eligible" },
  qualification: { checks: [{ criterion_id: "brain:company_size", dimension: "company_size", result: "pass", reason: "declared size band 51-200 is within 10-200", actor: "apify_linkedin_company_details", evidence: [] }] },
  rank: { factors: [{ factor: "role", points: 0, why: "unknown" }] },
  company_verification: { verdict: "pending", facts: { company_size: { value: "51-200", status: "verified" } }, checks: [] },
} };

async function seedLead(ws: string, name: string, domain: string) {
  const [acc] = await sql`insert into public.accounts (workspace_id, name, domain, industry) values (${ws}, ${name}, ${domain}, 'Plastics Manufacturing') returning id`;
  const [lead] = await sql`insert into public.lead_candidates (workspace_id, account_id, status, fit_score, reason, raw)
    values (${ws}, ${acc.id}, 'qualified', 0, 'synthetic contract row', ${sql.json(RAW)}) returning id`;
  return { account: acc.id as string, lead: lead.id as string };
}

Deno.test("ORION's D2 lead reads run on PostgREST, return the stored paths, and stay in their workspace", async () => {
  const ws = await seedWorkspace(), other = await seedWorkspace();
  try {
    const mine = await seedLead(ws, "Contract Plastics Co", "contract-plastics.example");
    await seedLead(other, "Contract Plastics Co", "other-tenant.example");
    const db = await serviceClient();
    const got = await retrieveEvidence(db as never, { workspaceId: ws, skipMembershipCheck: true, limit: 50, perSourceLimit: 50, now: NOW });
    assert(got.ok, JSON.stringify(got));
    const leads = got.items.filter((e) => e.source_type === "lead");
    assertEquals(leads.length, 1, "only this workspace's lead");
    const d2 = leads[0].d2!;
    assert(d2, "the D2 projection came back");
    assertEquals(d2.eligibility, "eligible");
    assertEquals(d2.account_id, mine.account);
    assertEquals(d2.industry, "Plastics Manufacturing");
    assertEquals((d2.qualification_checks as Array<{ criterion_id: string }>)[0].criterion_id, "brain:company_size");
    assertEquals((d2.verification_facts as { company_size: { value: string } }).company_size.value, "51-200");
    assert(!JSON.stringify(got.items).includes("other-tenant.example"));

    const f = await loadWorkspaceFacts(db as never, { workspaceId: ws, message: "What do we know about Contract Plastics Co?", now: NOW });
    const n = f.named.find((x) => x.name === "Contract Plastics Co");
    assert(n, JSON.stringify(f.named));
    assertEquals(n!.eligibility, "eligible");
    assertEquals(n!.employee_count, "51-200", "size from ATLAS's verified fact (accounts.employee_count is empty)");
    assert(n!.fit_note?.includes("no ranking factor fired"), n!.fit_note ?? "");
    assert(f.facts.some((x) => x.text.includes("NOT a sales qualification")));
  } finally {
    await sql`delete from public.lead_candidates where workspace_id in (${ws}, ${other})`;
    await sql`delete from public.accounts where workspace_id in (${ws}, ${other})`;
  }
});

Deno.test({ name: "close", fn: closeHarness, sanitizeOps: false, sanitizeResources: false });

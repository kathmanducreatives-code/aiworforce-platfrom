// LISA · REAL-WORLD ENGINE · DATABASE CONTRACT (2026-12-01). Real Postgres + PostgREST + RLS.
// Held migration 20261201120000_lisa_real_intelligence: plan lifecycle (cancel / resume / degraded),
// schedule bookkeeping with bounded retries, and the verification recount (press releases are
// self-reported, structured postings are their own level, syndicated copies never corroborate).
// Every row is a TEST FIXTURE in a throwaway workspace. No provider is called.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { as, opts, sql, team } from "./lib/brainMemory.ts";
import { rpcSignalStore } from "../../supabase/functions/_shared/lisa/persistence.ts";
import { loadFixture, replay } from "../edge-functions/_shared/lisa/lisaFixtures.ts";
import { loadCompanyBrainContext, type LoaderDb } from "../../supabase/functions/_shared/companyBrainContextLoader.ts";

const PROFILE = { schema_version: 2, company: { name: "[TEST FIXTURE] Kestrel" },
  target_customer: { industries: ["Manufacturing"], geography: ["United States"] } };

async function plan(ws: string, frequency: "once" | "weekly" | "daily" = "weekly"): Promise<string> {
  const [row] = await sql`insert into public.monitoring_plans (workspace_id, kind, status, title, target, signal_categories, frequency)
    values (${ws}, 'icp', 'draft', '[TEST FIXTURE] US Manufacturing',
            ${sql.json({ label: "US Manufacturing", industries: ["Manufacturing"] } as never)}, ${["hiring", "expansion"]}, ${frequency}) returning id`;
  return row.id as string;
}
const decide = async (userId: string, id: string, decision: string) => {
  const c = await as("authenticated", userId);
  const { data, error } = await c.rpc("monitoring_plan_decide", { p_plan_id: id, p_decision: decision });
  assertEquals(error, null, JSON.stringify(error));
  return data as Record<string, unknown>;
};
const row = async (id: string) => (await sql`select status, next_run_at, last_run_at, last_success_at, last_failure_at,
  consecutive_failures, last_error, monitoring_subject_id from public.monitoring_plans where id = ${id}`)[0];
const subjectEnabled = async (id: string) => (await sql`select s.enabled from public.monitoring_subjects s
  join public.monitoring_plans p on p.monitoring_subject_id = s.id where p.id = ${id}`)[0]?.enabled ?? null;
const recordRun = async (ws: string, id: string, ok: boolean, err: string | null = null) => {
  const svc = await as("service_role");
  const { data, error } = await svc.rpc("monitoring_plan_record_run", { p_plan_id: id, p_workspace_id: ws, p_ok: ok, p_error: err });
  assertEquals(error, null, JSON.stringify(error));
  return data as Record<string, unknown>;
};

Deno.test("Lifecycle: a ONE-TIME plan can be approved but never activated (Run once instead)", opts, async () => {
  const t = await team(PROFILE);
  const id = await plan(t.ws, "once");
  assertEquals((await decide(t.editor.id, id, "approve")).status, "approved");
  assertEquals((await decide(t.editor.id, id, "activate")).outcome, "once_plan_not_recurring");
  assertEquals((await row(id)).status, "approved");
  assertEquals(await subjectEnabled(id), null, "no monitoring subject exists");
});

Deno.test("Lifecycle: activation needs approval, sets the first due time, and creates ONE enabled subject", opts, async () => {
  const t = await team(PROFILE);
  const id = await plan(t.ws);
  assertEquals((await decide(t.editor.id, id, "activate")).outcome, "invalid_transition", "a draft never activates");
  await decide(t.editor.id, id, "approve");
  assertEquals((await row(id)).next_run_at, null, "approval alone schedules nothing");
  assertEquals((await decide(t.owner.id, id, "activate")).status, "active");
  const r = await row(id);
  assert(r.next_run_at, "first run due"); assertEquals(r.consecutive_failures, 0);
  assertEquals(await subjectEnabled(id), true);
});

Deno.test("Lifecycle: pause → resume → cancel; cancel is final and disables the subject; viewer refused", opts, async () => {
  const t = await team(PROFILE);
  const id = await plan(t.ws);
  await decide(t.editor.id, id, "approve"); await decide(t.editor.id, id, "activate");
  assertEquals((await decide(t.viewer.id, id, "cancel")).outcome, "forbidden_role");
  assertEquals((await decide(t.editor.id, id, "pause")).status, "paused");
  assertEquals((await row(id)).next_run_at, null);
  assertEquals((await decide(t.editor.id, id, "resume")).status, "active");
  assertEquals(await subjectEnabled(id), true);
  assertEquals((await decide(t.editor.id, id, "cancel")).status, "cancelled");
  assertEquals(await subjectEnabled(id), false);
  for (const d of ["activate", "resume", "pause", "approve", "cancel"]) {
    assertEquals((await decide(t.editor.id, id, d)).outcome, "invalid_transition", `${d} after cancel`);
  }
  // A draft can be cancelled too (never approved), and nothing is deleted.
  const d2 = await plan(t.ws);
  assertEquals((await decide(t.editor.id, d2, "cancel")).status, "cancelled");
  assertEquals((await sql`select count(*)::int n from public.monitoring_plans where workspace_id = ${t.ws}`)[0].n, 2);
});

Deno.test("Schedule: success advances by the cadence; failures back off; 3 in a row → degraded, subject off, no retry", opts, async () => {
  const t = await team(PROFILE);
  const id = await plan(t.ws, "daily");
  await decide(t.editor.id, id, "approve"); await decide(t.editor.id, id, "activate");
  const ok = await recordRun(t.ws, id, true);
  assertEquals(ok.status, "active");
  let r = await row(id);
  const hrs = (a: Date, b: Date) => Math.round((a.getTime() - b.getTime()) / 3_600_000);
  assertEquals(hrs(new Date(r.next_run_at), new Date(r.last_success_at)), 24);
  const f1 = await recordRun(t.ws, id, false, "http_502");
  r = await row(id);
  assertEquals([f1.status, r.consecutive_failures, r.last_error], ["active", 1, "http_502"]);
  assertEquals(hrs(new Date(r.next_run_at), new Date(r.last_failure_at)), 6, "first retry after 6h");
  await recordRun(t.ws, id, false, "http_502");
  r = await row(id);
  assertEquals(hrs(new Date(r.next_run_at), new Date(r.last_failure_at)), 12, "second retry after 12h (≤ cadence)");
  const f3 = await recordRun(t.ws, id, false, "timeout");
  r = await row(id);
  assertEquals([f3.status, r.status, r.next_run_at, r.consecutive_failures], ["degraded", "degraded", null, 3]);
  assertEquals(await subjectEnabled(id), false);
  assertEquals((await recordRun(t.ws, id, true)).outcome, "not_active", "a degraded plan records no further runs");
  // A person resumes it explicitly (target guard re-checked); the failure streak resets.
  assertEquals((await decide(t.editor.id, id, "resume")).status, "active");
  assertEquals((await row(id)).consecutive_failures, 0);
});

Deno.test("Schedule: browser roles cannot record runs; another workspace's id is not found", opts, async () => {
  const t = await team(PROFILE); const o = await team(PROFILE);
  const id = await plan(t.ws);
  await decide(t.editor.id, id, "approve"); await decide(t.editor.id, id, "activate");
  const c = await as("authenticated", t.owner.id);
  const { error } = await c.rpc("monitoring_plan_record_run", { p_plan_id: id, p_workspace_id: t.ws, p_ok: true, p_error: null });
  assert(error, "authenticated cannot call it");
  assertEquals((await recordRun(o.ws, id, true)).outcome, "not_found");
});

Deno.test("Recount: a wire release is self-reported, a syndicated copy never corroborates, a structured posting is its own level", opts, async () => {
  const t = await team(PROFILE);
  const svc = await as("service_role");
  const store = rpcSignalStore(svc);
  const loaded = await loadCompanyBrainContext(svc as unknown as LoaderDb, t.ws, { skipMembershipCheck: true });
  const r = await replay(loadFixture("expansion"), { brain: loaded.ok ? loaded.context : null, store, workspace_id: t.ws });
  assert(r.signals.length >= 1, JSON.stringify(r.counts));
  const [ev] = await sql`select id, normalized_value->'lisa'->>'category' as cat from public.signal_events where workspace_id = ${t.ws} limit 1`;
  const recount = async () => (await sql`select public.lisa_verification_of(${t.ws}::uuid, ${ev.id}::uuid, ${ev.cat}) as v`)[0].v;
  const ins = async (domain: string, source_type: string) => await sql`insert into public.signal_event_evidence
    (workspace_id, signal_event_id, evidence_fingerprint, source_url, observed_at, verification_status, normalized_value)
    values (${t.ws}, ${ev.id}, ${"fp-" + domain + source_type}, ${"https://" + domain + "/x"}, now(), 'unverified',
            ${sql.json({ domain, source_type } as never)})`;
  const before = await recount();
  await ins("prnewswire.com", "press_release");
  await ins("reprint-a.example", "syndicated");
  await ins("reprint-b.example", "syndicated");
  const after = await recount();
  assertEquals(after.independent_sources, before.independent_sources, "wire + syndicated copies add no independent source");

  // A fresh event with ONLY a structured posting: provider_structured, medium.
  const [e2] = await sql`insert into public.signal_events
    select (jsonb_populate_record(null::public.signal_events, to_jsonb(e) || jsonb_build_object('id', gen_random_uuid(), 'dedupe_key', e.dedupe_key || '-jobs'))).*
      from public.signal_events e where e.id = ${ev.id} returning id`;
  await sql`insert into public.signal_event_evidence (workspace_id, signal_event_id, evidence_fingerprint, source_url, observed_at, verification_status, normalized_value)
    values (${t.ws}, ${e2.id}, 'fp-jobs', 'https://linkedin.com/jobs/view/1', now(), 'unverified', ${sql.json({ domain: "linkedin.com", source_type: "provider_structured" } as never)})`;
  const v2 = (await sql`select public.lisa_verification_of(${t.ws}::uuid, ${e2.id}::uuid, 'hiring') as v`)[0].v;
  assertEquals([v2.level, v2.column_status, v2.confidence, v2.independent_sources], ["provider_structured", "provider_verified", "medium", 0]);
  // Press release alone: self-reported (the company's own word), never single_source.
  const [e3] = await sql`insert into public.signal_events
    select (jsonb_populate_record(null::public.signal_events, to_jsonb(e) || jsonb_build_object('id', gen_random_uuid(), 'dedupe_key', e.dedupe_key || '-wire'))).*
      from public.signal_events e where e.id = ${ev.id} returning id`;
  await sql`insert into public.signal_event_evidence (workspace_id, signal_event_id, evidence_fingerprint, source_url, observed_at, verification_status, normalized_value)
    values (${t.ws}, ${e3.id}, 'fp-wire', 'https://prnewswire.com/r/1', now(), 'unverified', ${sql.json({ domain: "prnewswire.com", source_type: "press_release" } as never)})`;
  const v3 = (await sql`select public.lisa_verification_of(${t.ws}::uuid, ${e3.id}::uuid, 'expansion') as v`)[0].v;
  assertEquals([v3.level, v3.independent_sources], ["self_reported", 0]);
});

// SIGNALS AUDIT · DATABASE PROBES (2026-11-28). Real Postgres + PostgREST + RLS (the contract lane).
// Every signal is a TEST FIXTURE replayed from tests/fixtures (LISA engine) in a throwaway
// workspace. Nothing touches Brain TEST or production.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { as, opts, sql, team } from "./lib/brainMemory.ts";
import { rpcSignalStore } from "../../supabase/functions/_shared/lisa/persistence.ts";
import { loadFixture, replay } from "../edge-functions/_shared/lisa/lisaFixtures.ts";
import { loadCompanyBrainContext, type LoaderDb } from "../../supabase/functions/_shared/companyBrainContextLoader.ts";

const PROFILE = { schema_version: 2, company: { name: "[TEST FIXTURE] Northwind" },
  target_customer: { industries: ["Manufacturing"], geography: ["United States"] } };

async function canonicalSignal(ws: string): Promise<string> {
  const svc = await as("service_role");
  const loaded = await loadCompanyBrainContext(svc as unknown as LoaderDb, ws, { skipMembershipCheck: true });
  await replay(loadFixture("expansion"), { brain: loaded.ok ? loaded.context : null, store: rpcSignalStore(svc), workspace_id: ws });
  const [row] = await sql`select id from public.signal_events where workspace_id = ${ws} limit 1`;
  assert(row?.id, "the fixture produced one canonical signal_events row");
  return row.id as string;
}

Deno.test("FIXED: a member can review a CANONICAL signal (signal_reviews.signal_event_id)", opts, async () => {
  const t = await team(PROFILE);
  const id = await canonicalSignal(t.ws);
  const owner = await as("authenticated", t.owner.id);
  const { error } = await owner.from("signal_reviews").insert({ workspace_id: t.ws, signal_event_id: id, user_id: t.owner.id, status: "reviewed" });
  assertEquals(error, null, JSON.stringify(error));
  const [r] = await sql`select status, signal_id from public.signal_reviews where signal_event_id = ${id}`;
  assertEquals([r.status, r.signal_id], ["reviewed", null]);
  // The same user reviewing the same event again is ONE row (unique per user and event).
  const again = await owner.from("signal_reviews").insert({ workspace_id: t.ws, signal_event_id: id, user_id: t.owner.id, status: "saved" });
  assert(again.error, "a second row for the same user and event is refused");
});

Deno.test("A review cannot point at ANOTHER workspace's canonical event", opts, async () => {
  const a = await team(PROFILE); const b = await team(PROFILE);
  const foreign = await canonicalSignal(a.ws);
  const bOwner = await as("authenticated", b.owner.id);
  const { error } = await bOwner.from("signal_reviews").insert({ workspace_id: b.ws, signal_event_id: foreign, user_id: b.owner.id, status: "reviewed" });
  assert(error, "refused");
});

Deno.test("A review of a LEGACY signal works for a member (per-user triage)", opts, async () => {
  const t = await team(PROFILE);
  const [sig] = await sql`insert into public.signals (workspace_id, title) values (${t.ws}, '[TEST FIXTURE] legacy radar row') returning id`;
  const owner = await as("authenticated", t.owner.id);
  const { error } = await owner.from("signal_reviews").insert({ workspace_id: t.ws, signal_id: sig.id, user_id: t.owner.id, status: "reviewed" });
  assertEquals(error, null);
});

Deno.test("Isolation: another workspace's member cannot read a canonical signal; its own owner can", opts, async () => {
  const a = await team(PROFILE);
  const b = await team(PROFILE);
  await canonicalSignal(a.ws);
  const outsider = await as("authenticated", b.owner.id);
  const seen = await outsider.from("signal_events").select("id").eq("workspace_id", a.ws);
  assertEquals(seen.error, null);
  assertEquals(seen.data?.length ?? 0, 0);
  const insider = await as("authenticated", a.owner.id);
  const own = await insider.from("signal_events").select("id").eq("workspace_id", a.ws);
  assert((own.data?.length ?? 0) > 0);
});

Deno.test("The DATABASE refuses a direct monitoring_subjects write from any member (only server paths write it)", opts, async () => {
  const t = await team(PROFILE);
  for (const p of [t.viewer, t.owner]) {
    const c = await as("authenticated", p.id);
    const { error } = await c.from("monitoring_subjects").insert({ workspace_id: t.ws, subject_kind: "company", identifier: "acme-fixture.example", label: "Acme", enabled: true });
    assert(error, "direct write refused");
  }
  const [{ n }] = await sql`select count(*)::int as n from public.monitoring_subjects where workspace_id = ${t.ws}`;
  assertEquals(n, 0);
});

// ── Signals recovery · monitoring plans: draft → approve → activate, by role, in the database ──
async function draftPlan(ws: string, kind: "company" | "icp" = "company"): Promise<string> {
  const [row] = await sql`insert into public.monitoring_plans (workspace_id, kind, status, title, target, signal_categories, frequency)
    values (${ws}, ${kind}, 'draft', '[TEST FIXTURE] Watch Acme',
            ${sql.json((kind === "company" ? { label: "Acme", identifier: "acme-fixture.example" } : { label: "US Manufacturing", industries: ["Manufacturing"] }) as never)},
            ${["hiring", "expansion"]}, 'weekly') returning id`;
  return row.id as string;
}
const decide = async (userId: string, plan: string, decision: string) => {
  const c = await as("authenticated", userId);
  const { data, error } = await c.rpc("monitoring_plan_decide", { p_plan_id: plan, p_decision: decision });
  assertEquals(error, null, JSON.stringify(error));
  return data as Record<string, unknown>;
};
const subjects = async (ws: string) => await sql`select subject_kind, identifier, enabled from public.monitoring_subjects where workspace_id = ${ws}`;

Deno.test("Monitoring plan: a VIEWER can neither approve nor activate; nothing is enabled", opts, async () => {
  const t = await team(PROFILE);
  const plan = await draftPlan(t.ws);
  assertEquals((await decide(t.viewer.id, plan, "approve")).outcome, "forbidden_role");
  assertEquals((await decide(t.viewer.id, plan, "activate")).outcome, "forbidden_role");
  assertEquals((await subjects(t.ws)).length, 0);
});

Deno.test("Monitoring plan: a draft cannot be activated; approve THEN activate creates the one enabled subject", opts, async () => {
  const t = await team(PROFILE);
  const plan = await draftPlan(t.ws);
  assertEquals((await decide(t.editor.id, plan, "activate")).outcome, "invalid_transition");
  assertEquals((await subjects(t.ws)).length, 0, "still nothing after a refused activation");
  assertEquals((await decide(t.editor.id, plan, "approve")).status, "approved");
  assertEquals((await subjects(t.ws)).length, 0, "approval alone enables nothing");
  const act = await decide(t.owner.id, plan, "activate");
  assertEquals(act.status, "active");
  const s = await subjects(t.ws);
  assertEquals(s.length, 1);
  assertEquals([s[0].subject_kind, s[0].identifier, s[0].enabled], ["tracked_company", "acme-fixture.example", true]);
  assertEquals((await decide(t.owner.id, plan, "pause")).status, "paused");
  assertEquals((await subjects(t.ws))[0].enabled, false);
});

Deno.test("Monitoring plan: an ICP plan activates as an icp subject; a rejected plan can never activate; outsiders are refused", opts, async () => {
  const t = await team(PROFILE); const other = await team(PROFILE);
  const icp = await draftPlan(t.ws, "icp");
  assertEquals((await decide(other.owner.id, icp, "approve")).outcome, "not_member");
  await decide(t.editor.id, icp, "approve");
  await decide(t.editor.id, icp, "activate");
  const s = await subjects(t.ws);
  assertEquals([s[0].subject_kind, s[0].identifier], ["icp", null]);
  const rejected = await draftPlan(t.ws);
  assertEquals((await decide(t.editor.id, rejected, "reject")).status, "rejected");
  assertEquals((await decide(t.editor.id, rejected, "activate")).outcome, "invalid_transition");
});

Deno.test("Monitoring plan: browser roles cannot write plans directly (only the server drafts them)", opts, async () => {
  const t = await team(PROFILE);
  const c = await as("authenticated", t.owner.id);
  const { error } = await c.from("monitoring_plans").insert({ workspace_id: t.ws, kind: "company", title: "x",
    target: { label: "x", identifier: "x.example" }, signal_categories: ["hiring"] });
  assert(error, "direct insert refused");
});

// ── Brain TEST acceptance 2026-11-29: the stored "Watch Consumer retail" draft ───────────────
Deno.test("Monitoring plan guard: a plan whose target is its own exclusion can be REJECTED but never approved or activated", opts, async () => {
  const t = await team(PROFILE);
  const [bad] = await sql`insert into public.monitoring_plans (workspace_id, kind, status, title, target, signal_categories, frequency, constraints)
    values (${t.ws}, 'company', 'draft', 'Watch Consumer retail',
            ${sql.json({ label: "Consumer retail", identifier: "Consumer retail" } as never)}, ${["expansion", "hiring"]}, 'once',
            ${sql.json({ respects_exclusions: ["Consumer retail", "Cryptocurrency"] } as never)}) returning id`;
  assertEquals((await decide(t.owner.id, bad.id, "approve")).outcome, "target_excluded");
  assertEquals((await sql`select status from public.monitoring_plans where id = ${bad.id}`)[0].status, "draft", "unchanged");
  // Even if it had been approved before the guard existed, it cannot be activated.
  await sql`update public.monitoring_plans set status = 'approved', approved_by = ${t.owner.id}, approved_at = now() where id = ${bad.id}`;
  assertEquals((await decide(t.owner.id, bad.id, "activate")).outcome, "target_excluded");
  assertEquals((await subjects(t.ws)).length, 0, "no monitoring subject was created");
  await sql`update public.monitoring_plans set status = 'draft', approved_by = null, approved_at = null where id = ${bad.id}`;
  assertEquals((await decide(t.owner.id, bad.id, "reject")).status, "rejected", "it can still be cleared");

  const [noId] = await sql`insert into public.monitoring_plans (workspace_id, kind, status, title, target, signal_categories)
    values (${t.ws}, 'company', 'draft', 'Watch Acme', ${sql.json({ label: "Acme", identifier: "Acme" } as never)}, ${["hiring"]}) returning id`;
  assertEquals((await decide(t.owner.id, noId.id, "approve")).outcome, "target_not_a_company");

  const [icpBad] = await sql`insert into public.monitoring_plans (workspace_id, kind, status, title, target, signal_categories)
    values (${t.ws}, 'icp', 'draft', 'Monitor retail', ${sql.json({ label: "Retail", industries: ["Retail"], excluded_industries: ["Consumer retail"] } as never)}, ${["hiring"]}) returning id`;
  assertEquals((await decide(t.owner.id, icpBad.id, "approve")).outcome, "target_excluded");

  const [good] = await sql`insert into public.monitoring_plans (workspace_id, kind, status, title, target, signal_categories, constraints)
    values (${t.ws}, 'icp', 'draft', 'Monitor United States Manufacturing, Distribution',
            ${sql.json({ label: "US", industries: ["Manufacturing", "Distribution"], excluded_industries: ["Consumer retail", "Cryptocurrency"] } as never)},
            ${["expansion", "hiring"]}, ${sql.json({ respects_exclusions: ["Consumer retail", "Cryptocurrency"] } as never)}) returning id`;
  assertEquals((await decide(t.owner.id, good.id, "approve")).status, "approved", "a consistent plan is approved as before");
});

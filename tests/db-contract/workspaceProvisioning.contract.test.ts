// WORKSPACE PROVISIONING IS IDEMPOTENT UNDER CONCURRENCY (Brain TEST acceptance, 2026-11-29).
//
// One signup of the LISA fixture owner produced FOUR workspaces within milliseconds: the app
// resolves the workspace from several concurrent effects at sign-in (React StrictMode double
// effects, the auth user object changing identity, the SIGNED_IN listener), and each call to
// provision_workspace_for_user checked "does this user have a membership?" and then inserted,
// with nothing serialising the check and the insert. Real Postgres + PostgREST.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { as, join, opts, person, sql } from "./lib/brainMemory.ts";

async function provision(userId: string) {
  const c = await as("authenticated", userId);
  const { data, error } = await c.rpc("provision_workspace_for_user", { _user_id: userId });
  assertEquals(error, null, JSON.stringify(error));
  return data as string;
}
const memberships = async (userId: string) =>
  await sql`select workspace_id from public.workspace_members where user_id = ${userId}`;

Deno.test("A new account's first provisioning creates exactly one workspace (with its Brain row)", opts, async () => {
  const p = await person();
  const ws = await provision(p.id);
  assertEquals((await memberships(p.id)).length, 1);
  assertEquals((await sql`select count(*)::int n from public.company_brain where workspace_id = ${ws}`)[0].n, 1);
  assertEquals(await provision(p.id), ws, "a repeated call returns the same workspace");
});

Deno.test("TEN CONCURRENT provisioning calls for a new account create exactly ONE workspace", opts, async () => {
  for (let round = 0; round < 3; round++) {
    const p = await person();
    const ids = await Promise.all(Array.from({ length: 10 }, () => provision(p.id)));
    const rows = await memberships(p.id);
    assertEquals(rows.length, 1, `round ${round}: ${rows.length} workspaces were created`);
    assertEquals(new Set(ids).size, 1, "every caller got the same workspace");
    assertEquals((await sql`select count(*)::int n from public.workspaces where created_by = ${p.id}`)[0].n, 1);
  }
});

Deno.test("A user with an existing (legitimate) membership is not given a new workspace; others' workspaces are untouched", opts, async () => {
  const owner = await person(); const member = await person();
  const first = await provision(owner.id);
  await join(first, member, "editor");
  // The member already belongs to a workspace: provisioning returns it rather than creating one.
  assertEquals(await provision(member.id), first);
  assertEquals((await memberships(member.id)).length, 1);
  // Multi-workspace membership stays possible (an invitation to a second workspace).
  const other = await person();
  const second = await provision(other.id);
  await join(second, member, "viewer");
  assertEquals((await memberships(member.id)).length, 2);
});

Deno.test("Provisioning for SOMEONE ELSE is refused", opts, async () => {
  const a = await person(); const b = await person();
  const c = await as("authenticated", a.id);
  const { error } = await c.rpc("provision_workspace_for_user", { _user_id: b.id });
  assert(error, "refused");
  assertEquals((await memberships(b.id)).length, 0);
});

Deno.test("With accidental duplicates, the DEFAULT is the workspace whose onboarding is complete — deterministic", opts, async () => {
  const p = await person();
  // Reproduce the hosted state: four workspaces for one owner, only one onboarded (not the oldest).
  const made: string[] = [];
  for (let i = 0; i < 4; i++) {
    const [w] = await sql`insert into public.workspaces (name, created_by) values (${`dup ${i}`}, ${p.id}) returning id`;
    await sql`insert into public.workspace_members (workspace_id, user_id, role) values (${w.id}, ${p.id}, 'owner')`;
    await sql`insert into public.company_brain (workspace_id, profile, onboarding_completed) values (${w.id}, '{}'::jsonb, ${i === 2})`;
    made.push(w.id);
  }
  for (let i = 0; i < 5; i++) assertEquals(await provision(p.id), made[2], "always the completed one");
  assertEquals((await memberships(p.id)).length, 4, "nothing created, nothing deleted");
});

// ── The app's resolver against real RLS (lib/workspaceResolve.ts) ───────────────────────────
import { __resetWorkspaceResolution, resolveWorkspace } from "../../src/lib/workspaceResolve.ts";

Deno.test("6/10/11. The hosted four-workspace account resolves to the onboarded LISA workspace; its plans stay; Northwind is invisible", opts, async () => {
  __resetWorkspaceResolution();
  const owner = await person(); const northwind = await person();
  const ids: string[] = [];
  for (let i = 0; i < 4; i++) {
    const [w] = await sql`insert into public.workspaces (name, created_by) values (${i === 1 ? "LISA Fixture Lab" : "Owner's Workspace"}, ${owner.id}) returning id`;
    await sql`insert into public.workspace_members (workspace_id, user_id, role) values (${w.id}, ${owner.id}, 'owner')`;
    await sql`insert into public.company_brain (workspace_id, profile, onboarding_completed)
      values (${w.id}, ${sql.json((i === 1 ? { target_customer: { industries: ["Manufacturing", "Distribution"] } } : {}) as never)}, ${i === 1})`;
    ids.push(w.id);
  }
  const lisa = ids[1];
  await sql`insert into public.monitoring_plans (workspace_id, kind, status, title, target, signal_categories)
    values (${lisa}, 'icp', 'draft', 'Monitor United States Manufacturing, Distribution', ${sql.json({ label: "US", industries: ["Manufacturing"] } as never)}, ${["expansion"]})`;
  const [nw] = await sql`insert into public.workspaces (name, created_by) values ('Northwind Field Services', ${northwind.id}) returning id`;
  await sql`insert into public.workspace_members (workspace_id, user_id, role) values (${nw.id}, ${northwind.id}, 'owner')`;
  await sql`insert into public.company_brain (workspace_id, profile, onboarding_completed) values (${nw.id}, '{}'::jsonb, true)`;

  const client = await as("authenticated", owner.id);
  const r = await resolveWorkspace(client as never, owner.id, null);
  assertEquals(r.workspace_id, lisa, `chose ${r.reason}`);
  assertEquals(r.reason, "onboarded");
  assertEquals(r.candidates.length, 4);
  assertEquals(r.provisioned, false);
  assert(!r.candidates.some((c) => c.workspace_id === nw.id), "Northwind is not among this user's workspaces");
  assertEquals(r.candidates.find((c) => c.workspace_id === lisa)?.name, "LISA Fixture Lab");
  // An intentional choice of a duplicate is honoured.
  __resetWorkspaceResolution();
  assertEquals((await resolveWorkspace(client as never, owner.id, ids[3])).workspace_id, ids[3]);
  // Nothing was created or moved.
  assertEquals((await memberships(owner.id)).length, 4);
  assertEquals((await sql`select count(*)::int n from public.monitoring_plans where workspace_id = ${lisa}`)[0].n, 1);
  const nwClient = await as("authenticated", northwind.id);
  __resetWorkspaceResolution();
  const n = await resolveWorkspace(nwClient as never, northwind.id, lisa);
  assertEquals([n.workspace_id, n.stored_unavailable], [nw.id, true], "another user's workspace id is never selected");
});

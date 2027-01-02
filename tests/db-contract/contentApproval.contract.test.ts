// CONTENT ROLES, VERSION-SPECIFIC APPROVAL AND THE REVIEW RECORD
// (20261229120000_content_approval_integrity.sql, HELD). Real Postgres, PostgREST and row security.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { seedWorkspace, sql, uuid } from "./lib/harness.ts";
import { as, join, opts, person, team } from "./lib/brainMemory.ts";
import { reviewContent } from "../../supabase/functions/_shared/contentApproval.ts";

type Row = Record<string, unknown>;
const row = async (id: string) => (await sql`select * from public.content_item where id = ${id}`)[0] as Row;
const versions = async (id: string) => await sql`select * from public.content_item_version where content_item_id = ${id} order by version` as unknown as Row[];
const reviews = async (id: string) => await sql`select * from public.content_approval where content_item_id = ${id} order by created_at, decision` as unknown as Row[];
const CLEAN = "Name one owner for each handoff.";

async function draft(ws: string, user: { id: string }, body = CLEAN, extra: Row = {}) {
  const db = await as("authenticated", user.id);
  const { data, error } = await db.from("content_item").insert({ workspace_id: ws, title: "Handoffs", body, ...extra }).select("id, current_version_id, updated_at, metadata, created_by, status").single();
  assertEquals(error, null, JSON.stringify(error));
  return { db, id: (data as Row).id as string, data: data as Row };
}
const args = async (ws: string, id: string, reviewer: string, o: Row = {}) => {
  // The raw text of the timestamp: a JS Date would drop the microseconds.
  const [r] = await sql`select current_version_id, updated_at::text u from public.content_item where id = ${id}`;
  return { p_workspace_id: ws, p_content_item_id: id, p_version_id: r.current_version_id, p_reviewer: reviewer, p_seen_at: r.u, p_findings: [], p_acknowledged: [], p_checks_version: "t", ...o };
};
const approve = async (ws: string, id: string, reviewer: string, o: Row = {}) => {
  const { data, error } = await (await as("service_role")).rpc("approve_content_version", await args(ws, id, reviewer, o));
  assertEquals(error, null, JSON.stringify(error));
  return (data as Row).outcome as string;
};

Deno.test({ name: "B7: a viewer reads content and can change nothing", ...opts, fn: async () => {
  const t = await team(); const d = await draft(t.ws, t.editor);
  const v = await as("authenticated", t.viewer.id);
  assertEquals((await v.from("content_item").select("id").eq("id", d.id)).data?.length, 1);
  assert((await v.from("content_item").insert({ workspace_id: t.ws, title: "x", body: "x" })).error);
  assertEquals((await v.from("content_item").update({ body: "changed" }).eq("id", d.id).select("id")).data?.length ?? 0, 0);
  assertEquals((await v.from("content_item").update({ status: "archived" }).eq("id", d.id).select("id")).data?.length ?? 0, 0);
  await v.from("content_item").delete().eq("id", d.id);
  assertEquals((await row(d.id)).body, CLEAN);
  const odd = await person(); await join(t.ws, odd, " Editor "); // stored with stray spaces and capitals
  assertEquals((await (await as("authenticated", odd.id)).from("content_item").update({ body: "ok" }).eq("id", d.id).select("id")).data?.length, 1);
  const outsider = await person();
  const x = await as("authenticated", outsider.id);
  assertEquals((await x.from("content_item").select("id").eq("id", d.id)).data?.length, 0);
  assert((await (await as("anon")).from("content_item").insert({ workspace_id: t.ws, title: "x" })).error);
} });

Deno.test({ name: "B6: nobody can set approved directly, not the browser and not the service role", ...opts, fn: async () => {
  const t = await team(); const d = await draft(t.ws, t.owner);
  assert((await d.db.from("content_item").update({ status: "approved" }).eq("id", d.id)).error);
  assert((await d.db.from("content_item").insert({ workspace_id: t.ws, title: "x", body: "x", status: "approved" })).error);
  const svc = await as("service_role");
  assert((await svc.from("content_item").update({ status: "approved" }).eq("id", d.id)).error);
  const r = await row(d.id);
  assert((await svc.from("content_item").update({ status: "approved", approved_version_id: r.current_version_id, approved_by: t.owner.id }).eq("id", d.id)).error, "without a review there is nothing to point at");
  assert((await svc.from("content_approval").insert({ workspace_id: t.ws, content_item_id: d.id, content_version_id: r.current_version_id, decision: "approved" })).error);
  assert((await d.db.rpc("approve_content_version", await args(t.ws, d.id, t.owner.id))).error, "the browser cannot call it");
  assertEquals((await row(d.id)).status, "draft");
} });

Deno.test({ name: "B6: approval records version, reviewer, role, findings and accepted warnings", ...opts, fn: async () => {
  const t = await team(); const d = await draft(t.ws, t.editor);
  const findings = [{ id: "w1", severity: "warn", code: "one_source" }, { id: "n1", severity: "note", code: "stock_phrase" }];
  assertEquals(await approve(t.ws, d.id, t.editor.id, { p_findings: findings }), "unacknowledged");
  assertEquals(await approve(t.ws, d.id, t.editor.id, { p_findings: findings, p_acknowledged: ["n1"] }), "unacknowledged");
  assertEquals(await approve(t.ws, d.id, t.editor.id, { p_findings: [{ id: "b", severity: "block" }], p_acknowledged: ["b"] }), "blocked");
  assertEquals(await approve(t.ws, d.id, t.editor.id, { p_findings: [{ id: "odd" }], p_acknowledged: ["odd"] }), "blocked", "an unknown severity is not a pass");
  assertEquals(await approve(t.ws, d.id, t.editor.id, { p_findings: [{ severity: "warn" }], p_acknowledged: [""] }), "unacknowledged");
  assertEquals(await approve(t.ws, d.id, t.editor.id, { p_checks_version: null }), "not_checked");
  assertEquals((await reviews(d.id)).length, 0);
  assertEquals(await approve(t.ws, d.id, t.editor.id, { p_findings: findings, p_acknowledged: ["w1", "stray"], p_note: " checked with Dana " }), "approved");
  const r = await row(d.id), [a] = await reviews(d.id);
  assertEquals([r.status, r.approved_version_id, r.approved_by], ["approved", r.current_version_id, t.editor.id]);
  assertEquals([a.decision, a.content_version_id, a.reviewer_id, a.reviewer_role, a.acknowledged, a.note], ["approved", r.current_version_id, t.editor.id, "editor", ["w1"], "checked with Dana"]);
  assertEquals((a.findings as Row[]).length, 2);
  assertEquals(await approve(t.ws, d.id, t.editor.id), "already_approved");
  assertEquals((await reviews(d.id)).length, 1);
} });

Deno.test({ name: "B6: the role and the version are read again: viewers, strangers, old versions and later changes are refused", ...opts, fn: async () => {
  const t = await team(); const d = await draft(t.ws, t.editor); const stranger = await person(); const ws2 = await seedWorkspace();
  assertEquals(await approve(t.ws, d.id, t.viewer.id), "forbidden_role");
  assertEquals(await approve(t.ws, d.id, stranger.id), "forbidden_role");
  await join(ws2, t.editor, "owner");
  assertEquals(await approve(ws2, d.id, t.editor.id), "not_found", "another workspace's draft");
  const before = await args(t.ws, d.id, t.editor.id);
  await d.db.from("content_item").update({ body: "New words." }).eq("id", d.id);
  const svc = await as("service_role");
  assertEquals((await svc.rpc("approve_content_version", before)).data?.outcome, "version_changed");
  const again = await args(t.ws, d.id, t.editor.id);
  await d.db.from("content_item").update({ metadata: { brief: "a different brief" } }).eq("id", d.id);
  assertEquals((await svc.rpc("approve_content_version", again)).data?.outcome, "version_changed", "the findings were for the earlier brief");
  await d.db.from("content_item").update({ status: "archived" }).eq("id", d.id);
  assertEquals(await approve(t.ws, d.id, t.editor.id), "not_a_draft");
  const empty = await draft(t.ws, t.editor, "");
  assertEquals(await approve(t.ws, empty.id, t.editor.id), "empty");
} });

Deno.test({ name: "B6: changing the text, title, structure or image of approved content ends the approval and records it", ...opts, fn: async () => {
  const t = await team(); const svc = await as("service_role");
  const changes: [string, (d: { id: string; db: Awaited<ReturnType<typeof as>> }) => PromiseLike<unknown>][] = [
    ["text_changed", (d) => d.db.from("content_item").update({ body: "Other words." }).eq("id", d.id)],
    ["text_changed", (d) => d.db.from("content_item").update({ title: "Other title" }).eq("id", d.id)],
    ["text_changed", (d) => svc.from("content_item").update({ body: "Lyra's rewrite.", status: "draft" }).eq("id", d.id)],
    ["structure_changed", (d) => svc.from("content_item").update({ metadata: { content_artifact: { format: "carousel" } } }).eq("id", d.id)],
    ["image_changed", async (d) => {
      const { data } = await svc.from("content_asset").insert({ workspace_id: t.ws, content_item_id: d.id }).select("id").single();
      return await svc.from("content_item").update({ current_asset_id: data!.id }).eq("id", d.id);
    }],
    ["archived", (d) => d.db.from("content_item").update({ status: "archived" }).eq("id", d.id)],
    ["returned_to_draft", (d) => d.db.from("content_item").update({ status: "draft" }).eq("id", d.id)],
  ];
  for (const [reason, change] of changes) {
    const d = await draft(t.ws, t.editor);
    assertEquals(await approve(t.ws, d.id, t.editor.id), "approved");
    const v = (await row(d.id)).approved_version_id;
    const res = await change(d) as { error: unknown };
    assertEquals(res.error, null, `${reason} ${JSON.stringify(res.error)}`);
    const r = await row(d.id), log = await reviews(d.id), last = log.find((x) => x.decision === "withdrawn")!;
    assert(r.status !== "approved", reason);
    assertEquals([r.approved_version_id, r.approved_by, r.approved_at], [null, null, null], reason);
    assertEquals([last.reason, last.content_version_id, log.length], [reason, v, 2], reason);
  }
  const d = await draft(t.ws, t.editor);
  await approve(t.ws, d.id, t.editor.id);
  await d.db.from("content_item").update({ metadata: { brief: "a note for next time" } }).eq("id", d.id);
  assertEquals((await row(d.id)).status, "approved", "the brief is not part of what was approved");
} });

Deno.test({ name: "the review record cannot be changed or deleted, and reviewed content is kept", ...opts, fn: async () => {
  const t = await team(); const d = await draft(t.ws, t.owner); await approve(t.ws, d.id, t.owner.id);
  const svc = await as("service_role"), [a] = await reviews(d.id);
  for (const c of [svc, d.db]) {
    await c.from("content_approval").update({ reviewer_id: uuid() }).eq("id", a.id as string);
    await c.from("content_approval").delete().eq("id", a.id as string);
  }
  await d.db.from("content_item").delete().eq("id", d.id);
  assertEquals((await reviews(d.id))[0], a);
  assertEquals((await (await as("authenticated", t.viewer.id)).from("content_approval").select("id").eq("content_item_id", d.id)).data?.length, 1);
  assertEquals((await (await as("authenticated", (await person()).id)).from("content_approval").select("id").eq("content_item_id", d.id)).data?.length, 0);
  let refused = false; try { await sql`update public.content_approval set note = 'x' where id = ${a.id as string}`; } catch { refused = true; }
  assert(refused, "even the database owner is stopped");
  const plain = await draft(t.ws, t.owner); await plain.db.from("content_item").delete().eq("id", plain.id);
  assertEquals(await row(plain.id), undefined, "never-reviewed content can be deleted");
  await sql`delete from public.workspaces where id = ${t.ws}`;
  assertEquals((await reviews(d.id)).length, 0, "deleting the workspace still works");
} });

Deno.test({ name: "B11: versions and assets cannot be written by a browser, nor against another workspace's draft", ...opts, fn: async () => {
  const t = await team(), u = await team(); const d = await draft(t.ws, t.editor), foreign = await draft(u.ws, u.editor);
  for (const [ws, id] of [[t.ws, d.id], [t.ws, foreign.id]]) {
    assert((await d.db.from("content_item_version").insert({ workspace_id: ws, content_item_id: id, version: 1, body: "forged" })).error);
    assert((await d.db.from("content_asset").insert({ workspace_id: ws, content_item_id: id })).error);
  }
  assert((await (await as("service_role")).from("content_item_version").insert({ workspace_id: t.ws, content_item_id: foreign.id, version: 1, body: "x" })).error);
  assertEquals((await versions(foreign.id)).length, 1);
} });

Deno.test({ name: "an edit is a version by the person who made it; server fields cannot be claimed by a browser", ...opts, fn: async () => {
  const t = await team(); const d = await draft(t.ws, t.editor);
  const svc = await as("service_role");
  await svc.from("content_item").update({ body: "Lyra wrote this.", last_generation_source: "scribe_generation", metadata: { brief: "b", last_model: "m", last_task_id: uuid(), content_evidence: { signal_id: "s" }, content_artifact: { format: "text" } } }).eq("id", d.id);
  const owner = await as("authenticated", t.owner.id);
  const e = await owner.from("content_item").update({ body: "The owner's words.", last_generation_source: "scribe_generation" }).eq("id", d.id);
  assertEquals(e.error, null);
  const v = await versions(d.id);
  assertEquals(v.map((x) => [x.version, x.generation_source, x.created_by]), [[1, "manual_edit", t.editor.id], [2, "scribe_generation", t.editor.id], [3, "manual_edit", t.owner.id]]);
  assertEquals([v[2].model, (await row(d.id)).current_version_id], [null, v[2].id]);
  // B12: a page holding an old copy of metadata saves the brief and erases nothing.
  await owner.from("content_item").update({ metadata: { brief: "new brief", content_evidence: { signal_id: "forged" }, content_checks: { findings: [] } } }).eq("id", d.id);
  const m = (await row(d.id)).metadata as Row;
  assertEquals([m.brief, (m.content_evidence as Row).signal_id, "content_checks" in m, m.last_model], ["new brief", "s", false, "m"]);
  for (const patch of [{ current_version_id: v[0].id }, { created_by: t.owner.id }, { approved_by: t.owner.id }, { source_type: "signal" }, { current_asset_id: uuid() }]) {
    assert((await owner.from("content_item").update(patch as never).eq("id", d.id)).error, JSON.stringify(patch));
  }
  const forged = await draft(t.ws, t.editor, "x", { created_by: t.owner.id, metadata: { brief: "b", content_checks: { findings: [] } } });
  assertEquals([forged.data.created_by, (forged.data.metadata as Row).content_checks], [t.editor.id, undefined]);
} });

Deno.test({ name: "B14: a signal draft names a signal of its own workspace; deleting the signal keeps the draft", ...opts, fn: async () => {
  const t = await team(), u = await team();
  const signal = async (ws: string) => (await sql`insert into public.signal_events (workspace_id, signal_type, signal_category, origin, subject_type, subject_key, dedupe_key, normalized_value, occurred_at, observed_at)
    values (${ws}, 'recent_funding', 'growth', 'manual_scan', 'company', 'kestrel-test', ${uuid()}, ${sql.json({ title: "Kestrel raises" })}, now(), now()) returning id`)[0].id as string;
  const mine = await signal(t.ws), theirs = await signal(u.ws);
  const db = await as("authenticated", t.editor.id), svc = await as("service_role");
  for (const c of [db, svc]) {
    assert((await c.from("content_item").insert({ workspace_id: t.ws, title: "x", source_type: "signal" })).error, "no signal named");
    assert((await c.from("content_item").insert({ workspace_id: t.ws, title: "x", source_type: "signal", source_signal_id: theirs })).error, "another workspace's signal");
  }
  const d = await draft(t.ws, t.editor, "", { source_type: "signal", source_signal_id: mine });
  await sql`delete from public.signal_events where id = ${mine}`;
  assertEquals([(await row(d.id)).source_signal_id, (await row(d.id)).status], [null, "draft"]);
} });

Deno.test({ name: "end to end: the review service checks the stored text and records the approval", ...opts, fn: async () => {
  const t = await team({ company: { name: "Northwind" }, positioning: { avoid_positioning: ["replacing your team"] } });
  const svc = await as("service_role");
  const go = (id: string, versionId: unknown, acknowledged: string[] = []) => reviewContent(svc as never, { id: t.owner.id, role: "owner" }, { action: "approve", workspaceId: t.ws, itemId: id, versionId: versionId as string, acknowledged });
  const bad = await draft(t.ws, t.owner, "73% of teams lose deals at the handoff.");
  assertEquals((await go(bad.id, (await row(bad.id)).current_version_id)).body.error, "blocked");
  assertEquals((await row(bad.id)).status, "draft");
  const good = await draft(t.ws, t.owner);
  let r = await go(good.id, (await row(good.id)).current_version_id);
  if (r.body.error === "needs_acknowledgement") r = await go(good.id, (await row(good.id)).current_version_id, r.body.unacknowledged as string[]);
  assertEquals(r.status, 200, JSON.stringify(r.body));
  assertEquals((await row(good.id)).status, "approved");
  assertEquals((await reviews(good.id)).length, 1);
} });

Deno.test({ name: "two people approving at once leave one approval", ...opts, fn: async () => {
  const t = await team(); const d = await draft(t.ws, t.editor);
  const [a, b] = await Promise.all([args(t.ws, d.id, t.owner.id), args(t.ws, d.id, t.editor.id)]);
  const svc = await as("service_role");
  const out = (await Promise.all([a, b].map((x) => svc.rpc("approve_content_version", x)))).map((x) => x.data?.outcome).sort();
  assertEquals(out, ["already_approved", "approved"]);
  assertEquals((await reviews(d.id)).length, 1);
} });

Deno.test({ name: "zz the migration can be applied twice, rolled back with the record kept, and applied again", ...opts, fn: async () => {
  const up = await Deno.readTextFile(new URL("../../supabase/migrations-held/20261229120000_content_approval_integrity.sql", import.meta.url));
  const down = await Deno.readTextFile(new URL("../../supabase/migrations-held/rollback/20261229120000_content_approval_integrity.down.sql", import.meta.url));
  const t = await team(); const d = await draft(t.ws, t.owner); await approve(t.ws, d.id, t.owner.id);
  await sql.unsafe(up);
  await sql.unsafe(down.replace(/^(?:begin|commit);$/gm, "")); // one connection pool: the statements run as one batch anyway
  assertEquals([(await reviews(d.id)).length, (await row(d.id)).status], [1, "approved"]);
  const viewer = await as("authenticated", t.viewer.id);
  assertEquals((await viewer.from("content_item").update({ body: "old rules" }).eq("id", d.id).select("id")).data?.length, 1, "the earlier behaviour is back");
  assertEquals((await versions(d.id)).length, 2, "versions are still written");
  await sql.unsafe(up);
  assertEquals((await viewer.from("content_item").update({ body: "again" }).eq("id", d.id).select("id")).data?.length ?? 0, 0);
  await sql`notify pgrst, 'reload schema'`;
} });

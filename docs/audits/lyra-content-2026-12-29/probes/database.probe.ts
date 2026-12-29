/* eslint-disable */
import { as, opts, sql, team, uuid } from "../../../../tests/db-contract/lib/brainMemory.ts";
const log = (k: string, v: unknown) => console.log(`DBPROBE ${k}: ${JSON.stringify(v)}`);
Deno.test({ name: "audit probes", ...opts, fn: async () => {
  const A = await team(); const B = await team();
  const ed = await as("authenticated", A.editor.id), vw = await as("authenticated", A.viewer.id), other = await as("authenticated", B.owner.id);
  const ins = await ed.from("content_item").insert({ workspace_id: A.ws, title: "t", body: "generated", format: "linkedin_post", source: "content_surface", source_type: "idea", metadata: { content_strategy: { angle: "a" } } }).select("*").single();
  log("editor insert", ins.error?.message ?? "ok"); const id = ins.data?.id;
  const v = await vw.from("content_item").update({ status: "approved" }).eq("id", id).select("status, created_by, updated_at"); log("viewer approves", v.error?.message ?? v.data);
  const v2 = await vw.from("content_item").update({ body: "viewer rewrite" }).eq("id", id).select("status, body"); log("viewer edits approved copy", v2.error?.message ?? v2.data);
  const e2 = await ed.from("content_item").update({ body: "hand edit after approval", last_generation_source: "manual_edit" }).eq("id", id).select("status, body, current_version_id"); log("editor edits approved", e2.error?.message ?? e2.data);
  const o = await other.from("content_item").select("id").eq("id", id); log("other workspace reads", o.data);
  const o2 = await other.from("content_item").update({ body: "x" }).eq("id", id).select("id"); log("other workspace updates", o2.error?.message ?? o2.data);
  const o3 = await other.from("content_item_version").select("id").eq("content_item_id", id); log("other workspace reads versions", o3.data);
  const forged = await vw.from("content_item_version").insert({ content_item_id: id, workspace_id: A.ws, version: 1, body: "forged history", generation_source: "scribe_generation", model: "fake" }).select("version, body, model"); log("viewer forges a version", forged.error?.message ?? forged.data);
  const cross = await other.from("content_item_version").insert({ content_item_id: id, workspace_id: B.ws, version: 1, body: "from another workspace" }).select("version, workspace_id"); log("other workspace attaches version to A item", cross.error?.message ?? cross.data);
  const [cols] = await sql`select string_agg(column_name, ',' order by ordinal_position) c from information_schema.columns where table_schema='public' and table_name='content_item'`; log("columns", cols.c);
  const sg = uuid(); await sql`select 1`; void sg;
  const fk = await sql`select tgname from pg_trigger where tgrelid='public.content_item'::regclass and not tgisinternal`; log("triggers", fk.map((r: any) => r.tgname));
  const pub = await sql`select count(*)::int n from pg_publication_tables where tablename='content_item'`; log("realtime", pub[0].n);
  const od = await sql`select policyname, cmd, qual, with_check from pg_policies where tablename='outreach_drafts'`; log("outreach policies", od);
  const nosrc = await ed.from("content_item").insert({ workspace_id: A.ws, title: "s", body: "", format: "linkedin_post", source_type: "signal" }).select("id"); log("signal source without id", nosrc.error?.message ?? "ACCEPTED");
  const d = await vw.from("content_item").delete().eq("id", id).select("id"); log("viewer deletes", d.error?.message ?? d.data);
  const left = await sql`select count(*)::int n from public.content_item_version where content_item_id=${id}`; log("versions left after viewer delete", left[0].n);
}});

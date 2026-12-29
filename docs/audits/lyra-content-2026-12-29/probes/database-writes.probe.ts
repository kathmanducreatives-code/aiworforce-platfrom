/* eslint-disable */
import { as, opts, team } from "../../../../tests/db-contract/lib/brainMemory.ts";
const log = (k: string, v: unknown) => console.log(`DBPROBE ${k}: ${JSON.stringify(v)}`);
Deno.test({ name: "audit probes 2", ...opts, fn: async () => {
  const A = await team(); const B = await team();
  const ed = await as("authenticated", A.editor.id), vw = await as("authenticated", A.viewer.id), other = await as("authenticated", B.owner.id), svc = await as("service_role");
  const mk = async () => (await ed.from("content_item").insert({ workspace_id: A.ws, title: "t", body: "", format: "linkedin_post", source_type: "idea" }).select("id").single()).data!.id;
  const id = await mk();
  const c = await other.from("content_item_version").insert({ content_item_id: id, workspace_id: B.ws, version: 1, body: "from B" }).select("version"); log("B attaches a version to A's empty draft", c.error?.message ?? c.data);
  const e = await ed.from("content_item").update({ body: "A's own edit" }).eq("id", id).select("body"); log("A then edits that draft", e.error?.message ?? e.data);
  const s = await svc.from("content_item").update({ body: "generated" }).eq("id", id).select("body"); log("service then fills it", s.error?.message ?? s.data);
  const id2 = await mk();
  const as1 = await vw.from("content_asset").insert({ workspace_id: A.ws, content_item_id: id2, status: "ready", storage_path: `${A.ws}/x.png`, model: "fake" }).select("id,status"); log("viewer inserts a ready asset", as1.error?.message ?? as1.data);
  // lost update: a page save based on an old metadata read overwrites what the writer stored in between
  const { data: before } = await ed.from("content_item").select("metadata").eq("id", id2).single();
  await svc.from("content_item").update({ body: "gen", metadata: { ...(before!.metadata as object), content_strategy: { angle: "new" } } }).eq("id", id2);
  await ed.from("content_item").update({ metadata: { ...(before!.metadata as object), brief: "saved" } }).eq("id", id2);
  const { data: after } = await ed.from("content_item").select("metadata").eq("id", id2).single(); log("metadata after interleaved writes", after!.metadata);
}});

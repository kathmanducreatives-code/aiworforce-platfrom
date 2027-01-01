// ONE IMAGE FOR ONE DRAFT, on real Postgres, PostgREST and row security. The picture is scripted: nothing is bought.
// contentImageGate.test.ts holds the rules; this proves that the real tables accept the reservation and the cost record,
// and that a new image ends an approval of the exact version that was approved.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { sql, uuid } from "./lib/harness.ts";
import { as, opts, team } from "./lib/brainMemory.ts";
import { serveContentImage } from "../../supabase/functions/_shared/contentImageGate.ts";

type Row = Record<string, unknown>;
const ENV: Record<string, string> = { SUPABASE_SERVICE_ROLE_KEY: "service", OPENAI_IMAGE_MODEL: "gpt-image-2.6-flare", MODEL_SPEND_ENFORCEMENT: "enforce", MODEL_SPEND_CEILING_USD: "1", MODEL_SPEND_PERIOD_DAYS: "1" };
const item = async (id: string) => (await sql`select * from public.content_item where id = ${id}`)[0] as Row;
const assets = async (id: string) => await sql`select * from public.content_asset where content_item_id = ${id} order by created_at` as unknown as Row[];

async function setup() {
  const t = await team(), db = await as("authenticated", t.editor.id), svc = await as("service_role");
  const { data, error } = await db.from("content_item").insert({ workspace_id: t.ws, title: "Handoffs", body: "Name one owner for each handoff." }).select("id").single();
  assertEquals(error, null, JSON.stringify(error));
  const id = (data as Row).id as string;
  const ask = async (during: () => Promise<unknown> = () => Promise.resolve(), request = uuid(), user: string = t.editor.id) => {
    const r = await serveContentImage(new Request("https://x", { method: "POST", headers: { Authorization: "Bearer person" }, body: JSON.stringify({ workspace_id: t.ws, content_item_id: id, request_id: request }) }), {
      env: (k) => ENV[k], userId: () => Promise.resolve(user), brain: () => Promise.resolve(null),
      admin: () => ({ from: (x: string) => svc.from(x), storage: { from: () => ({ upload: () => Promise.resolve({ error: null }) }) } }) as never,
      provider: () => ({ name: "openai", generate: async (_r: unknown, x: { onImageCall?: (t: unknown) => void }) => {
        await during();
        x.onImageCall?.({ provider: "openai", model: "gpt-image-2.6-flare", size: "1024x1024", usage: { input_tokens: 100, output_tokens: 1000, input_text_tokens: 100, input_image_tokens: 0 }, estimated_cost_usd: 0.03, latency_ms: 5, failure_code: null });
        return { ok: true, bytes: new Uint8Array([1]), contentType: "image/png", width: 1024, height: 1024, provider: "openai", model: "gpt-image-2.6-flare", charge: "metered" };
      } }) as never,
    });
    return { status: r.status, body: await r.json() as Row };
  };
  const approve = async () => {
    const [r] = await sql`select current_version_id, updated_at::text u from public.content_item where id = ${id}`;
    const { data } = await svc.rpc("approve_content_version", { p_workspace_id: t.ws, p_content_item_id: id, p_version_id: r.current_version_id, p_reviewer: t.editor.id, p_seen_at: r.u, p_findings: [], p_acknowledged: [], p_checks_version: "t" });
    assertEquals((data as Row).outcome, "approved");
  };
  return { ...t, id, db, svc, ask, approve };
}

Deno.test({ name: "the real tables take the reservation, the finished image and its cost, once per request", ...opts, fn: async () => {
  const s = await setup(), request = uuid(), first = await s.ask(undefined, request), again = await s.ask(undefined, request);
  assertEquals([first.status, first.body.attached, again.body.replayed], [201, true, true], JSON.stringify(first.body));
  const [a, ...more] = await assets(s.id), spent = await sql`select estimated_cost_usd::float c from public.lead_model_calls where workspace_id = ${s.ws}`;
  assertEquals([more.length, a.status, (a.metadata as Row).spend, (await item(s.id)).current_asset_id], [0, "ready", "recorded", request]);
  assertEquals(spent.map((x) => x.c), [0.03], "the spending limit sees it");
} });

Deno.test({ name: "a new image ends the approval and the review record says why", ...opts, fn: async () => {
  const s = await setup(); await s.approve();
  assertEquals((await s.ask()).body.attached, true);
  const r = await item(s.id), log = await sql`select decision, reason from public.content_approval where content_item_id = ${s.id} order by created_at`;
  assertEquals([r.status, r.approved_version_id], ["draft", null]);
  assertEquals(log.map((x) => [x.decision, x.reason]).at(-1), ["withdrawn", "image_changed"]);
} });

Deno.test({ name: "a draft edited or approved while the image was made keeps the person's decision", ...opts, fn: async () => {
  const edited = await setup();
  const a = await edited.ask(() => edited.db.from("content_item").update({ body: "Other words." }).eq("id", edited.id) as never);
  assertEquals([a.body.attached, (await item(edited.id)).current_asset_id], [false, null]);
  const approved = await setup(), b = await approved.ask(() => approved.approve());
  const r = await item(approved.id);
  assertEquals([b.body.attached, r.status, r.current_asset_id], [false, "approved", null]);
  assert(r.approved_version_id);
} });

Deno.test({ name: "a viewer and another team buy nothing", ...opts, fn: async () => {
  const s = await setup(), other = await team();
  assertEquals([(await s.ask(undefined, uuid(), s.viewer.id)).status, (await s.ask(undefined, uuid(), other.owner.id)).status], [403, 403]);
  assertEquals((await assets(s.id)).length, 0);
} });

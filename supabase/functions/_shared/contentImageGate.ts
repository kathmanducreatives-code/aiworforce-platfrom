// ONE IMAGE FOR ONE DRAFT: who may ask, what it may cost, and what happens when it goes wrong.
//
// Text and image are separate costs and separate decisions: a new picture never rewrites the copy, and failing to
// make one never harms it. The browser asks for "an image for this draft"; the key, the model and the price stay here.
//
//   asked      membership and a role that may spend; the draft belongs to the workspace, is not archived, has text,
//              and is the version the person was looking at
//   reserved   a pending asset row carries the most the image may cost. Room under the workspace ceiling is counted
//              with every open reservation, so several requests at once cannot pass it together
//   one try    the request id is the asset's primary key: sent twice, it makes one picture and is charged once.
//              A draft has one image in progress at a time
//   made       a time limit, and a second attempt only when the provider turned the first one away (imageProvider.ts)
//   settled    the reservation ends when the real cost is in the ledger, or nothing was charged. A timeout proves
//              neither, so its reservation stays for the rest of the period
//   attached   only if the draft is still the one it was drawn for. An approved draft becomes a draft again: an
//              approval covers the words and the picture it was given for

import { createLedgerWriter, recordModelCall, type LedgerDb } from "./executionLedger.ts";
import { type ImageCallTelemetry, type ImageGenerationProvider, imageTelemetryToModelTelemetry } from "./imageProvider.ts";
import { type ImageModelProblem, isImageSize, resolveImageModel } from "./imageModels.ts";
import { brandVisualFrom } from "./brandVisual.ts";
import { buildVisualPrompt } from "./contentVisualBrief.ts";
import { authorizeModelSpend, MODEL_SPEND_REFUSED, resolveCeiling, resolveSpendEnforcement, type SpendDb, spendRefusalMessage } from "./modelSpendCeiling.ts";
import { canRunPaidOperation, paidRoleRefusal } from "./paidOperationRole.ts";

export const IMAGE_BUCKET = "content-assets";
/** Below the hosted request limit, so the answer and the bookkeeping still fit after it. */
export const IMAGE_BUDGET_MS = 120_000;
/** After this a pending row belongs to a run that died. It no longer blocks the draft; its reservation stays. */
export const PENDING_MS = 10 * 60_000;
const MAX_ROWS = 1000;

const MODEL_TEXT: Record<ImageModelProblem, string> = {
  not_chosen: "No image model has been chosen yet.",
  unknown_model: "The chosen image model is not one Agentory supports.",
  retired: "The chosen image model has been shut down by its provider.",
  no_price: "The chosen image model has no known price.",
  bad_quality: "The image quality setting is not valid.",
  bad_reserve: "The image cost limit is not valid.",
};
const NOTHING = "Nothing was made or charged.";

// deno-lint-ignore no-explicit-any
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = { from(table: string): any; storage: { from(bucket: string): { upload(path: string, bytes: Uint8Array, o: Record<string, unknown>): PromiseLike<{ error: { message: string } | null }> } } };
export interface ContentImageDeps {
  env: (k: string) => string | undefined;
  admin: () => Db;
  /** The person behind a browser session, or null. */
  userId: (authorization: string) => Promise<string | null>;
  provider: () => ImageGenerationProvider;
  /** The effective Company Brain profile; null when the workspace has none. Throws when it cannot be read. */
  brain: (db: Db, workspaceId: string) => Promise<unknown>;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const id = (v: unknown): string | null => (typeof v === "string" && UUID.test(v) ? v.toLowerCase() : null);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const no = (status: number, error: string, detail: string, extra: Record<string, unknown> = {}) => json({ error, detail, ...extra }, status);

interface Asset { id: string; workspace_id: string; content_item_id: string; status: string; storage_path: string | null; provider: string | null; model: string | null; width: number | null; height: number | null; created_at: string; metadata: unknown }

/** What open and unresolved images may still cost. Null when it cannot be read in full. */
async function reservedUsd(db: Db, workspaceId: string, since: string): Promise<number | null> {
  const { data, error } = await db.from("content_asset").select("id, metadata").eq("workspace_id", workspaceId).gte("created_at", since).limit(MAX_ROWS);
  if (error || !Array.isArray(data) || data.length >= MAX_ROWS) return null;
  return data.reduce((sum: number, a: { metadata: unknown }) => {
    const m = obj(a.metadata), usd = Number(m.reserved_usd);
    return (m.spend === "reserved" || m.spend === "uncertain") && Number.isFinite(usd) ? sum + usd : sum;
  }, 0);
}

export async function serveContentImage(req: Request, d: ContentImageDeps): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return no(405, "method_not_allowed", "Use POST.");
  const serviceKey = d.env("SUPABASE_SERVICE_ROLE_KEY"), now = () => (d.now ?? Date.now)();
  if (!serviceKey) return json({ error: "server_misconfigured" }, 500);

  let b: Record<string, unknown>;
  try { b = obj(await req.json()); } catch { return json({ error: "invalid_json" }, 400); }
  const workspaceId = id(b.workspace_id), itemId = id(b.content_item_id);
  if (!workspaceId || !itemId) return json({ error: "missing_required_fields" }, 400);
  const size = b.size === undefined || b.size === null ? "1024x1024" : b.size;
  if (!isImageSize(size)) return no(400, "unsupported_size", `This image shape is not supported. ${NOTHING}`);
  const requestId = b.request_id === undefined || b.request_id === null ? crypto.randomUUID() : id(b.request_id);
  if (!requestId) return json({ error: "invalid_request_id" }, 400);

  // ── who is asking ─────────────────────────────────────────────────────────
  // The service role bypasses row security, so a browser caller proves membership of the workspace it names. A server
  // caller holds the service key and has checked the person already.
  const authorization = req.headers.get("Authorization") ?? "", bearer = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
  if (!bearer) return json({ error: "Unauthorized" }, 401);
  const db = d.admin();
  let userId: string | null = null;
  if (bearer !== serviceKey) {
    try { userId = await d.userId(authorization); } catch { /* not signed in */ }
    if (!userId) return json({ error: "Unauthorized" }, 401);
    const { data: member, error } = await db.from("workspace_members").select("workspace_id, role").eq("workspace_id", workspaceId).eq("user_id", userId).maybeSingle();
    if (error) return no(503, "unavailable", `Your access could not be checked just now. ${NOTHING}`);
    if (!member) return json({ error: "forbidden" }, 403);
    if (!canRunPaidOperation(member.role)) return json(paidRoleRefusal(member.role), 403);
  }

  // ── is there a model, a limit and a draft ─────────────────────────────────
  const model = resolveImageModel(d.env, new Date(now()));
  if (!model.ok) {
    console.warn("[content-image] model not usable", { problem: model.problem, model: model.model });
    return no(503, "image_model_not_ready", `${MODEL_TEXT[model.problem]} ${NOTHING}`, { reason: model.problem });
  }
  const provider = d.provider();
  // A ceiling that only watches does not limit, and this is the dearest single call Content makes.
  if (resolveSpendEnforcement(d.env) !== "enforce") return no(503, "spend_limit_not_enforced", `Images need an enforced AI spending limit, and this one only reports. ${NOTHING}`);

  const { data: item, error: itemError } = await db.from("content_item")
    .select("id, title, body, format, status, current_version_id, metadata").eq("id", itemId).eq("workspace_id", workspaceId).maybeSingle();
  if (itemError) return no(503, "unavailable", `The draft could not be read just now. ${NOTHING}`);
  if (!item) return no(404, "content_item_not_found", `This draft was not found. ${NOTHING}`);
  if (item.status === "archived") return no(409, "draft_archived", `This draft is archived. Restore it first. ${NOTHING}`);
  if (!String(item.body ?? "").trim()) return no(409, "no_draft_to_illustrate", `Write the post first. ${NOTHING}`);
  const version: string | null = item.current_version_id ?? null;
  if (b.base_version_id !== undefined && (b.base_version_id ?? null) !== version) return no(409, "draft_changed", `This draft changed since you opened it. Reload it and try again. ${NOTHING}`);

  const meta = obj(item.metadata);
  let brand = null;
  if (obj(meta.brief_input).useCompanyBrain !== false) {
    try { const profile = await d.brain(db, workspaceId); brand = profile ? brandVisualFrom(profile) : null; }
    catch { return no(503, "brain_unavailable", `Your Company Brain could not be read just now. ${NOTHING}`); }
  }
  const prompt = buildVisualPrompt({
    format: item.format, title: item.title, body: item.body, brand,
    visualBrief: typeof meta.visual_brief === "string" ? meta.visual_brief : null,
  });

  // ── room under the ceiling, counting what is already promised ─────────────
  const ceiling = resolveCeiling(d.env), need = model.choice.reserve_usd, since = new Date(now() - ceiling.period_days * 86_400_000).toISOString();
  const room = async (mine: number): Promise<Response | null> => {
    const spend = await authorizeModelSpend({ db: db as unknown as SpendDb, workspace_id: workspaceId, mode: "enforce", ...ceiling, now: now() });
    if (!spend.allowed) return no(429, MODEL_SPEND_REFUSED, spendRefusalMessage(spend), { reason: spend.reason });
    const held = await reservedUsd(db, workspaceId, since);
    if (held === null) return no(503, "unavailable", `The spending limit could not be checked just now. ${NOTHING}`);
    return spend.spent_usd + held + mine > spend.ceiling_usd
      ? no(429, MODEL_SPEND_REFUSED, `There is not enough left under this workspace's AI spending limit for one image. ${NOTHING}`, { reason: "no_room" }) : null;
  };

  const replay = async (): Promise<Response | null> => {
    const { data: old, error } = await db.from("content_asset").select("id, workspace_id, content_item_id, status, storage_path, provider, model, width, height, created_at, metadata").eq("id", requestId).maybeSingle();
    if (error) return no(503, "unavailable", `This request could not be checked just now. ${NOTHING}`);
    if (!old) return null;
    const a = old as Asset;
    // Somebody else's id: say nothing about what it is.
    if (a.workspace_id !== workspaceId || a.content_item_id !== itemId) return no(409, "invalid_request_id", `Please try again. ${NOTHING}`);
    if (a.status === "ready") return json({ ok: true, replayed: true, asset_id: a.id, storage_path: a.storage_path, provider: a.provider, model: a.model, width: a.width, height: a.height });
    if (a.status === "pending") return no(409, "already_started", "This image was already requested and has not finished. Nothing more was charged.", { asset_id: a.id });
    return no(409, "already_failed", "This request already failed. Ask for a new image to try again. Nothing more was charged.", { asset_id: a.id });
  };

  const before = await replay() ?? await room(need);
  if (before) return before;

  // ── the reservation: a row before any spend ───────────────────────────────
  const assetId = requestId, facts = { reserved_usd: need, quality: model.choice.quality, size };
  const { error: createErr } = await db.from("content_asset").insert({
    id: assetId, workspace_id: workspaceId, content_item_id: itemId, content_version_id: version, asset_type: "image", status: "pending",
    generation_source: "scribe_visual", generation_prompt: prompt, model: model.choice.model, provider: provider.name, created_by: userId,
    created_at: new Date(now()).toISOString(), metadata: { ...facts, spend: "reserved" },
  });
  if (createErr) {
    if (createErr.code === "23505") return await replay() ?? no(503, "unavailable", `Please try again. ${NOTHING}`);
    return no(500, "asset_create_failed", `The image could not be started. ${NOTHING}`);
  }
  const withdraw = async (answer: Response) => { await db.from("content_asset").delete().eq("id", assetId).eq("status", "pending"); return answer; };

  // Looked at again with this row in place. Two requests at the same moment each see the other, so both may stop, but
  // both can never go on.
  const { data: open, error: openErr } = await db.from("content_asset").select("id").eq("content_item_id", itemId).eq("status", "pending")
    .neq("id", assetId).gte("created_at", new Date(now() - PENDING_MS).toISOString()).limit(1);
  if (openErr) return await withdraw(no(503, "unavailable", `The draft could not be checked just now. ${NOTHING}`));
  if (open?.length) return await withdraw(no(409, "already_generating", "An image for this draft is already being made. Nothing more was charged."));
  const full = await room(0);
  if (full) return await withdraw(full);

  // ── the picture ───────────────────────────────────────────────────────────
  const calls: ImageCallTelemetry[] = [];
  const result = await provider.generate(
    { prompt, workspaceId, size, choice: model.choice, deadline: now() + IMAGE_BUDGET_MS },
    { onImageCall: (t) => { calls.push(t); }, readEnv: d.env, ...(d.sleep ? { sleep: d.sleep } : {}) },
  );

  // ── the cost, success or failure ──────────────────────────────────────────
  const ledger = createLedgerWriter(db as unknown as LedgerDb), key = `content_image:${assetId}`;
  for (const [n, c] of calls.entries()) {
    await recordModelCall(ledger, {
      workspace_id: workspaceId, task_id: null, telemetry: imageTelemetryToModelTelemetry(c),
      ok: result.ok && n === calls.length - 1, failure_code: c.failure_code, provider_id: c.provider, logical_call_key: key,
      request_input: { operation: "content_image", model: c.model, size: c.size, quality: model.choice.quality },
    });
  }
  const last = calls.at(-1);
  let spend: "recorded" | "none" | "uncertain" = result.charge === "none" ? "none" : "uncertain";
  if (last?.estimated_cost_usd != null) {
    // The writer never throws, so the row is looked for: a cost nobody recorded keeps its reservation.
    const { data } = await db.from("lead_execution_calls").select("id").eq("workspace_id", workspaceId).eq("logical_call_key", key).limit(calls.length);
    if ((data ?? []).length === calls.length) spend = "recorded";
    if (last.estimated_cost_usd > need) console.warn("[content-image] reserve_exceeded", { asset_id: assetId, reserved: need, cost: last.estimated_cost_usd });
  }

  const fail = async (reason: string, status: number, error: string, detail: string) => {
    await db.from("content_asset").update({ status: "failed", failure_reason: reason.slice(0, 300), metadata: { ...facts, spend } }).eq("id", assetId);
    return no(status, error, detail, { asset_id: assetId });
  };
  const money = spend === "none" ? "Nothing was charged." : spend === "recorded" ? "The attempt was charged." : "It may have been charged, so its cost stays reserved.";
  if (!result.ok || !result.bytes) return await fail(result.error ?? "unknown", result.errorCode === "timeout" ? 504 : 502, "image_generation_failed", `${result.error ?? "The image could not be made."} ${money}`);

  // ── the file, one per asset, in the workspace's own folder ────────────────
  const path = `${workspaceId}/${itemId}/${assetId}.png`;
  const put = () => db.storage.from(IMAGE_BUCKET).upload(path, result.bytes!, { contentType: result.contentType, upsert: false });
  let stored = await put();
  // The picture is paid for, and storing it again is free. If the first try did land, the second says it exists.
  if (stored.error) { stored = await put(); if (stored.error && /already exists|duplicate/i.test(stored.error.message)) stored = { error: null }; }
  if (stored.error) return await fail(`storage: ${stored.error.message}`, 500, "asset_store_failed", `The image was made but could not be saved. ${money}`);

  const { error: readyErr } = await db.from("content_asset").update({
    status: "ready", storage_path: path, provider: result.provider, model: result.model, width: result.width, height: result.height, metadata: { ...facts, spend },
  }).eq("id", assetId);
  if (readyErr) return await fail("finalize", 500, "asset_finalize_failed", `The image was made but could not be saved. ${money}`);

  // ── onto the draft, if it is still the same draft ─────────────────────────
  // Somebody may have edited, approved or archived it meanwhile. Their decision stands, and the image waits in history.
  let move = db.from("content_item").update({ current_asset_id: assetId, ...(item.status === "approved" ? { status: "draft" } : {}) })
    .eq("id", itemId).eq("workspace_id", workspaceId).eq("status", item.status);
  move = version === null ? move.is("current_version_id", null) : move.eq("current_version_id", version);
  const { data: moved } = await move.select("id");
  const attached = (moved ?? []).length === 1;

  return json({
    ok: true, asset_id: assetId, storage_path: path, provider: result.provider, model: result.model, width: result.width, height: result.height, attached,
    ...(attached ? {} : { note: "The draft changed while the image was being made, so it was not put on the draft. It is kept in the draft's image history." }),
  }, 201);
}

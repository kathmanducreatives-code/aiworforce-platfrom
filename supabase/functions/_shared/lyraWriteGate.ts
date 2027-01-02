// WHO MAY MAKE LYRA WRITE, WHAT EXACTLY RUNS, AND HOW OFTEN.
//
// run-agent runs every agent: sourcing, scraping, scoring, outreach, writing. Hosting it to try LYRA would open
// all of that. This gate admits ONE thing, a draft written into an existing content item, and builds the request
// run-agent receives itself, so no field a caller adds can reach it.
//
// Everything is decided before a task row or a model call exists. A check that cannot be made refuses.
//
//   LYRA_WRITE_WORKSPACES          workspaces that may write here. Unset or empty: nobody.
//   LYRA_WRITE_MAX_RUNS_PER_DAY    per workspace, last 24 hours. Default 20.
//   MODEL_SPEND_*                  the existing ceiling. It must be enforcing, and have room for one more call.

import { canRunPaidOperation } from "./paidOperationRole.ts";
import { authorizeModelSpend, resolveCeiling, resolveSpendEnforcement, type SpendDb } from "./modelSpendCeiling.ts";

export const LYRA_WRITE_VERSION = "lyra-write-v1" as const;
export const DEFAULT_RUNS_PER_DAY = 20;
/** Room one run must find under the ceiling: 40,000 prompt characters read as tokens, plus a full reply, on the declared model. */
export const RUN_HEADROOM_USD = 0.05;
export const MAX_INSTRUCTION_CHARS = 12_000;
/** Longer than a hosted function may live, so a run that died frees its draft by itself. */
export const CLAIM_MS = 7 * 60_000;

export const LYRA_WRITE_TEXT = {
  not_enabled: "Writing with Lyra is not switched on for this workspace. Nothing was written or charged.",
  signed_out: "Sign in again to write with Lyra.",
  not_found: "This draft was not found. Nothing was written or charged.",
  forbidden: "Only an owner, admin or editor can have content written. Nothing was written or charged.",
  bad_request: "This request is not a single draft for Lyra. Nothing was written or charged.",
  already_started: "This request was already sent. Open the draft to see the result. Nothing more was charged.",
  already_writing: "Lyra is already writing this draft. Wait for it to finish. Nothing more was charged.",
  draft_changed: "This draft changed since you opened it. Reload it and try again. Nothing was written or charged.",
  daily_limit: "This workspace has reached today's limit for Lyra drafts. Nothing was written or charged.",
  spend_limit: "This workspace has reached its limit for AI spending. Nothing was written or charged.",
  unavailable: "Lyra could not check this request just now, so nothing was written or charged. Please try again.",
} as const;
export type LyraWriteRefusal = keyof typeof LYRA_WRITE_TEXT;
const STATUS: Record<LyraWriteRefusal, number> = {
  not_enabled: 403, signed_out: 401, not_found: 404, forbidden: 403, bad_request: 400, already_started: 409, already_writing: 409,
  draft_changed: 409, daily_limit: 429, spend_limit: 429, unavailable: 503,
};

// deno-lint-ignore no-explicit-any
type Db = { from(table: string): any }; // eslint-disable-line @typescript-eslint/no-explicit-any -- untyped Supabase client surface (as the deno-lint-ignore says)
export interface LyraWriteDeps {
  env: (k: string) => string | undefined;
  admin: () => Db;
  userId: (authorization: string) => Promise<string | null>;
  run: (req: Request) => Promise<Response>;
  now?: () => number;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const id = (v: unknown): string | null => (typeof v === "string" && UUID.test(v) ? v.toLowerCase() : null);
const text = (v: unknown, max: number): string | null => (typeof v === "string" && v.trim() ? v.slice(0, max) : null);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});

export interface LyraWriteRequest {
  workspace_id: string; plan_id: string; content_item_id: string; instruction: string;
  /** Exactly what run-agent is given. Built from known fields; never the caller's object. */
  content_loop: Record<string, unknown>;
}

export function parseLyraWrite(raw: unknown): LyraWriteRequest | null {
  const b = obj(raw), loop = obj(obj(b.tool_input).content_loop);
  const workspace_id = id(b.workspace_id), plan_id = id(b.plan_id), content_item_id = id(loop.content_item_id);
  const instruction = typeof b.instruction === "string" && b.instruction.trim() && b.instruction.length <= MAX_INSTRUCTION_CHARS ? b.instruction : null;
  const base = loop.base_version_id;
  // The version on screen is required here: without it, an edit made meanwhile would be written over.
  if (!workspace_id || !plan_id || !content_item_id || !instruction || b.step_index !== 0 || b.agent_slug !== "scribe") return null;
  if (!(base === null || id(base))) return null;
  return {
    workspace_id, plan_id, content_item_id, instruction,
    content_loop: {
      source: "content_surface", content_item_id, base_version_id: base === null ? null : id(base),
      subtype: loop.subtype === "linkedin_comment" ? "linkedin_comment" : "linkedin_post",
      topic: text(loop.topic, 300), revision: text(loop.revision, 2000), content_format: text(loop.content_format, 40),
      regenerate: loop.regenerate === true, use_company_brain: loop.use_company_brain !== false, related_signal_ids: [],
    },
  };
}

export const workspacesAllowed = (raw: string | undefined): Set<string> =>
  new Set(String(raw ?? "").split(",").map((w) => id(w.trim())).filter((w): w is string => !!w));

export function runsPerDay(raw: string | undefined): number {
  if (raw === undefined || raw.trim() === "") return DEFAULT_RUNS_PER_DAY;
  const n = Number(raw);
  // A mistyped limit stops writing rather than removing the limit.
  return Number.isInteger(n) && n >= 0 ? n : 0;
}

type Admitted = { ok: true; release: () => Promise<void> };
type Refused = { ok: false; code: LyraWriteRefusal; detail?: string };
const no = (code: LyraWriteRefusal, detail?: string): Refused => ({ ok: false, code, detail });

export async function admitLyraWrite(db: Db, userId: string, r: LyraWriteRequest, env: LyraWriteDeps["env"], now: number): Promise<Admitted | Refused> {
  if (!workspacesAllowed(env("LYRA_WRITE_WORKSPACES")).has(r.workspace_id)) return no("not_enabled");

  const member = await db.from("workspace_members").select("role").eq("workspace_id", r.workspace_id).eq("user_id", userId).maybeSingle();
  if (member.error) return no("unavailable", "membership");
  if (!member.data) return no("not_found");
  if (!canRunPaidOperation(member.data.role)) return no("forbidden");

  // ONE STEP, AND IT IS THIS DRAFT. run-agent hands a finished step on to the plan's next one, so a second step
  // would be a way to start another agent.
  const plan = await db.from("task_plans").select("id, steps").eq("id", r.plan_id).eq("workspace_id", r.workspace_id).maybeSingle();
  if (plan.error) return no("unavailable", "plan");
  const steps = Array.isArray(plan.data?.steps) ? plan.data.steps : [], step = obj(steps[0]);
  if (!plan.data || steps.length !== 1 || step.agent_slug !== "scribe" || step.tool_needed) return no("bad_request", "plan");
  if (id(obj(step.metadata).content_item_id) !== r.content_item_id) return no("bad_request", "plan names another draft");

  const used = await db.from("tasks").select("id").eq("plan_id", r.plan_id).limit(1);
  if (used.error) return no("unavailable", "tasks");
  if ((used.data ?? []).length) return no("already_started");

  // THE CEILING HAS TO BE A CEILING HERE. `observe` lets everything through, and this door exists to limit.
  if (resolveSpendEnforcement(env) !== "enforce") return no("unavailable", "spend ceiling is not enforced");
  const c = resolveCeiling(env);
  const spend = await authorizeModelSpend({ db: db as unknown as SpendDb, workspace_id: r.workspace_id, mode: "enforce", ...c, now });
  if (!spend.allowed && spend.reason !== "over_ceiling") return no("unavailable", spend.reason);
  if (!spend.allowed || spend.spent_usd + RUN_HEADROOM_USD > spend.ceiling_usd) return no("spend_limit");

  const cap = runsPerDay(env("LYRA_WRITE_MAX_RUNS_PER_DAY"));
  const today = await db.from("tasks").select("id").eq("workspace_id", r.workspace_id).eq("agent_slug", "scribe")
    .gte("created_at", new Date(now - 86_400_000).toISOString()).limit(cap + 1);
  if (today.error) return no("unavailable", "tasks today");
  if ((today.data ?? []).length >= cap) return no("daily_limit");

  return await claimDraft(db, r, now);
}

/**
 * ONE RUN PER DRAFT AT A TIME. Two tabs or a second click used to buy two replies and keep one. The claim is a
 * conditional update on the row's own `updated_at`, so of two simultaneous requests the database lets one through.
 */
async function claimDraft(db: Db, r: LyraWriteRequest, now: number): Promise<Admitted | Refused> {
  const read = () => db.from("content_item").select("id, status, current_version_id, metadata, updated_at")
    .eq("id", r.content_item_id).eq("workspace_id", r.workspace_id).maybeSingle();
  const row = await read();
  if (row.error) return no("unavailable", "draft");
  if (!row.data || row.data.status === "archived") return no("not_found");
  if ((row.data.current_version_id ?? null) !== r.content_loop.base_version_id) return no("draft_changed");
  const held = obj(obj(row.data.metadata).lyra_writing), until = Date.parse(String(held.until ?? ""));
  if (Number.isFinite(until) && until > now) return no("already_writing");

  const claim = { plan_id: r.plan_id, until: new Date(now + CLAIM_MS).toISOString() };
  const taken = await db.from("content_item").update({ metadata: { ...obj(row.data.metadata), lyra_writing: claim } })
    .eq("id", r.content_item_id).eq("workspace_id", r.workspace_id).eq("updated_at", row.data.updated_at).select("id");
  if (taken.error) return no("unavailable", "claim");
  if ((taken.data ?? []).length !== 1) return no("already_writing");

  return { ok: true, release: async () => {
    // Read again: the run has usually saved a draft into the same row. A lost release only delays the next run.
    for (let i = 0; i < 3; i++) {
      const cur = await read(), meta = obj(cur.data?.metadata);
      if (cur.error || !cur.data || obj(meta.lyra_writing).plan_id !== r.plan_id) return;
      const { lyra_writing: _done, ...rest } = meta;
      const freed = await db.from("content_item").update({ metadata: rest }).eq("id", r.content_item_id).eq("updated_at", cur.data.updated_at).select("id");
      if (!freed.error && (freed.data ?? []).length === 1) return;
    }
  } };
}

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

export async function serveLyraWrite(req: Request, d: LyraWriteDeps): Promise<Response> {
  const json = (body: unknown, status: number) => new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
  const refuse = (r: Refused) => {
    if (r.detail) console.warn("[lyra-write] refused", { code: r.code, detail: r.detail });
    // `detail` is the field the page shows for an answer that is not 200 (functionError.ts).
    return json({ success: false, error: r.code, message: LYRA_WRITE_TEXT[r.code], detail: LYRA_WRITE_TEXT[r.code] }, STATUS[r.code]);
  };
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return refuse(no("bad_request"));
  // A person, always. A service key has no user behind it, so it finds nobody here.
  const authorization = req.headers.get("Authorization") ?? "";
  let user: string | null = null;
  try { user = authorization.startsWith("Bearer ") ? await d.userId(authorization) : null; } catch { return refuse(no("unavailable", "auth")); }
  if (!user) return refuse(no("signed_out"));
  let r: LyraWriteRequest | null = null;
  try { r = parseLyraWrite(await req.json()); } catch { /* not JSON */ }
  if (!r) return refuse(no("bad_request"));

  let a: Admitted | Refused;
  try { a = await admitLyraWrite(d.admin(), user, r, d.env, (d.now ?? Date.now)()); } catch (e) { a = no("unavailable", String(e)); }
  if (!a.ok) return refuse(a);
  try {
    // The person's own session goes with it: run-agent checks the membership, the role and the ceiling again.
    return await d.run(new Request(req.url, {
      method: "POST", headers: { Authorization: authorization, "Content-Type": "application/json" },
      body: JSON.stringify({ workspace_id: r.workspace_id, plan_id: r.plan_id, step_index: 0, agent_slug: "scribe", instruction: r.instruction, tool_input: { content_loop: r.content_loop } }),
    }));
  } finally {
    try { await a.release(); } catch (e) { console.warn("[lyra-write] claim not released", String(e)); }
  }
}

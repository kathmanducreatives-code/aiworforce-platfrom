// CONTENT OPERATIONS, SERVER SIDE — the canonical half Pilot was missing.
//
// ── THE SHADOW DRAFT THIS DELETES ───────────────────────────────────────────
//
// `writeScribeContent` fills a `content_item` only when the run carries
// `content_loop.content_item_id`. The Content page creates the row first and
// passes that id, so its drafts are canonical: versioned, editable, approvable,
// illustratable.
//
// Nothing else passed one. Pilot dispatched an ENGLISH SENTENCE through
// orchestrate, and orchestrate's content-engagement loop built a `content_loop`
// with no id — so every Content draft that originated in chat landed in
// `saved_outputs` and nowhere else. `saved_outputs` has no status and no version
// child, which is precisely why the Content page renders those rows read-only.
//
// That is the "Pilot draft vs Content-page draft" split. It was not two
// features; it was one feature with a missing row.
//
// ── WHY HERE AND NOT IN `src/` ──────────────────────────────────────────────
//
// The frontend `contentService` cannot be imported by an edge function. Rather
// than copy it, the part BOTH runtimes need lives here, next to
// `contentInstruction.ts`, the same way `signalCluster.ts` is shared. One
// definition, two callers.
//
// This module OWNS: the row, the workspace, the source identity, and the typed
// tool input. It does NOT own the model, the provider, the prompt assembly
// beyond the brief, or the spend — `run-agent` already owns all four, and a
// second opinion on any of them is a second product.

import {
  buildContentInstruction, type ContentBriefFields, type InstructionInput, type SignalSubject,
} from "./contentInstruction.ts";

export const CONTENT_OPERATIONS_VERSION = "content-operations-v1" as const;

/**
 * What a caller wants done to Content. The typed alternative to guessing from
 * a sentence at every layer.
 *
 * `reference` is not a no-op: "regenerate that post" has to resolve WHICH post
 * before it is a `regenerate_text`, and naming the lookup makes the failure to
 * resolve one a reportable outcome instead of a new draft appearing.
 */
export type ContentObjective =
  | "create"
  | "regenerate_text"
  | "generate_image"
  | "regenerate_image"
  | "reference";

export type ContentFormat = "linkedin_post" | "linkedin_comment";
export type ContentSourceType = "idea" | "signal";

export interface ContentRequest {
  objective: ContentObjective;
  workspace_id: string;
  format: ContentFormat;
  source_type: ContentSourceType;
  /** The user's own words. Required for an idea; an optional angle on a signal. */
  idea?: string | null;
  /** The signal's real id. Never a title standing in for one. */
  source_signal_id?: string | null;
  source_signal_title?: string | null;
  /**
   * WHO THE SIGNAL HAPPENED TO — competitor, another company, a market — read
   * from the source row. It is what stops a competitor's launch being written
   * as ours. Absent on a signal means "someone other than us".
   */
  signal_subject?: SignalSubject | null;
  /** The Studio's creative brief: audience, objective, angle, CTA. */
  fields?: ContentBriefFields | null;
  /**
   * A LEGACY-ONLY signal the draft is about. It has no `signal_events` row, so
   * it cannot be `source_signal_id`; it is recorded as provenance instead, under
   * the same `metadata.legacy_signal` key the Content page writes.
   */
  legacy_signal?: { id: string; title: string | null } | null;
  /**
   * The LinkedIn post a comment answers, for an engagement-loop comment. Kept on
   * the row so the draft says what it replies to, and a regeneration can too.
   */
  engagement_post?: { post_url: string | null; author: string | null } | null;
  /**
   * Which entrypoint made it. Defaults to `pilot_chat`; the engagement loop
   * passes `content_engagement_loop`. They produce the same object, which is the
   * point — but "who asked" is still a countable fact.
   */
  source?: "pilot_chat" | "content_engagement_loop";
  /** For every objective except `create`. */
  content_item_id?: string | null;
  created_by?: string | null;
}

/** What a caller gets back. References to persisted rows, never a model message. */
export interface ContentReference {
  content_item_id: string;
  current_version_id: string | null;
  content_type: ContentFormat;
  status: string;
  title: string | null;
  body: string | null;
  current_asset_id: string | null;
  /** The brief the row was created with. A regeneration reads this back. */
  brief: string;
  /** The row's metadata: the structure Lyra made and the brief's typed input. */
  metadata?: Record<string, unknown>;
}

/** The minimum database surface these operations need. */
export interface ContentDb {
  from(table: string): {
    insert(values: unknown): {
      select(cols: string): { single(): Promise<{ data: unknown; error: unknown }> };
    };
    select(cols: string): {
      eq(col: string, val: string): {
        eq(col: string, val: string): {
          maybeSingle(): Promise<{ data: unknown; error: unknown }>;
        };
        order(col: string, opts: { ascending: boolean }): {
          limit(n: number): Promise<{ data: unknown; error: unknown }>;
        };
        neq(col: string, val: string): {
          order(col: string, opts: { ascending: boolean }): {
            limit(n: number): Promise<{ data: unknown; error: unknown }>;
          };
        };
      };
    };
  };
}

export interface ContentOperationResult {
  ok: boolean;
  reference: ContentReference | null;
  error: string | null;
}

/**
 * Create the canonical draft row, BEFORE the model is asked.
 *
 * The same order the Content page uses, for the same reason: a failed
 * generation then leaves a draft to retry rather than a chat message saying it
 * did not work. It also means the id exists to hand to Scribe, which is the
 * whole mechanism by which the result is canonical rather than a shadow.
 */
export async function createCanonicalContentItem(
  db: ContentDb,
  req: ContentRequest,
): Promise<ContentOperationResult> {
  if (!req.workspace_id) return { ok: false, reference: null, error: "no_workspace" };
  if (req.source_type === "signal" && !req.source_signal_id) {
    // The database enforces this too. Refusing here names the problem; the
    // constraint violation would only say a check failed.
    return { ok: false, reference: null, error: "signal_source_requires_signal_id" };
  }
  const idea = (req.idea ?? "").trim();
  // A legacy signal is its own subject; it needs no idea text to be about something.
  if (req.source_type === "idea" && !idea && !req.legacy_signal) {
    return { ok: false, reference: null, error: "idea_source_requires_text" };
  }

  // THE TYPED INPUT IS KEPT, not only the sentence it renders to: a
  // regeneration or a Studio edit rebuilds the brief from these fields, so
  // attribution and the creative brief survive every later operation.
  const briefInput: InstructionInput = {
    format: req.format,
    sourceType: req.source_type,
    idea,
    signalTitle: req.source_signal_title ?? req.legacy_signal?.title ?? null,
    // A legacy signal is still someone else's news: its subject travels even
    // though its id cannot. Unknown -> "someone other than us", never us.
    signalSubject: req.signal_subject ?? (req.legacy_signal ? { relationship: "external", name: null } : null),
    fields: req.fields ?? null,
  };
  const brief = buildContentInstruction(briefInput);

  const title = req.source_type === "signal"
    ? (req.source_signal_title ?? "From a signal")
    : (req.legacy_signal?.title ?? idea).slice(0, 80);

  const { data, error } = await db
    .from("content_item")
    .insert({
      workspace_id: req.workspace_id,
      title,
      format: req.format,
      // WHERE IT CAME FROM, honestly. `pilot_chat` is distinct from
      // `content_surface` so the two entrypoints stay countable — they produce
      // the same object, which is the point, but "who asked" is still a fact.
      source: req.source ?? "pilot_chat",
      source_type: req.source_type,
      source_signal_id: req.source_signal_id ?? null,
      body: "",
      created_by: req.created_by ?? null,
      metadata: {
        brief, brief_input: briefInput, topic: idea || req.source_signal_title || null,
        ...(req.legacy_signal
          ? { legacy_signal: { id: req.legacy_signal.id, title: req.legacy_signal.title, store: "signals" } }
          : {}),
        ...(req.engagement_post ? { engagement_post: req.engagement_post } : {}),
      },
    })
    .select("id, title, body, format, status, current_version_id, current_asset_id, metadata")
    .single();

  if (error || !data) {
    return {
      ok: false, reference: null,
      error: String((error as { message?: unknown } | null)?.message ?? "content_create_failed"),
    };
  }
  return { ok: true, reference: toReference(data as Record<string, unknown>, brief), error: null };
}

/**
 * THE TYPED TOOL INPUT. Not a sentence.
 *
 * `content_item_id` is the field that makes the result canonical, and
 * `related_signal_ids` carries the real FK rather than a title the model might
 * have paraphrased. `writeScribeContent` reads exactly this shape, so nothing
 * downstream has to be taught a second one.
 */
export function buildContentToolInput(i: {
  reference: ContentReference;
  objective: ContentObjective;
  source_signal_id?: string | null;
  topic?: string | null;
  /** What the person asked to change. Recorded on the version, as the page does. */
  revision?: string | null;
}): Record<string, unknown> {
  return {
    content_loop: {
      source: "content_surface",
      subtype: i.reference.content_type === "linkedin_comment" ? "comment_draft" : "founder_post",
      topic: i.topic ?? null,
      content_item_id: i.reference.content_item_id,
      // A regeneration is recorded as one, which is how history stays readable:
      // the trigger copies this onto the version row.
      regenerate: i.objective === "regenerate_text",
      related_signal_ids: i.source_signal_id ? [i.source_signal_id] : [],
      revision: i.revision ?? null,
      // The version this request was made against: an edit saved meanwhile is not overwritten.
      base_version_id: i.reference.current_version_id,
      // The draft's own choices hold in chat too: a chosen format, and "Use Company Brain" off.
      content_format: forcedFormatOf(i.reference),
      use_company_brain: briefInputOf(i.reference).useCompanyBrain !== false,
    },
  };
}

/** Read a draft back, scoped by workspace. Never by id alone. */
export async function loadContentReference(
  db: ContentDb, workspaceId: string, contentItemId: string,
): Promise<ContentOperationResult> {
  const { data, error } = await db
    .from("content_item")
    .select("id, title, body, format, status, current_version_id, current_asset_id, metadata")
    .eq("id", contentItemId)
    .eq("workspace_id", workspaceId)
    .maybeSingle();
  if (error || !data) return { ok: false, reference: null, error: "content_item_not_found" };
  const row = data as Record<string, unknown>;
  const meta = (row.metadata ?? {}) as Record<string, unknown>;
  return { ok: true, reference: toReference(row, String(meta.brief ?? "")), error: null };
}

const briefInputOf = (r: ContentReference): Record<string, unknown> => {
  const v = (r.metadata ?? {}).brief_input;
  return v && typeof v === "object" ? v as Record<string, unknown> : {};
};
const forcedFormatOf = (r: ContentReference): string | null => {
  const f = briefInputOf(r).contentFormat;
  return typeof f === "string" && f !== "auto" ? f : null;
};

export type ContentLookup =
  | { ok: true; reference: ContentReference }
  /** `ambiguous` carries the choices: the person is asked, never guessed for. */
  | { ok: false; reason: "none" | "unavailable" }
  | { ok: false; reason: "ambiguous"; choices: ContentReference[] };

const COMMON = new Set(("the a an and or of to in on for with my your our this that it is about post posts draft drafts comment linkedin make write " +
  "rewrite regenerate change image generate more less shorter longer please can you from one latest last").split(" "));
const words = (t: string) => new Set(t.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter((w) => w.length > 2 && !COMMON.has(w)));

/**
 * WHICH DRAFT DOES "THAT POST" MEAN (audit B4). It was the newest row in the workspace, archived ones
 * included, so a colleague's draft saved a minute ago was rewritten instead of the person's own.
 *
 * In order: the draft this conversation last produced, unless the message names another by its title;
 * a draft the message names; the only open draft there is. Otherwise the person is asked which.
 */
export async function resolveContentTarget(
  db: ContentDb, workspaceId: string, o: { message: string; conversationItemIds: string[] },
): Promise<ContentLookup> {
  const { data, error } = await db
    .from("content_item")
    .select("id, title, body, format, status, current_version_id, current_asset_id, metadata")
    .eq("workspace_id", workspaceId)
    .neq("status", "archived")
    .order("updated_at", { ascending: false })
    .limit(50);
  if (error) return { ok: false, reason: "unavailable" };
  const refs = (Array.isArray(data) ? data as Record<string, unknown>[] : [])
    .map((r) => toReference(r, String(((r.metadata ?? {}) as Record<string, unknown>).brief ?? "")));
  if (!refs.length) return { ok: false, reason: "none" };

  const asked = words(o.message);
  const scored = refs.map((r) => {
    const t = words(r.title ?? "");
    const hit = [...t].filter((w) => asked.has(w)).length;
    return { r, hit, share: t.size ? hit / t.size : 0 };
  }).filter((x) => x.hit >= 2 && x.share >= 0.5).sort((x, y) => y.share - x.share || y.hit - x.hit);
  if (scored.length && (scored.length === 1 || scored[0].share > scored[1].share)) return { ok: true, reference: scored[0].r };
  if (scored.length > 1) return { ok: false, reason: "ambiguous", choices: scored.slice(0, 5).map((x) => x.r) };

  for (const id of o.conversationItemIds) {
    const r = refs.find((x) => x.content_item_id === id);
    if (r) return { ok: true, reference: r };
  }
  if (refs.length === 1) return { ok: true, reference: refs[0] };
  return { ok: false, reason: "ambiguous", choices: refs.slice(0, 5) };
}

/** The drafts this conversation produced, newest first, from its own messages and plans. */
export async function conversationContentIds(db: ContentDb, conversationId: string | null): Promise<string[]> {
  if (!conversationId) return [];
  const ids: string[] = [];
  const add = (v: unknown) => { if (typeof v === "string" && v && !ids.includes(v)) ids.push(v); };
  const of = (v: unknown) => (v && typeof v === "object" ? v as Record<string, unknown> : {});
  try {
    const { data } = await db.from("messages").select("metadata, created_at")
      .eq("conversation_id", conversationId).order("created_at", { ascending: false }).limit(40);
    for (const m of Array.isArray(data) ? data : []) {
      const meta = of((m as Record<string, unknown>).metadata);
      add(of(meta.content_result).content_item_id);
      add(of(of(meta.tool_input).content_result).content_item_id);
      add(of(of(meta.tool_input).content_loop).content_item_id);
    }
  } catch { /* the plans below may still say; otherwise the person is asked */ }
  return ids;
}

export function whichDraftText(choices: ContentReference[]): string {
  return `Which draft do you mean? Tell me its title:\n${choices.map((c) => `- ${(c.title ?? "").trim() || "Untitled draft"}`).join("\n")}`;
}

function toReference(row: Record<string, unknown>, brief: string): ContentReference {
  const meta = (row.metadata ?? {}) as Record<string, unknown>;
  return {
    content_item_id: String(row.id),
    current_version_id: row.current_version_id ? String(row.current_version_id) : null,
    content_type: (String(row.format) === "linkedin_comment" ? "linkedin_comment" : "linkedin_post"),
    status: String(row.status ?? "draft"),
    title: row.title == null ? null : String(row.title),
    body: row.body == null ? null : String(row.body),
    current_asset_id: row.current_asset_id ? String(row.current_asset_id) : null,
    brief: brief || String(meta.brief ?? ""),
    metadata: meta,
  };
}

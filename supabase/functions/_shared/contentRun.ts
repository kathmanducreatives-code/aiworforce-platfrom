// WHAT A CONTENT RUN NEEDS BEFORE THE MODEL IS PAID, and who may start one.
//
// Everything here is read from the draft's own row with the workspace in every query. A run that cannot
// be done properly (the draft is gone, the person edited it meanwhile, its evidence did not load) is
// refused BEFORE the model call, with a sentence the person can act on.

import { loadContentEvidence, renderContentEvidence, type ContentEvidence, type ContentReadDb } from "./contentEvidence.ts";
import { authorizeAnswer } from "./contentMission.ts";
import { canRunPaidOperation } from "./paidOperationRole.ts";
import { renderSuppliedPost, suppliedPostOf } from "./suppliedPost.ts";

export type ContentRunRefusal =
  | "draft_missing" | "draft_archived" | "draft_changed" | "draft_unavailable" | "evidence_unavailable" | "brain_unavailable"
  /** The post to answer is missing, unusable or sensitive. The sentence says which (contentMission.ts). */
  | "post_not_usable";

export const CONTENT_RUN_REFUSAL_TEXT: Record<ContentRunRefusal, string> = {
  draft_missing: "This draft no longer exists. Nothing was written or charged.",
  draft_archived: "This draft is archived. Restore it first. Nothing was written or charged.",
  draft_changed: "This draft changed since you opened it. Reload it and try again. Nothing was written or charged.",
  draft_unavailable: "The draft could not be read just now. Nothing was written or charged. Please try again.",
  evidence_unavailable: "The evidence behind this draft could not be read, so Lyra did not write from memory. Nothing was charged. Please try again.",
  brain_unavailable: "Your Company Brain could not be read, so Lyra did not write without it. Nothing was charged. Please try again.",
  post_not_usable: "The post to answer could not be used. Nothing was written or charged.",
};

export interface ContentRunItem { id: string; current_version_id: string | null; source_type: string | null; source_signal_id: string | null }

export type ContentRunStart =
  | { ok: true; item: ContentRunItem | null; evidence: ContentEvidence | null; evidenceBlock: string }
  | { ok: false; code: ContentRunRefusal; message: string };

// deno-lint-ignore no-explicit-any
type Db = ContentReadDb;

const refuse = (code: ContentRunRefusal, message = CONTENT_RUN_REFUSAL_TEXT[code]): ContentRunStart => ({ ok: false, code, message });

export async function prepareContentRun(
  db: Db, workspaceId: string,
  loop: { content_item_id?: unknown; base_version_id?: unknown }, now = new Date(),
): Promise<ContentRunStart> {
  const id = typeof loop.content_item_id === "string" && loop.content_item_id ? loop.content_item_id : null;
  if (!id) return { ok: true, item: null, evidence: null, evidenceBlock: "" };
  type Row = ContentRunItem & { status: string; format?: string | null; metadata?: unknown };
  let row: Row | null;
  try {
    const { data, error } = await db.from("content_item")
      .select("id, status, current_version_id, source_type, source_signal_id, format, metadata")
      .eq("id", id).eq("workspace_id", workspaceId).maybeSingle();
    if (error) return refuse("draft_unavailable");
    row = (data ?? null) as Row | null;
  } catch { return refuse("draft_unavailable"); }
  if (!row) return refuse("draft_missing");
  if (row.status === "archived") return refuse("draft_archived");
  // The page says which version it was looking at. A newer one means somebody has edited since.
  if (loop.base_version_id !== undefined && (loop.base_version_id ?? null) !== (row.current_version_id ?? null)) return refuse("draft_changed");
  // A reply to a pasted post: the words come from the draft itself, not from the request, and only after Content's
  // own mission allowed it.
  const supplied = suppliedPostOf(row.metadata);
  let post = "";
  if (supplied !== null && row.format === "linkedin_comment") {
    const m = authorizeAnswer({ workspaceId, itemId: id, post: supplied, now });
    if (!m.ok) return refuse("post_not_usable", m.message);
    if (m.mission.kind === "answer_post") post = renderSuppliedPost(m.mission.post);
  }
  const ev = await loadContentEvidence(db, workspaceId, row.source_signal_id, now);
  if (!ev.ok) return refuse("evidence_unavailable");
  const block = ev.evidence ? renderContentEvidence(ev.evidence)
    : row.source_type === "signal"
      ? "THE SOURCE RECORD IS NO LONGER AVAILABLE. State no detail about the event beyond the headline in the brief."
      : "";
  const item: ContentRunItem = { id: row.id, current_version_id: row.current_version_id, source_type: row.source_type, source_signal_id: row.source_signal_id };
  return { ok: true, item, evidence: ev.evidence, evidenceBlock: [post, block].filter(Boolean).join("\n\n") };
}

/** The agents whose model calls exist to write for a person: a role that may not edit may not start them. */
const WRITING_AGENTS: ReadonlySet<string> = new Set(["scribe", "penn"]);

/**
 * May this person start this agent? Audit B8: membership was enough, so a viewer could buy drafts by
 * calling the function directly or through chat.
 *
 * A direct browser call always buys a model call, so it always needs a role that may spend. A server
 * call has its own checks upstream; the writing agents are checked again here, on the person the call
 * is made for, so no route to them is left open.
 */
export function mayStartAgent(i: { direct: boolean; agentSlug: string | null | undefined; role: unknown }): boolean {
  if (i.direct || WRITING_AGENTS.has(String(i.agentSlug ?? "").toLowerCase())) return canRunPaidOperation(i.role);
  return true;
}

export const CONTENT_ROLE_REFUSAL = "Viewers can read content but not create or change it. Ask an owner, admin or editor. Nothing was written or charged.";

/** Does this typed request end in Lyra or the outreach writer producing text? */
export function isWritingRequest(toolInput: unknown): boolean {
  const t = toolInput && typeof toolInput === "object" ? toolInput as Record<string, unknown> : {};
  return ["content_creation", "create_content", "content_engagement_loop", "draft_outreach"].includes(String(t.intent ?? ""))
    || t.needs_outreach === true;
}

export const WRITING_ROLE_REFUSAL =
  "Only an owner, admin or editor of this workspace can have content or outreach written. Nothing was created or charged.";

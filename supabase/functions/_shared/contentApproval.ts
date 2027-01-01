// CHECKING AND APPROVING ONE VERSION OF A DRAFT.
//
// Audit 2026-12-29 (B6). Approval was a status the browser set: no check, no version, no name. Here the
// SERVER reads the draft, runs the checks on exactly those words, and hands the findings to
// `approve_content_version`, which reads the reviewer's role and the version again under a lock.
//
//   blocking finding   → refused until the draft is corrected
//   warning            → refused until the reviewer has accepted that warning, by its id
//   anything changed   → refused; the reviewer has not seen the current text
//
// No model and no provider is called. Checking is free.

import { contentBrainFrom, type RecentContent } from "./contentBrainContext.ts";
import { loadCompanyBrainContext, type LoaderDb } from "./companyBrainContextLoader.ts";
import { loadContentEvidence, storedEvidence, type ContentReadDb } from "./contentEvidence.ts";
import {
  blocking, CONTENT_CHECKS_VERSION, checkContent, checkInputFrom, needsAcknowledgement, type CheckableItem, type ContentFinding,
} from "./contentChecks.ts";
import { fromBrain } from "./contentIntel/inputs.ts";
import { assessPost } from "./contentIntel/postOpportunity.ts";
import { canRunPaidOperation } from "./paidOperationRole.ts";
import { POST_PROBLEM_TEXT, readSuppliedPost } from "./suppliedPost.ts";

// deno-lint-ignore no-explicit-any
interface Db extends ContentReadDb {
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: { message?: string; code?: string } | null }>;
}

export interface ReviewResult { status: number; body: Record<string, unknown> }

export const REVIEW_TEXT = {
  forbidden: "Only an owner, admin or editor can approve content.",
  not_found: "This draft was not found.",
  unavailable: "The draft could not be checked just now, so it was not approved. Please try again.",
  blocked: "Fix the problems below before approving.",
  needs_acknowledgement: "Read each warning below and confirm it before approving.",
  version_changed: "This draft changed after you opened it. Review the current text, then approve.",
  not_a_draft: "Only a draft can be approved.",
  empty: "There is nothing to approve yet: the draft is empty.",
  not_ready: "Content approval is not set up in this workspace's database yet. Nothing was approved.",
} as const;

type Item = CheckableItem & { id: string; status: string; current_version_id: string | null; updated_at: string };

/** Read the draft and run the checks on it. Every read is scoped by workspace. */
export async function checkStoredContent(
  db: Db, workspaceId: string, itemId: string, now = new Date(),
): Promise<{ ok: true; item: Item; findings: ContentFinding[] } | { ok: false; code: "not_found" | "unavailable" }> {
  const { data, error } = await db.from("content_item")
    .select("id, status, title, body, format, source_type, source_signal_id, last_generation_source, current_version_id, metadata, updated_at")
    .eq("id", itemId).eq("workspace_id", workspaceId).maybeSingle();
  if (error) return { ok: false, code: "unavailable" };
  if (!data) return { ok: false, code: "not_found" };
  const item = data as Item;

  const [ev, brain, recentRows] = await Promise.all([
    loadContentEvidence(db, workspaceId, item.source_signal_id, now),
    loadCompanyBrainContext(db as unknown as LoaderDb, workspaceId, { skipMembershipCheck: true, now }),
    db.from("content_item").select("title, metadata").eq("workspace_id", workspaceId)
      .neq("id", itemId).order("updated_at", { ascending: false }).limit(5),
  ]);
  // Approving without the evidence or the list of forbidden claims would be approving unchecked text.
  if (!ev.ok) return { ok: false, code: "unavailable" };
  if (!brain.ok || brain.context.warnings.includes("brain_unavailable")) return { ok: false, code: "unavailable" };
  const recent: RecentContent[] = (Array.isArray(recentRows.data) ? recentRows.data as Array<{ title: string | null; metadata?: Record<string, unknown> | null }> : [])
    .filter((r): r is typeof r & { title: string } => !!r.title)
    .map((r) => ({
      title: r.title,
      content_format: typeof r.metadata?.content_format === "string" ? r.metadata.content_format : null,
      angle: (r.metadata?.content_strategy as { angle?: string } | null)?.angle ?? null,
    }));
  const findings = checkContent(checkInputFrom(item, {
    brain: contentBrainFrom(brain.context.effective_profile as never),
    facts: brain.context.facts.map((f) => typeof f.value === "string" ? f.value : JSON.stringify(f.value ?? "")),
    brainRead: !brain.context.warnings.includes("memory_unavailable"),
    // A signal that was deleted since still has the copy kept with the draft.
    evidence: ev.evidence ?? storedEvidence(item.metadata),
    recent, now,
  }));
  return { ok: true, item, findings };
}

/** Is a pasted post worth answering? Advice only: no model, no provider, nothing stored, nothing charged. */
export async function assessSuppliedPost(db: LoaderDb, workspaceId: string, raw: unknown, now = new Date()): Promise<ReviewResult> {
  const r = readSuppliedPost(raw, now);
  if (!r.ok) return { status: 400, body: { ok: false, error: r.problem, detail: POST_PROBLEM_TEXT[r.problem] } };
  const brain = await loadCompanyBrainContext(db, workspaceId, { skipMembershipCheck: true, now });
  if (!brain.ok || brain.context.warnings.includes("brain_unavailable")) {
    return { status: 503, body: { ok: false, error: "unavailable", detail: "Your Company Brain could not be read just now, so this post was not assessed. Please try again." } };
  }
  return { status: 200, body: { ok: true, assessment: assessPost(r.post, fromBrain(brain.context), now) } };
}

const refuse = (status: number, code: keyof typeof REVIEW_TEXT | string, extra: Record<string, unknown> = {}): ReviewResult => ({
  status, body: { ok: false, error: code, detail: (REVIEW_TEXT as Record<string, string>)[code] ?? REVIEW_TEXT.unavailable, ...extra },
});

export interface ReviewRequest {
  action: "check" | "approve";
  workspaceId: string;
  itemId: string;
  /** The version the person has on screen. */
  versionId?: string | null;
  acknowledged?: string[];
  note?: string | null;
}

export async function reviewContent(db: Db, reviewer: { id: string; role: unknown }, r: ReviewRequest, now = new Date()): Promise<ReviewResult> {
  if (r.action === "approve" && !canRunPaidOperation(reviewer.role)) return refuse(403, "forbidden");
  const c = await checkStoredContent(db, r.workspaceId, r.itemId, now);
  if (!c.ok) return refuse(c.code === "not_found" ? 404 : 503, c.code);
  const seen = { version_id: c.item.current_version_id, findings: c.findings, checks_version: CONTENT_CHECKS_VERSION };
  if (r.action === "check") return { status: 200, body: { ok: true, status: c.item.status, ...seen } };

  if (c.item.status === "archived") return refuse(409, "not_a_draft", seen);
  if (!(c.item.body ?? "").trim()) return refuse(409, "empty", seen);
  if (!r.versionId || r.versionId !== c.item.current_version_id) return refuse(409, "version_changed", seen);
  if (blocking(c.findings).length) return refuse(409, "blocked", seen);
  const accepted = new Set(r.acknowledged ?? []);
  const open = needsAcknowledgement(c.findings).filter((f) => !accepted.has(f.id));
  if (open.length) return refuse(409, "needs_acknowledgement", { ...seen, unacknowledged: open.map((f) => f.id) });

  const { data, error } = await db.rpc("approve_content_version", {
    p_workspace_id: r.workspaceId, p_content_item_id: r.itemId, p_version_id: r.versionId, p_reviewer: reviewer.id,
    p_seen_at: c.item.updated_at, p_findings: c.findings, p_acknowledged: [...accepted],
    p_checks_version: CONTENT_CHECKS_VERSION, p_note: r.note ?? null,
  });
  if (error) {
    // PGRST202: the function does not exist, so the migration has not been applied.
    const missing = String((error as { code?: unknown }).code ?? "") === "PGRST202";
    console.error("[content-review] approval not recorded", (error as { message?: unknown }).message);
    return refuse(503, missing ? "not_ready" : "unavailable", seen);
  }
  const outcome = String((data as { outcome?: unknown } | null)?.outcome ?? "");
  switch (outcome) {
    case "approved": case "already_approved":
      return { status: 200, body: { ok: true, status: "approved", ...seen, approval_id: (data as { approval_id?: string }).approval_id ?? null } };
    case "forbidden_role": return refuse(403, "forbidden");
    case "not_found": return refuse(404, "not_found");
    case "unacknowledged": return refuse(409, "needs_acknowledgement", seen);
    case "version_changed": case "not_a_draft": case "empty": case "blocked": return refuse(409, outcome, seen);
    default: return refuse(503, "unavailable", seen);
  }
}

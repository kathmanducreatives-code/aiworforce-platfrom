// REVISING A DRAFT — from the words on the screen, following what the person asked.
//
// Audit 2026-12-29 (B2, B4). A structured draft was revised from the structure Lyra had saved earlier,
// so a caption the person had edited by hand was silently replaced by a revision of the OLD wording.
// And a revision typed in chat was dropped: Lyra was sent the original brief and wrote a new post.
//
// One builder for the page and the chat, so both send the same thing. PURE.

import {
  artifactBody, isContentFormatKind, normalizeArtifact, type ContentArtifact,
} from "./contentFormats.ts";

export interface RevisableItem {
  body: string | null;
  metadata: Record<string, unknown> | null;
}

export interface RevisionBase {
  /** What Lyra is shown as the current draft. */
  draft: string;
  /** The person changed the text after Lyra last wrote it. */
  edited: boolean;
}

/**
 * The current draft, as the person sees it. The TEXT on the row is always the truth: structure travels
 * with it only where it adds something the text does not say, and its caption is replaced by that text.
 */
export function revisionBase(item: RevisableItem): RevisionBase {
  const body = (item.body ?? "").trim();
  const meta = item.metadata ?? {};
  const raw = meta.content_artifact as { format?: unknown } | null | undefined;
  const artifact: ContentArtifact | null = raw && typeof raw === "object" && isContentFormatKind(raw.format)
    ? normalizeArtifact(raw, raw.format) : null;
  if (!artifact) return { draft: body, edited: false };
  const edited = !!body && artifactBody(artifact).trim() !== body;
  if (edited && !("caption" in artifact)) return { draft: body, edited };
  const current = edited ? { ...artifact, caption: body } : artifact;
  return { draft: JSON.stringify({ strategy: meta.content_strategy ?? null, artifact: current }), edited };
}

/**
 * The instruction for a revision: the draft's own brief first, so who is writing and whose news it is
 * never change; then the request; then the draft it applies to.
 */
export function revisionInstruction(brief: string, revision: string, currentDraft: string, opts: { edited?: boolean } = {}): string {
  return [
    brief,
    "",
    "REVISION REQUEST — apply it to the current draft below. Keep who is writing and whose news it is exactly as stated above.",
    revision.trim(),
    "Change only what the request asks for. Keep every other sentence, fact and name as it is.",
    ...(opts.edited
      ? ["The person edited this draft by hand. Their wording is deliberate: keep it wherever the request does not require a change."]
      : []),
    "Return the full JSON object again, in the shape specified above.",
    "",
    "CURRENT DRAFT:",
    currentDraft.trim(),
  ].join("\n");
}

/** "Write it again" with nothing asked: a fresh version of the same brief, not a revision. */
const BARE_REGENERATE = /^(?:please |can you |could you |lyra,? )*(?:regenerate|rewrite|redo|re-?do|write|draft|generate|try)\b(?: (?:it|this|that|the|my|last|latest|post|draft|comment|content|text|one|a|new|another|version|linkedin|again|over|once more|of|please))*[.!? ]*$/i;

export function isPlainRegenerate(message: string): boolean {
  return BARE_REGENERATE.test(message.trim());
}

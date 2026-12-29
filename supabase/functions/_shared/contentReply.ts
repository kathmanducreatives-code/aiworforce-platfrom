// WHAT CAME BACK FROM THE MODEL — usable words, or a broken reply.
//
// Audit 2026-12-29 (B1): a reply cut off at the token limit, or one with a sentence in front of its JSON,
// was saved as the post itself: braces, keys and all, over the text the person already had. The parser
// only recognised JSON when the WHOLE reply was JSON, and nothing looked at why the model stopped.
//
// This says one of three things about a reply, and never stores anything:
//   structured  a complete JSON object or list, wherever it sat in the reply
//   text        an ordinary written draft
//   unusable    empty, cut off, or JSON that does not parse — must not replace anybody's text
//
// PURE. No network, no model, no database.

export type ReplyProblem = "empty_reply" | "cut_off" | "malformed_reply";

export type ContentReply =
  | { kind: "structured"; value: Record<string, unknown>; body: string; title: string }
  | { kind: "text"; body: string; title: string }
  | { kind: "unusable"; reason: ReplyProblem; raw: string };

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

/** Render a parsed content object or list into readable text. Null when it holds no words. */
export function renderStructuredContent(parsed: unknown): string | null {
  if (parsed == null) return null;
  if (typeof parsed === "string") return parsed.trim() || null;
  const parts: string[] = [];
  if (Array.isArray(parsed)) {
    parsed.forEach((x, i) => {
      if (typeof x === "string" && x.trim()) parts.push(`${i + 1}. ${x.trim()}`);
      else if (x && typeof x === "object") {
        const o = x as Record<string, unknown>;
        const t = str(o.text) ?? str(o.comment) ?? str(o.content) ?? str(o.post) ?? str(o.body);
        if (t) parts.push(`${i + 1}. ${t}`);
      }
    });
    return parts.join("\n\n") || null;
  }
  const o = parsed as Record<string, unknown>;
  const main = str(o.post) ?? str(o.content) ?? str(o.body) ?? str(o.text) ?? str(o.comment);
  if (main) parts.push(main);
  if (Array.isArray(o.post_ideas)) o.post_ideas.forEach((p, i) => { if (str(p)) parts.push(`Idea ${i + 1}: ${str(p)}`); });
  if (Array.isArray(o.comments)) o.comments.forEach((c, i) => {
    const t = str(c) ?? str((c as Record<string, unknown>)?.comment) ?? str((c as Record<string, unknown>)?.text);
    if (t) parts.push(`Comment ${i + 1}: ${t}`);
  });
  return parts.length ? parts.join("\n\n") : null;
}

export function titleOf(body: string): string {
  return (body.split("\n").find((l) => l.trim()) ?? "Content draft")
    .replace(/^#+\s*/, "").replace(/^[`*_>\-\s]+/, "").slice(0, 120) || "Content draft";
}

/** Every balanced `{…}` or `[…]` at the top level of the text, outside strings. */
function balancedBlocks(text: string): { blocks: string[]; openEnded: boolean } {
  const blocks: string[] = [];
  let openEnded = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c !== "{" && c !== "[") continue;
    let depth = 0, inStr = false, esc = false, end = -1;
    for (let j = i; j < text.length; j++) {
      const d = text[j];
      if (inStr) {
        if (esc) esc = false;
        else if (d === "\\") esc = true;
        else if (d === '"') inStr = false;
        continue;
      }
      if (d === '"') inStr = true;
      else if (d === "{" || d === "[") depth++;
      else if (d === "}" || d === "]") { depth--; if (depth === 0) { end = j; break; } }
    }
    if (end < 0) { if (looksLikeJson(text.slice(i))) { openEnded = true; break; } continue; }
    blocks.push(text.slice(i, end + 1));
    i = end;
  }
  return { blocks, openEnded };
}

const CONTENT_KEYS = ["strategy", "artifact", "post", "content", "body", "text", "comment", "comments",
  "post_ideas", "items", "drafts", "emails", "subject", "title"];

/** Does this text read as a JSON answer (whole, broken or leaked)? A post that merely mentions [brackets] does not. */
export function looksLikeJson(text: string): boolean {
  const t = text.trim();
  if (/^\{\s*("|$)/.test(t) || /^\[\s*(\{\s*"|")/.test(t)) return true;
  return new RegExp(`"(${CONTENT_KEYS.join("|")}|content_format|format|hook|slides|caption|post_url)"\\s*:`).test(t);
}

function contentValue(v: unknown): Record<string, unknown> | null {
  if (Array.isArray(v)) {
    return v.length > 0 && v.every((x) => typeof x === "string" || (x && typeof x === "object" && !Array.isArray(x)))
      ? { items: v } : null;
  }
  if (!v || typeof v !== "object") return null;
  return CONTENT_KEYS.some((k) => k in (v as Record<string, unknown>)) ? v as Record<string, unknown> : null;
}

/**
 * Read one reply. `truncated` is the provider's own statement that it stopped at the token limit: a
 * complete JSON answer is still complete, but prose cut mid-sentence is not a draft.
 */
export function parseContentReply(raw: string | null | undefined, opts: { truncated?: boolean } = {}): ContentReply {
  const text = (raw ?? "").trim();
  if (!text) return { kind: "unusable", reason: "empty_reply", raw: "" };
  const fence = text.match(/^```[a-zA-Z]*\s*([\s\S]*?)\s*```$/);
  const inner = (fence ? fence[1] : text).trim();

  const accept = (parsed: unknown): ContentReply | null => {
    const value = contentValue(parsed);
    if (!value) return null;
    const body = renderStructuredContent(parsed) ?? "";
    return { kind: "structured", value, body, title: str(value.title)?.slice(0, 120) ?? titleOf(body) };
  };
  try { const whole = accept(JSON.parse(inner)); if (whole) return whole; } catch { /* look inside the text */ }

  if (looksLikeJson(inner)) {
    const { blocks, openEnded } = balancedBlocks(inner);
    // The LARGEST complete object is the answer; a small one before it is an example or an aside.
    for (const b of [...blocks].sort((x, y) => y.length - x.length)) {
      try { const found = accept(JSON.parse(b)); if (found) return found; } catch { /* next */ }
    }
    return { kind: "unusable", reason: opts.truncated || openEnded ? "cut_off" : "malformed_reply", raw: text };
  }
  if (opts.truncated) return { kind: "unusable", reason: "cut_off", raw: text };
  if (!inner) return { kind: "unusable", reason: "empty_reply", raw: text };
  return { kind: "text", body: inner, title: titleOf(inner) };
}

/** What the person is told. The text they already had is always still there. */
export const REPLY_PROBLEM_TEXT: Record<ReplyProblem, string> = {
  empty_reply: "Lyra's reply came back empty, so nothing was changed. Try again.",
  cut_off: "Lyra's reply was cut off before it finished, so it was not saved. Your draft is unchanged. Try again, or ask for something shorter.",
  malformed_reply: "Lyra's reply came back broken, so it was not saved. Your draft is unchanged. Try again.",
};

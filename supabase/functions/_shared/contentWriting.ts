// ASKING FOR A DRAFT SO THAT IT COMES BACK READABLE: an exact reply shape, and at most one second try.
//
// Neither makes a draft more believable. Whatever comes back goes through the same reader (contentReply.ts), the same
// plan check (validateScribePlan) and the same claim checks (contentChecks.ts) as before; a reply that is still
// unreadable after the second try is refused and the person's text stays.
//
// Both are off until the writing benchmark has compared them on the real model:
//   LYRA_STRUCTURED_OUTPUT=on   the provider holds the reply to `contentPlanSchema`
//   LYRA_RETRY_UNREADABLE=on    an empty, cut-off or broken reply is asked for once more
// PURE apart from the `generate` it is given.

import { CONTENT_FORMAT_KINDS, type ContentFormatKind, type ContentSurface, formatsForSurface } from "./contentFormats.ts";
import { parseContentReply, type ReplyProblem } from "./contentReply.ts";
import type { GenerateOpts, GenerateResult } from "./aiProvider.ts";

type Schema = Record<string, unknown>;
const S: Schema = { type: "string" }, N: Schema = { type: ["string", "null"] };
/** Every key required, no others: both providers ask for that. */
const obj = (properties: Record<string, Schema>): Schema => ({ type: "object", properties, required: Object.keys(properties), additionalProperties: false });
const list = (items: Schema): Schema => ({ type: "array", items });
const as = (format: ContentFormatKind, rest: Record<string, Schema>) => obj({ format: { type: "string", enum: [format] }, ...rest });

const ARTIFACTS: Record<ContentFormatKind, Schema> = {
  text: as("text", { hook: S, body: S, cta: N }),
  framework: as("framework", { hook: S, intro: N, steps: list(obj({ title: S, detail: S })), cta: N }),
  single_image: as("single_image", { headline: S, supporting_copy: N, visual_brief: S, caption: S }),
  quote: as("quote", { quote: S, attribution: N, visual_brief: S, caption: S }),
  carousel: as("carousel", { cover: obj({ title: S, subtitle: N }), slides: list(obj({ title: S, body: S })), closing: obj({ title: S, body: N, cta: N }), caption: S, visual_direction: S }),
  infographic: as("infographic", { title: S, sections: list(obj({ heading: S, points: list(S) })), visual_brief: S, caption: S }),
  meme: as("meme", { concept: S, setup: S, punchline: S, image_brief: S, caption: S }),
  comic: as("comic", { concept: S, panels: list(obj({ scene: S, dialogue: S })), visual_brief: S, caption: S }),
  comment: as("comment", { comment: S }),
};

/** The reply `buildContentInstruction` asks for, as a schema. One format when the person chose one. */
export function contentPlanSchema(surface: ContentSurface, forced: ContentFormatKind | null = null): Schema {
  const allowed = formatsForSurface(surface), formats = forced && allowed.includes(forced) ? [forced] : allowed;
  return obj({
    strategy: obj({
      content_format: { type: "string", enum: formats }, format_reason: S, objective: S, audience: S, source: S, source_owner: N,
      relationship_to_company: { type: "string", enum: ["ours", "competitor", "external_company", "market", "external", "none"] },
      core_insight: S, angle: S, hook: S, visual_direction: N, cta: N, alternative_hooks: list(S),
    }),
    artifact: formats.length === 1 ? ARTIFACTS[formats[0]] : { anyOf: formats.map((f) => ARTIFACTS[f]) },
  });
}

export const contentWritingSettings = (read: (k: string) => string | undefined) => ({
  structured: read("LYRA_STRUCTURED_OUTPUT") === "on", retry: read("LYRA_RETRY_UNREADABLE") === "on",
});

/** Room for a reply that was cut off. The vendor call is stopped after 30 seconds, so more would not arrive anyway. */
export const RETRY_MAX_TOKENS = 3072;

export interface Written { result: GenerateResult; attempts: number; first_problem: ReplyProblem | null }

/**
 * Write once, and once more only when the words themselves were unreadable. A provider that failed or declined is not
 * asked again here: it has its own fallback, and a refusal is an answer. Both calls reach the ledger through `opts`.
 * `mayRetry` is the spending check, made again because the first call has just cost something.
 */
export async function writeContent(
  generate: (o: GenerateOpts) => Promise<GenerateResult>, opts: GenerateOpts,
  o: { structured: boolean; retry: boolean; surface: ContentSurface; format?: unknown; mayRetry: () => Promise<boolean> },
): Promise<Written> {
  const forced = CONTENT_FORMAT_KINDS.find((f) => f === o.format) ?? null;
  const ask: GenerateOpts = o.structured ? { ...opts, jsonSchema: { name: "content_plan", schema: contentPlanSchema(o.surface, forced) } } : opts;
  const first = await generate(ask);
  const problem = (r: GenerateResult): ReplyProblem | null => {
    if (!r.ok) return r.errorCode === "empty_reply" ? "empty_reply" : null;
    const p = parseContentReply(r.content, { truncated: r.truncated });
    return p.kind === "unusable" ? p.reason : null;
  };
  const why = problem(first);
  if (!why || !o.retry) return { result: first, attempts: 1, first_problem: why };
  let allowed = false;
  try { allowed = await o.mayRetry(); } catch { /* an unreadable meter is a no */ }
  if (!allowed) return { result: first, attempts: 1, first_problem: why };
  const second = await generate({
    ...ask,
    ...(why === "cut_off" ? { maxTokens: Math.max(ask.maxTokens ?? 0, RETRY_MAX_TOKENS) } : {}),
    // The broken text is not sent back: a model shown its own broken JSON tends to continue it.
    messages: [...ask.messages.slice(0, -1), ...ask.messages.slice(-1).map((m) => ({ ...m, content: `${m.content}\n\nReturn one complete JSON object in the shape described above, and nothing else.` }))],
  });
  // A second try that failed outright does not hide what the first one returned.
  return { result: second.ok ? second : first, attempts: 2, first_problem: why };
}

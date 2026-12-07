// ONE TURN, THROUGH THE REAL HANDLER.
//
// The env is set before the module is imported so `Deno.serve` never starts
// and `createClient` points at the host the fake intercepts.

for (
  const [k, v] of Object.entries({
    PILOT_CHAT_IMPORT_ONLY: "1",
    SUPABASE_URL: "https://fake.supabase.test",
    SUPABASE_ANON_KEY: "anon-key",
    SUPABASE_SERVICE_ROLE_KEY: "service-key",
    OPENAI_API_KEY: "test-key",
    // The conversational surfaces intend Anthropic (`TASK_MODELS.pilot_chat`),
    // and that task allows no fallback — so without this key `generateText`
    // refuses before the network and every answer degrades to
    // CONVERSE_UNAVAILABLE. Which is the point: a missing credential is now a
    // loud refusal rather than a quiet demotion to another model.
    ANTHROPIC_API_KEY: "test-anthropic-key",
  })
) Deno.env.set(k, v);

export const SUPABASE_URL = "https://fake.supabase.test";
export const WORKSPACE = "11111111-1111-4111-8111-111111111111";
export const CONVERSATION = "22222222-2222-4222-8222-222222222222";

// PILOT_CHAT_MODULE runs the same tests against the single-file deploy bundle
// (scripts/test-project/build-pilot-chat-bundle.mjs) instead of the source.
const { handlePilotChat, servePilotChat } = await import(
  Deno.env.get("PILOT_CHAT_MODULE") ?? "../../../supabase/functions/pilot-chat/index.ts");

export interface TurnResult {
  status: number;
  body: Record<string, unknown>;
  /** The assistant message row the handler persisted for this turn. */
  reply: Record<string, unknown> | null;
  content: string;
  metadata: Record<string, unknown>;
}

export async function sendTurn(
  message: string, tables: Record<string, Array<Record<string, unknown>>>,
  /**
   * What the Start button sends: `action_source` and `metadata.confirmed`,
   * plus the mission the card carried. Omitted for an ordinary typed message.
   */
  action?: { action_source: string; metadata: Record<string, unknown> },
  /**
   * Through `servePilotChat`, the real entry point: its `finally` writes the
   * turn's model calls to the spend ledger. `handlePilotChat` alone does not.
   */
  opts: { served?: boolean; conversation?: string | null; entry?: "page" | "card"; agent?: string } = {},
): Promise<TurnResult> {
  const before = (tables.messages ?? []).length;
  const entry = opts.served
    ? (req: Request, _fail: unknown) => servePilotChat(req)
    : handlePilotChat;
  const res = await entry(
    new Request(`${SUPABASE_URL}/functions/v1/pilot-chat`, {
      method: "POST",
      headers: { Authorization: "Bearer test-jwt", "content-type": "application/json" },
      body: JSON.stringify({
        message, workspace_id: WORKSPACE,
        // `conversation: null` = a request that starts outside any conversation (a page entry).
        ...(opts.conversation === null ? {} : { conversation_id: opts.conversation ?? CONVERSATION }),
        ...(opts.entry ? { entry: opts.entry } : {}),
        ...(opts.agent ? { agent: opts.agent } : {}),
        ...(action
          ? { action_source: action.action_source, metadata: action.metadata }
          : {}),
      }),
    }),
    {},
  );
  const body = await res.json();
  // THE ROW THE HANDLER WROTE, not the one it returned. A turn that answers in
  // the response but never persists the message is the frontend bug this whole
  // audit started from, and reading the response would hide it.
  const written = (tables.messages ?? []).slice(before)
    .filter((m) => m.role === "assistant");
  const reply = written.length > 0 ? written[written.length - 1] : null;
  return {
    status: res.status,
    body,
    reply,
    content: String(reply?.content ?? ""),
    metadata: (reply?.metadata ?? {}) as Record<string, unknown>,
  };
}

/** A RequestV1 as the model returns it, with every schema key present. */
export function modelRequest(parts: Array<{
  objective: string;
  entity: string;
  references?: Array<{ kind: string; value: string; cardinality?: "one" | "all" }>;
  shape?: string;
  count?: number | null;
  completeness?: "sample" | "all";
  requirements?: Array<Record<string, unknown>>;
  filters?: Array<{ field: string; op: string; value: unknown }>;
  depends_on?: string[];
}>, confidence = 0.99) {
  return {
    parts: parts.map((p, i) => ({
      id: `part${i + 1}`,
      objective: p.objective,
      subject: {
        entity: p.entity,
        references: (p.references ?? []).map((r) => ({
          kind: r.kind, value: r.value, cardinality: r.cardinality ?? "one",
        })),
        filters: p.filters ?? [],
      },
      requirements: (p.requirements ?? []).map((q) => ({
        event: q.event ?? "hiring",
        subject: q.subject ?? "company",
        phrase: q.phrase ?? "",
        recency_days: q.recency_days ?? null,
        qualifier: {
          role_terms: [], role_families: [], topic: null, region: null,
          round_type: null, direction: null,
          ...(q.qualifier as Record<string, unknown> ?? {}),
        },
      })),
      output: {
        shape: p.shape ?? "records",
        count: p.count ?? null,
        completeness: p.completeness ?? "sample",
      },
      depends_on: p.depends_on ?? [],
    })),
    ambiguity: [],
    confidence,
  };
}

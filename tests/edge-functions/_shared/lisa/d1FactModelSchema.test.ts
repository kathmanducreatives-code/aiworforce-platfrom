// D1 stage 1 (2026-12-19): every hosted source reading failed with http_error. sharedFactModel wrapped
// EXTRACTION_SCHEMA (already { name, schema }) a second time, so the request carried
// json_schema.schema = { name, schema: {...} } — not a JSON Schema — and OpenAI refused it. The fixture
// tests inject their own FactModel and never built the real request. Offline, $0.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { sharedFactModel } from "../../../../supabase/functions/_shared/lisa/factModel.ts";
import { EXTRACTION_MAX_OUTPUT_TOKENS, EXTRACTION_SCHEMA, EXTRACTION_SYSTEM } from "../../../../supabase/functions/_shared/lisa/eventFacts.ts";

// OpenAI strict structured outputs: every object closed, every property required.
function strictProblems(s: Record<string, unknown>, path = "$"): string[] {
  const out: string[] = [];
  const props = (s.properties ?? null) as Record<string, Record<string, unknown>> | null;
  const isObj = s.type === "object" || (Array.isArray(s.type) && s.type.includes("object"));
  if (isObj) {
    if (!props) out.push(`${path}: object without properties`);
    if (s.additionalProperties !== false) out.push(`${path}: additionalProperties is not false`);
    const req = new Set((s.required ?? []) as string[]);
    for (const k of Object.keys(props ?? {})) if (!req.has(k)) out.push(`${path}.${k}: not required`);
  }
  for (const [k, v] of Object.entries(props ?? {})) out.push(...strictProblems(v, `${path}.${k}`));
  if (s.items) out.push(...strictProblems(s.items as Record<string, unknown>, `${path}[]`));
  for (const [i, v] of ((s.anyOf ?? []) as Record<string, unknown>[]).entries()) out.push(...strictProblems(v, `${path}|${i}`));
  return out;
}

Deno.test("D1 fact model · the request carries the extraction JSON Schema itself, strict-compatible", async () => {
  let sent: Record<string, unknown> | null = null;
  const ok = JSON.stringify({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify({ facts: [], inferred_triggers: [], unknown: [] }) } }],
    usage: { prompt_tokens: 100, completion_tokens: 10 } });
  const model = sharedFactModel({ now: () => new Date("2026-12-19T12:00:00Z"), deps: {
    readEnv: (k: string) => k === "OPENAI_API_KEY" ? "sk-test-key" : undefined,
    fetch: ((_u: string, init: RequestInit) => { sent = JSON.parse(String(init.body)); return Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve(ok), headers: { get: () => null } }); }) as never,
  } });
  const r = await model.extract({ system: EXTRACTION_SYSTEM, user: "page", schema: EXTRACTION_SCHEMA, maxTokens: EXTRACTION_MAX_OUTPUT_TOKENS });
  assert(r.ok, "extract ok");
  const js = (sent!.response_format as { json_schema: { name: string; strict: boolean; schema: Record<string, unknown> } }).json_schema;
  assertEquals(js.name, "lisa_event_facts");
  assertEquals(js.strict, true);
  assertEquals(js.schema.type, "object", "the schema, not a { name, schema } wrapper");
  assert(!("name" in js.schema) && !("schema" in js.schema), "no nested wrapper");
  assertEquals(js.schema, EXTRACTION_SCHEMA.schema as unknown as Record<string, unknown>);
  assertEquals(strictProblems(js.schema), []);
});

Deno.test("D1 fact model · lisa-monitor passes a logger, so a refused reading leaves its reason in the logs", async () => {
  const src = await Deno.readTextFile(new URL("../../../../supabase/functions/lisa-monitor/handler.ts", import.meta.url));
  assert(src.includes('sharedFactModel({ now: () => now, deps: { log: gptLogger("lisa-monitor") } })'));
});

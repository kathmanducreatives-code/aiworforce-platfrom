// A READABLE REPLY: the exact shape, one second try, the fallback, and the same factual checks afterwards.
// Vendor answers are scripted. Nothing is fetched.
import { assert, assertEquals, assertFalse } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { type GenerateOpts, type GenerateResult, generateText, openAIChatBody } from "../../../supabase/functions/_shared/aiProvider.ts";
import { checkContent } from "../../../supabase/functions/_shared/contentChecks.ts";
import { ARTIFACT_SHAPES, type ContentFormatKind, formatsForSurface, normalizeArtifact, validateScribePlan } from "../../../supabase/functions/_shared/contentFormats.ts";
import { parseContentReply } from "../../../supabase/functions/_shared/contentReply.ts";
import { contentPlanSchema, contentWritingSettings, RETRY_MAX_TOKENS, writeContent } from "../../../supabase/functions/_shared/contentWriting.ts";

type J = Record<string, unknown>;
const strategy = (content_format: string): J => ({ content_format, format_reason: "r", objective: "o", audience: "a", source: "s", source_owner: null, relationship_to_company: "none", core_insight: "i", angle: "a", hook: "h", visual_direction: null, cta: null, alternative_hooks: [] });
const plan = (body = "One owner per step.") => ({ strategy: strategy("text"), artifact: { format: "text", hook: "Who owns the step?", body, cta: null } });
const GOOD = JSON.stringify(plan());

/** Enough of JSON Schema to know that a value fits what we send. */
function fits(v: unknown, s: J): boolean {
  if (Array.isArray(s.anyOf)) return (s.anyOf as J[]).some((x) => fits(v, x));
  if (s.enum && !(s.enum as unknown[]).includes(v)) return false;
  const t = v === null ? "null" : Array.isArray(v) ? "array" : typeof v;
  if (![s.type].flat().includes(t)) return false;
  if (t === "array") return (v as unknown[]).every((x) => fits(x, s.items as J));
  if (t === "object") { const p = s.properties as Record<string, J>, o = v as J; return (s.required as string[]).every((k) => k in o) && Object.keys(o).every((k) => p[k] && fits(o[k], p[k])); }
  return true;
}
const walk = (s: unknown, f: (x: J) => void): void => { if (s && typeof s === "object") { if (!Array.isArray(s)) f(s as J); Object.values(s).forEach((x) => walk(x, f)); } };

// ── the shape ───────────────────────────────────────────────────────────────

Deno.test("the schema is the shape the brief describes, and what fits it passes our own check", () => {
  const schema = contentPlanSchema("linkedin_post");
  for (const f of [...formatsForSurface("linkedin_post"), "comment" as ContentFormatKind]) {
    // The brief's own example, with words in it and a second entry where a list needs two.
    const artifact = JSON.parse(ARTIFACT_SHAPES[f].replace(/…\|null/g, "words").replace(/…/g, "words")) as J;
    for (const k of ["steps", "slides", "sections", "panels"]) if (Array.isArray(artifact[k])) artifact[k] = [...artifact[k] as unknown[], ...artifact[k] as unknown[]];
    const surface = f === "comment" ? "linkedin_comment" as const : "linkedin_post" as const, value = { strategy: strategy(f), artifact };
    assert(fits(value, contentPlanSchema(surface, f)), `${f} forced`);
    if (surface === "linkedin_post") assert(fits(value, schema), `${f} free`);
    assert(normalizeArtifact(artifact, f), f);
    assert(validateScribePlan(value, { surface, forcedFormat: null, relationship: "none" }).ok, f);
  }
});

Deno.test("the schema uses only what both vendors accept", () => {
  for (const s of [contentPlanSchema("linkedin_post"), contentPlanSchema("linkedin_comment"), contentPlanSchema("linkedin_post", "carousel")]) {
    let unions = 0;
    walk(s, (x) => {
      if (x.type === "object" && x.properties) { assertEquals(x.additionalProperties, false); assertEquals((x.required as string[]).length, Object.keys(x.properties as J).length); }
      if (Array.isArray(x.type) || x.anyOf) unions++;
      for (const k of ["minLength", "maxLength", "minimum", "maximum", "minItems", "maxItems", "nullable", "pattern"]) assertFalse(k in x, k);
    });
    assert(unions <= 16, `${unions} unions`);
    assertEquals(s.type, "object");
  }
  assertEquals(((contentPlanSchema("linkedin_post", "quote").properties as J).artifact as J).anyOf, undefined, "a chosen format is the only one offered");
  assertFalse(fits({ strategy: strategy("text"), artifact: { format: "text", hook: "h", body: "b", cta: null } }, contentPlanSchema("linkedin_post", "quote")));
});

// ── one second try ──────────────────────────────────────────────────────────

const R = (content: string, x: Partial<GenerateResult> = {}): GenerateResult => ({ ok: true, content, provider: "anthropic", model: "m", latencyMs: 1, ...x });
async function write(answers: GenerateResult[], x: Partial<Parameters<typeof writeContent>[2]> = {}) {
  const sent: GenerateOpts[] = [];
  const w = await writeContent((o) => { sent.push(o); return Promise.resolve(answers[Math.min(sent.length, answers.length) - 1]); },
    { taskType: "agent_execution", messages: [{ role: "user", content: "BRIEF" }], maxTokens: 2048 },
    { structured: false, retry: true, surface: "linkedin_post", mayRetry: () => Promise.resolve(true), ...x });
  return { ...w, sent };
}
const BROKEN = '{"strategy":{"content_format":"text"},"artifact":{"format":"text","hook":"a" "body":"b"}}';

Deno.test("a readable reply is not asked for twice", async () => {
  for (const good of [GOOD, "A plain written draft is readable too.", `Here it is:\n${GOOD}`]) { const w = await write([R(good)]); assertEquals([w.attempts, w.first_problem, w.sent.length], [1, null, 1]); }
});

Deno.test("empty, cut off and broken are each tried once more, and never a third time", async () => {
  for (const [first, why, max] of [[R(GOOD.slice(0, 90), { truncated: true }), "cut_off", RETRY_MAX_TOKENS], [R(BROKEN), "malformed_reply", 2048], [R("", { ok: false, errorCode: "empty_reply" }), "empty_reply", 2048]] as const) {
    const w = await write([first, R(GOOD)]);
    assertEquals([w.attempts, w.first_problem, w.sent.length, w.sent[1].maxTokens, w.result.content], [2, why, 2, max, GOOD]);
    assert(w.sent[1].messages[0].content.startsWith("BRIEF") && !w.sent[1].messages[0].content.includes('"hook":"a"'));
  }
  const w = await write([R(BROKEN)]);
  assertEquals([w.sent.length, parseContentReply(w.result.content).kind], [2, "unusable"], "still unreadable is still refused");
});

Deno.test("no second try after a refusal or an outage, without room under the limit, or when it is off", async () => {
  for (const code of ["refused", "anthropic_529", "network_error", "model_budget_exhausted"]) assertEquals((await write([R("", { ok: false, errorCode: code })])).sent.length, 1, code);
  assertEquals((await write([R(BROKEN)], { mayRetry: () => Promise.resolve(false) })).sent.length, 1);
  assertEquals((await write([R(BROKEN)], { mayRetry: () => Promise.reject(new Error("meter")) })).sent.length, 1);
  assertEquals((await write([R(BROKEN)], { retry: false })).sent.length, 1);
  assertEquals(contentWritingSettings(() => undefined), { structured: false, retry: false });
  assertEquals(contentWritingSettings(() => "true"), { structured: false, retry: false }, "only the exact word switches it on");
});

Deno.test("a second try that fails outright leaves the first answer to be reported", async () => {
  const w = await write([R(BROKEN), R("", { ok: false, errorCode: "network_error" })]);
  assertEquals([w.attempts, w.result.content], [2, BROKEN]);
});

Deno.test("a well-formed reply is checked for facts exactly as before", () => {
  const p = parseContentReply(JSON.stringify(plan("We helped Contoso cut errors by 73%.")));
  assert(p.kind === "structured");
  const codes = checkContent({ body: "We helped Contoso cut errors by 73%.", surface: "linkedin_post", relationship: "none", brain: null }).filter((f) => f.severity === "block").map((f) => f.code);
  assert(codes.includes("unsupported_figure") && codes.includes("unsupported_customer"));
});

// ── what is sent to the vendors ─────────────────────────────────────────────

async function vendor(env: Record<string, string>, answer: (url: string, body: J, n: number) => Response, opts: Partial<GenerateOpts>) {
  const keys = ["ANTHROPIC_API_KEY", "OPENAI_API_KEY"], old = keys.map((k) => Deno.env.get(k)), fetch0 = globalThis.fetch, sent: J[] = [], ledger: [string, boolean, unknown][] = [];
  keys.forEach((k) => env[k] ? Deno.env.set(k, env[k]) : Deno.env.delete(k));
  globalThis.fetch = ((u: string, i: RequestInit) => { const b = JSON.parse(String(i.body)); sent.push(b); return Promise.resolve(answer(String(u), b, sent.length)); }) as typeof fetch;
  try {
    const r = await generateText({ taskType: "agent_execution", messages: [{ role: "user", content: "x" }], onModelCall: (t, ok) => ledger.push([t.model, ok, t.output_tokens]), ...opts });
    return { r, sent, ledger };
  } finally { globalThis.fetch = fetch0; keys.forEach((k, n) => old[n] === undefined ? Deno.env.delete(k) : Deno.env.set(k, old[n]!)); }
}
const claude = (text: string, stop_reason = "end_turn") => new Response(JSON.stringify({ content: text ? [{ type: "text", text }] : [], stop_reason, usage: { input_tokens: 10, output_tokens: 7 } }));
const jsonSchema = { name: "content_plan", schema: contentPlanSchema("linkedin_post") };

Deno.test("Anthropic gets the schema; when it refuses the schema, the same model is asked without it", async () => {
  const a = await vendor({ ANTHROPIC_API_KEY: "k" }, () => claude(GOOD), { jsonSchema });
  assertEquals([(a.sent[0].output_config as { format: J }).format, a.r.ok], [{ type: "json_schema", schema: jsonSchema.schema }, true]);
  const b = await vendor({ ANTHROPIC_API_KEY: "k" }, (_u, _b, n) => n === 1 ? new Response('{"error":{"message":"output_config.format: schema is too complex"}}', { status: 400 }) : claude(GOOD), { jsonSchema });
  assertEquals([b.sent.length, "output_config" in b.sent[1], b.sent[0].model === b.sent[1].model, b.r.ok, b.ledger.length], [2, false, true, true, 1]);
  const c = await vendor({ ANTHROPIC_API_KEY: "k" }, () => new Response('{"error":{"message":"credit balance is too low"}}', { status: 400 }), { jsonSchema });
  assertEquals([c.sent.length, c.r.ok], [1, false], "another 400 is not about the schema");
  const plain = await vendor({ ANTHROPIC_API_KEY: "k" }, () => claude("text"), {});
  assertFalse("output_config" in plain.sent[0], "every other caller is unchanged");
});

Deno.test("a declined or empty answer is a failure, and its tokens are still on the record", async () => {
  for (const [stop, text, code] of [["refusal", "partial", "refused"], ["end_turn", "", "empty_reply"], ["schema_enforcement_failed", "{", "empty_reply"]] as const) {
    const a = await vendor({ ANTHROPIC_API_KEY: "k" }, () => claude(text, stop), {});
    assertEquals([a.r.ok, a.r.errorCode, a.ledger[0][1], a.ledger[0][2]], [false, code, false, 7], stop);
  }
  assertEquals((await vendor({ ANTHROPIC_API_KEY: "k" }, () => claude(GOOD.slice(0, 50), "max_tokens"), {})).r.truncated, true);
});

Deno.test("the writing task has no silent substitute model", async () => {
  const a = await vendor({ ANTHROPIC_API_KEY: "k", OPENAI_API_KEY: "k" }, (u) => { assert(u.includes("anthropic")); return new Response("busy", { status: 529 }); }, {});
  assertEquals([a.sent.length, a.r.ok, a.r.errorCode], [1, false, "anthropic_529"]);
});

Deno.test("OpenAI gets the same schema in its own words", () => {
  const b = openAIChatBody("gpt-4.1-mini", [], { jsonSchema });
  assertEquals(b.response_format, { type: "json_schema", json_schema: { name: "content_plan", strict: true, schema: jsonSchema.schema } });
});

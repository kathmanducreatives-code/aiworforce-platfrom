// D1 · lead-pipeline's model calls leave a priced, parseable trace in the function logs.
// They are not in lead_model_calls (so not under MODEL_SPEND_CEILING_USD); before this, the
// interpreter, advisor and grounder were built without a logger and printed nothing.
import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { gptLogger, gptStructured } from "../../../supabase/functions/_shared/gptProvider.ts";

const SECRET_PROMPT = "PROMPT-TEXT-MUST-NOT-BE-LOGGED";
const body = JSON.stringify({
  choices: [{ finish_reason: "stop", message: { content: JSON.stringify({ strategy: "x", rationale: "y" }) } }],
  usage: { prompt_tokens: 3000, completion_tokens: 200, prompt_tokens_details: { cached_tokens: 0 } },
});
const fetchOk = () => Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve(body), headers: { get: () => null } });

Deno.test("D1 telemetry · each model call writes one JSON line with model and estimated cost, and no prompt text", async () => {
  const lines: string[] = [];
  const r = await gptStructured({ purpose: "lead_pipeline_strategy_advice", system: SECRET_PROMPT, user: SECRET_PROMPT,
    schema: { name: "s", schema: { type: "object", properties: {}, additionalProperties: true } }, maxTokens: 300, model: "gpt-5.6-luna" } as never,
    { fetch: fetchOk as never, readEnv: (k: string) => k === "OPENAI_API_KEY" ? "sk-test-key" : undefined, log: gptLogger("lead-pipeline", (l) => lines.push(l)) });
  assert(r.ok);
  const tele = lines.filter((l) => l.includes("gpt_call_telemetry"));
  assertEquals(tele.length, 1);
  assertStringIncludes(tele[0], "[lead-pipeline] gpt_call_telemetry {");
  // The same parse the D1 spend snapshot uses: JSON from the first "{".
  const t = JSON.parse(tele[0].slice(tele[0].indexOf("{")));
  assert(typeof t.estimated_cost_usd === "number" && t.estimated_cost_usd > 0, "priced");
  assertEquals([t.input_tokens, t.output_tokens], [3000, 200]);
  assert(!lines.join("\n").includes(SECRET_PROMPT), "no prompt text in the logs");
});

Deno.test("D1 telemetry · the logger never throws, whatever the meta or the sink", () => {
  const cyc: Record<string, unknown> = {}; cyc.self = cyc;
  const out: string[] = [];
  gptLogger("t", (l) => out.push(l))("evt", cyc);
  assertEquals(out, ['[t] evt {"unserialisable":"object"}']);
  gptLogger("t", () => { throw new Error("sink down"); })("evt", { a: 1 });
});

Deno.test("D1 telemetry · lead-pipeline passes the logger to its interpreter, advisor and grounder", async () => {
  const src = await Deno.readTextFile(new URL("../../../supabase/functions/lead-pipeline/index.ts", import.meta.url));
  assertStringIncludes(src, 'const gptLog = gptLogger("lead-pipeline");');
  assertStringIncludes(src, "gptContractGenerate({ log: gptLog })");
  assertStringIncludes(src, "createStrategyAdvisorGenerateJson({ log: gptLog })");
  assertStringIncludes(src, "createGptStrategistGenerateJson({ log: gptLog }");
  assert(!/gptContractGenerate\(\)|createStrategyAdvisorGenerateJson\(\)|createGptStrategistGenerateJson\(\{\}/.test(src), "no model client without a logger");
});

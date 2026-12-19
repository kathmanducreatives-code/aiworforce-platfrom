// LISA V2.2 · THE PRODUCTION FACT MODEL — grounded extraction through the SHARED model client.
//
// No second model client: the stage is `evidence_extraction` in gptModelRouter (Luna, effort none),
// the call goes through gptStructured with ONE attempt (`noTransientRetry`), and its cost is priced
// by the shared model cost model. The worst case reserved before the call is:
//
//   input  ≤ ceil(prompt characters / 3) tokens   (conservative; English averages ~4 chars/token)
//   output ≤ the output ceiling (EXTRACTION_MAX_OUTPUT_TOKENS)
//
// at the model's list price. An unpriced or expired model returns null → the meter refuses the call
// (fail-closed). Nothing here runs unless a SourceReader is wired, which lisa-monitor does only when
// LISA_SOURCE_READING_ENABLED=true.

import { gptStructured, type GptDeps } from "../gptProvider.ts";
import { routeModel } from "../gptModelRouter.ts";
import { canonicalModelId, MODEL_PRICES, priceExpired } from "../modelCostModel.ts";
import type { FactModel } from "./sourceReading.ts";

export const CHARS_PER_TOKEN_FLOOR = 3;

/** Worst-case USD for a call of this size on `model`; null when the model is unpriced or expired. */
export function worstCaseModelUsd(model: string, promptChars: number, maxOutputTokens: number, now: Date): number | null {
  const p = MODEL_PRICES[canonicalModelId(model)];
  if (!p || priceExpired(p, now)) return null;
  const input = Math.ceil(Math.max(0, promptChars) / CHARS_PER_TOKEN_FLOOR);
  return (input * p.input_per_1m + Math.max(0, maxOutputTokens) * p.output_per_1m) / 1_000_000;
}

export function sharedFactModel(i: { deps?: GptDeps; now: () => Date }): FactModel {
  const route = routeModel("evidence_extraction");
  return {
    model: route.model,
    worstCaseUsd: (chars, maxOut) => worstCaseModelUsd(route.model, chars, maxOut, i.now()),
    async extract({ system, user, schema, maxTokens }) {
      const r = await gptStructured<unknown>({
        purpose: route.stage, system, user, // D1: EXTRACTION_SCHEMA is already { name, schema }. Wrapping it again sent
        // json_schema.schema = { name, schema: {...} } (not a JSON Schema), so OpenAI refused every source
        // reading since 2026-12-09 (http_error) and no hosted signal could ever carry extracted facts.
        schema: { name: schema.name, schema: schema.schema as unknown as Record<string, unknown> },
        model: route.model, reasoningEffort: route.reasoning_effort, tier: route.tier, routing_reason: route.reason,
        temperature: 0, maxTokens, noTransientRetry: true,
      }, i.deps ?? {});
      if (r.ok) {
        const t = r.telemetry;
        return { ok: true, value: r.value, usd: t?.estimated_cost_usd ?? null, input_tokens: t?.input_tokens ?? null, output_tokens: t?.output_tokens ?? null };
      }
      // Sent unless the call never left (no key, body refused before sending).
      const sent = r.attempts > 0 && r.code !== "no_api_key" && r.code !== "request_build_failed";
      return { ok: false, code: r.code, sent, usd: null, input_tokens: null, output_tokens: null };
    },
  };
}

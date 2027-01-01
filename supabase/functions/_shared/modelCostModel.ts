// WHAT A MODEL CALL COST, AND HOW WE KNOW.
//
// ── THE STATE THIS REPLACES ─────────────────────────────────────────────────
//
// Nothing. Neither transport read `usage` off a response — not
// `prompt_tokens`, not `completion_tokens`, not the cached-input count — and no
// model spend of any kind was recorded anywhere. A run could be audited for
// Apify dollars down to the cent and could not answer "what did the models
// cost?" at all.
//
// That is why the routing question could not be settled by measurement. Every
// claim about which model to use was an argument about prices nobody was
// tracking against volumes nobody had counted.
//
// ── PROVENANCE, THE SAME FOUR GRADES AS PROVIDER COST ───────────────────────
//
// OpenAI returns exact token counts and does NOT return a charge. So a model
// call is `event_priced` by construction: computed from counts the provider
// itself reported and a price table we hold. That is a stronger position than
// the Apify side — where the row count is ours too — and it is still not
// `provider_reported`, because no dollar figure came from OpenAI.
//
// A model this table does not price is `unknown`, never zero. Adding a model to
// the router without adding it here should make the cost disappear from the
// audit, loudly, rather than quietly read as free.
//
// ── CACHED INPUT IS NOT A ROUNDING DETAIL ───────────────────────────────────
//
// Luna prices cached input at $0.02/1M against $0.20 uncached — a 10x
// difference — and every stage in this pipeline resends a large, stable system
// prompt. Pricing cached tokens at the full rate would overstate the model bill
// by more than the difference between two candidate models, which is exactly
// the decision this telemetry exists to inform.
//
// PURE. No network, no database, no clock.

import type { ExecutionCost } from "./executionLedger.ts";
import { runtimeModelPrice } from "./terraPolicy.ts";

export const MODEL_COST_MODEL_VERSION = "model-cost-model-v1" as const;

/** USD per 1,000,000 tokens. */
export interface ModelPrice {
  input_per_1m: number;
  /** Charged for the portion of input the provider served from its cache. */
  cached_input_per_1m: number;
  output_per_1m: number;
  /**
   * Charged for input the provider WROTE to its cache (30-minute retention),
   * when it bills writes separately. GPT-5.6 and later do: 1.25x the input rate
   * (OpenAI prompt-caching guide, read 2026-10-28; 12-hour writes are 2.5x).
   * Absent means writes are priced as ordinary input — today's behaviour for
   * every model priced before this field existed.
   */
  cache_write_per_1m?: number;
  /**
   * WHERE THE MONEY IS ACTUALLY BILLED.
   *
   * Not decoration. `google/gemini-3-flash-preview` reaches us through the
   * Lovable gateway, and a gateway's rate need not equal the model vendor's
   * published one — so "the provider charges $X" is not evidence about what
   * this system pays. Recording the billing surface is what makes a price
   * checkable against an invoice instead of against a blog post.
   */
  billed_by?: "openai" | "anthropic" | "google" | "lovable_gateway";
  /** Where the figure came from, so a wrong one is traceable to its source. */
  price_source?: string;
  /** When it was last confirmed. A price with no date is a rumour. */
  effective?: string;
  /**
   * A PROMOTIONAL PRICE ENDS. After this date (inclusive of the next day) the
   * entry no longer prices calls: they read `unknown`, which the run budget
   * bounds, instead of being billed at a rate the vendor stopped charging.
   */
  valid_until?: string;
  /**
   * LONG-PROMPT SURCHARGE. When a request's input exceeds `above_input_tokens`,
   * the WHOLE request bills input-side rates (input, cached, cache write) times
   * `input_mult` and output times `output_mult` (OpenAI GPT-6.1: >272K → 2x / 1.5x;
   * Claude Haiku 5.5: >100K → 5x / 5x).
   */
  long_context?: { above_input_tokens: number; input_mult: number; output_mult: number };
}

/**
 * MODELS THIS SYSTEM CAN SELECT AND CANNOT PRICE.
 *
 * ── WHY THIS LIST EXISTS RATHER THAN A GUESS ───────────────────────────────
 *
 * Every one of these is reachable in production today. None has a price here,
 * and none is given one, because the calls go through the Lovable gateway whose
 * billing need not match any vendor's list price — a number copied from a
 * pricing page would look authoritative and be unverifiable, which is worse
 * than an honest gap.
 *
 * So they price as `unknown`, NEVER as `$0`. `priceModelCall` already draws
 * that distinction; `modelSpendCeiling` counts them in `unpriced_calls`; and
 * `ModelCallCollector`'s run budget bounds them by TOKENS AND CALLS instead,
 * which needs no price to work. Unknown cost is contained, not ignored.
 *
 * To retire an entry: take the real figure from a Lovable/Anthropic invoice,
 * add it to `MODEL_PRICES` with `billed_by`, `price_source` and `effective`,
 * and delete the name here. The test that reads this list will then require it.
 */
export const UNPRICED_MODELS: Readonly<Record<string, string>> = Object.freeze({
  "google/gemini-3-flash-preview":
    "chat, orchestration, agent execution and Company Brain — billed via the Lovable gateway",
  "google/gemini-2.5-flash-lite":
    "the helper tier — billed via the Lovable gateway",
  "openai/gpt-5-mini":
    "aiProvider's alternate-family fallback — billed via the Lovable gateway",
});

/**
 * The published list prices, as supplied 2026-08-21.
 *
 * KEYED ON THE BARE MODEL ID. Both transports are normalised into this shape
 * before lookup: one sends `gpt-4.1`, the other `openai/gpt-5.6-luna`, and a
 * table that had to know about both prefixes would be a table with two answers
 * for one model.
 *
 * Worth reading side by side, because it contradicts the intuition that a newer
 * model is a cheaper one:
 *
 *     gpt-4.1        $2.00 in / $8.00 out
 *     gpt-5.6-terra  $2.00 in / $12.00 out   ← 1.5x the OUTPUT of 4.1
 *     gpt-5.6-luna   $0.20 in / $1.20 out    ← 10x / 6.7x cheaper than 4.1
 *
 * So moving the planning stages from 4.1 to Terra would RAISE the model bill,
 * and moving them to Luna would cut it hard. Which of those is right depends on
 * whether a cheaper planner buys a worse Apify pool — a question this module
 * makes measurable and does not answer.
 */
export const MODEL_PRICES: Readonly<Record<string, ModelPrice>> = Object.freeze({
  // Cache-write rates for the GPT-5.6 family added 2026-11-11 from the same
  // page (1.25x input, 30-minute writes). Without them a reported write was
  // billed as ordinary input — 20% low.
  "gpt-5.6-luna": {
    input_per_1m: 0.20, cached_input_per_1m: 0.02, output_per_1m: 1.20, cache_write_per_1m: 0.25,
    billed_by: "openai", price_source: "OpenAI pricing page, developers.openai.com/api/docs/pricing", effective: "2026-11-11",
  },
  "gpt-5.6-terra": {
    input_per_1m: 2.00, cached_input_per_1m: 0.20, output_per_1m: 12.00, cache_write_per_1m: 2.50,
    billed_by: "openai", price_source: "OpenAI pricing page, developers.openai.com/api/docs/pricing", effective: "2026-11-11",
  },
  // CORRECTED 2026-11-11: this entry read $5 / $0.50 / $30. The published price
  // is $4 / $0.40 / $20 — a PROMOTIONAL rate "available until November 30,
  // 2026", with no post-promotion price published. So the entry expires: after
  // that date Sol calls price as `unknown` (bounded by the run budget) until a
  // human records the new rate. Sol is not routed today.
  "gpt-5.6-sol": {
    input_per_1m: 4.00, cached_input_per_1m: 0.40, output_per_1m: 20.00, cache_write_per_1m: 5.00,
    billed_by: "openai", price_source: "OpenAI pricing page (promotional)", effective: "2026-11-11", valid_until: "2026-11-30",
  },
  // ── THE GPT-6 FAMILY (`AGENTORY_GPT_MODEL_FAMILY=gpt-6`) ────────────────
  //
  // Priced BEFORE it can be routed to: an unpriced model counts $0 against the
  // spend ceiling (`unpriced_calls`), so routing to it first would take every
  // call out of budget enforcement. OpenAI model pages, read 2026-10-28.
  // gpt-6.1-sol bills 2x input / 1.5x output for a whole request above 272K
  // input tokens; no Agentory prompt is within 5x of that, so it is not modelled.
  "gpt-6-luna": {
    input_per_1m: 0.10, cached_input_per_1m: 0.01, output_per_1m: 0.50, cache_write_per_1m: 0.125,
    billed_by: "openai", price_source: "published list price", effective: "2026-10-28",
  },
  "gpt-6.1-sol": {
    input_per_1m: 2.00, cached_input_per_1m: 0.10, output_per_1m: 10.00, cache_write_per_1m: 2.50,
    billed_by: "openai", price_source: "published list price", effective: "2026-11-11",
    long_context: { above_input_tokens: 272_000, input_mult: 2, output_mult: 1.5 },
  },
  // GPT-6.1 TERRA, verified 2026-11-11 on developers.openai.com/api/docs/models/gpt-6.1-terra
  // and /pricing. Priced here so a routed Terra call is `event_priced` and the
  // spend ceiling counts it. Pricing a model does NOT route to it: routing is
  // gated separately (modelRoutePolicy / terraPolicy), and is off by default.
  "gpt-6.1-terra": {
    input_per_1m: 1.00, cached_input_per_1m: 0.05, output_per_1m: 5.00, cache_write_per_1m: 1.25,
    billed_by: "openai", price_source: "OpenAI model page + pricing page", effective: "2026-11-11",
    long_context: { above_input_tokens: 272_000, input_mult: 2, output_mult: 1.5 },
  },
  "gpt-4.1": { input_per_1m: 2.00, cached_input_per_1m: 0.50, output_per_1m: 8.00 },
  "gpt-4.1-mini": { input_per_1m: 0.40, cached_input_per_1m: 0.10, output_per_1m: 1.60 },

  // ── THE ONE MODEL BILLED DIRECTLY BY ANTHROPIC ───────────────────────────
  //
  // Everything else here is a gateway model, which is why the neighbouring
  // UNPRICED_MODELS list refuses to price them: the Lovable gateway's rate need
  // not equal a vendor's published one, so a figure copied from a pricing page
  // would look authoritative and be unverifiable.
  //
  // THIS ONE IS DIFFERENT, and the difference is what makes the price legitimate.
  // `aiProvider` has two transports — `lovable-ai` via ai.gateway.lovable.dev,
  // and `anthropic` via api.anthropic.com using ANTHROPIC_API_KEY. This id is
  // `ANTHROPIC_MODEL`, used ONLY on the direct transport, so Anthropic invoices
  // it at their list price and the published number IS the billing basis.
  //
  // Confirmed against a real production call on 2026-09-10: the first Scribe
  // generation (task 20fc24e7) recorded provider "anthropic", model
  // claude-haiku-4-5-20251001, 3153 in / 308 out.
  //
  // KEYED ON THE EXACT DATED ID, deliberately, unlike the OpenAI entries whose
  // bare ids let `canonicalModelId` prefix-match dated snapshots. A future
  // `claude-haiku-4-5-<newdate>` may not carry today's rate, and prefix matching
  // would bill it silently at this one. An unrecognised snapshot prices as
  // `unknown` instead, which is visible in `unpriced_calls`.
  "claude-haiku-4-5-20251001": {
    // cache_write: Anthropic's 5-minute cache-write rate (1.25x), re-verified 2026-11-11.
    input_per_1m: 1.00, cached_input_per_1m: 0.10, output_per_1m: 5.00, cache_write_per_1m: 1.25,
    billed_by: "anthropic",
    price_source: "Anthropic published API pricing, platform.claude.com/docs/en/about-claude/pricing " +
      "(Claude Haiku 4.5: $1/MTok base input, $0.10/MTok cache hits, $5/MTok output)",
    effective: "2026-09-10",
  },
  // CLAUDE HAIKU 5.5 — directly billed by Anthropic, verified 2026-11-11 on
  // platform.claude.com/docs/en/about-claude/pricing and models/overview (API id
  // `claude-haiku-5-5`, a pinned snapshot). Priced for the benchmark and for
  // accounting; not routed by any task today.
  "claude-haiku-5-5": {
    input_per_1m: 0.10, cached_input_per_1m: 0.01, output_per_1m: 0.50, cache_write_per_1m: 0.125,
    billed_by: "anthropic", price_source: "Anthropic published API pricing", effective: "2026-11-11",
    long_context: { above_input_tokens: 100_000, input_mult: 5, output_mult: 5 },
  },
});

// ── IMAGE MODELS ────────────────────────────────────────────────────────────
//
// GPT image models bill by TOKEN, in three classes a text price cannot express:
// text input (the prompt), image input (reference images — none today) and
// image output (the picture). Their own table, so a text rate can never be
// applied to an image token or the other way round.
//
// DIRECTLY BILLED. `imageProvider` calls api.openai.com with OPENAI_API_KEY —
// no gateway between us and the vendor — so OpenAI's published rate IS the
// billing basis, the same reason `claude-haiku-4-5-20251001` may be priced and
// the gateway models may not.
//
// A model that is not listed has no price and is never read as a sibling:
// `gpt-image-1-mini` at `gpt-image-1`'s rate would be five times too much.
// Retired models stay listed, so their old ledger rows can still be explained.

/** USD per 1,000,000 tokens, per class. */
export interface ImageModelPrice {
  text_input_per_1m: number;
  cached_text_input_per_1m: number;
  image_input_per_1m: number;
  cached_image_input_per_1m: number;
  image_output_per_1m: number;
  billed_by: "openai";
  price_source: string;
  effective: string;
}

const OPENAI_IMAGE_PRICE_SOURCE =
  "OpenAI published API pricing, developers.openai.com/api/docs/pricing (Standard, per 1M tokens)";

export const IMAGE_MODEL_PRICES: Readonly<Record<string, ImageModelPrice>> = Object.freeze({
  "gpt-image-1": {
    text_input_per_1m: 5.00, cached_text_input_per_1m: 1.25,
    image_input_per_1m: 10.00, cached_image_input_per_1m: 2.50,
    image_output_per_1m: 40.00,
    billed_by: "openai", price_source: OPENAI_IMAGE_PRICE_SOURCE, effective: "2026-09-11",
  },
  "gpt-image-1-mini": {
    text_input_per_1m: 2.00, cached_text_input_per_1m: 0.20,
    image_input_per_1m: 2.50, cached_image_input_per_1m: 0.25,
    image_output_per_1m: 8.00,
    billed_by: "openai", price_source: OPENAI_IMAGE_PRICE_SOURCE, effective: "2026-09-11",
  },
  "gpt-image-1.5": {
    text_input_per_1m: 5.00, cached_text_input_per_1m: 1.25,
    image_input_per_1m: 8.00, cached_image_input_per_1m: 2.00,
    image_output_per_1m: 32.00,
    billed_by: "openai", price_source: OPENAI_IMAGE_PRICE_SOURCE, effective: "2026-09-11",
  },
  // The 2.x family is listed at one rate. Read 2027-01-01 from OpenAI's pricing page through a search index, and the same
  // in the public LiteLLM price list; the page itself could not be opened from here. Check it before the first paid run.
  "gpt-image-2": {
    text_input_per_1m: 5.00, cached_text_input_per_1m: 1.25,
    image_input_per_1m: 8.00, cached_image_input_per_1m: 2.00,
    image_output_per_1m: 30.00,
    billed_by: "openai", price_source: OPENAI_IMAGE_PRICE_SOURCE, effective: "2027-01-01",
  },
  "gpt-image-2.5-sunburst": {
    text_input_per_1m: 5.00, cached_text_input_per_1m: 1.25,
    image_input_per_1m: 8.00, cached_image_input_per_1m: 2.00,
    image_output_per_1m: 30.00,
    billed_by: "openai", price_source: OPENAI_IMAGE_PRICE_SOURCE, effective: "2027-01-01",
  },
  "gpt-image-2.5-flare": {
    text_input_per_1m: 5.00, cached_text_input_per_1m: 1.25,
    image_input_per_1m: 8.00, cached_image_input_per_1m: 2.00,
    image_output_per_1m: 30.00,
    billed_by: "openai", price_source: OPENAI_IMAGE_PRICE_SOURCE, effective: "2027-01-01",
  },
  "gpt-image-2.6-sunburst": {
    text_input_per_1m: 5.00, cached_text_input_per_1m: 1.25,
    image_input_per_1m: 8.00, cached_image_input_per_1m: 2.00,
    image_output_per_1m: 30.00,
    billed_by: "openai", price_source: OPENAI_IMAGE_PRICE_SOURCE, effective: "2027-01-01",
  },
  "gpt-image-2.6-flare": {
    text_input_per_1m: 5.00, cached_text_input_per_1m: 1.25,
    image_input_per_1m: 8.00, cached_image_input_per_1m: 2.00,
    image_output_per_1m: 30.00,
    billed_by: "openai", price_source: OPENAI_IMAGE_PRICE_SOURCE, effective: "2027-01-01",
  },
});

/** A dated snapshot bills as its base model. Any other unlisted name stays itself, and has no price. */
export function canonicalImageModelId(model: string): string {
  const bare = String(model ?? "").trim().replace(/^[a-z0-9_-]+[/:]/i, "");
  if (IMAGE_MODEL_PRICES[bare]) return bare;
  const base = bare.replace(/-\d{4}-\d{2}-\d{2}$/, "");
  return IMAGE_MODEL_PRICES[base] ? base : bare;
}

/** Token counts from an images response, split by class as the provider reports them. */
export interface ImageModelUsage {
  input_tokens: number | null;
  text_input_tokens: number | null;
  image_input_tokens: number | null;
  output_tokens: number | null;
}

/**
 * Read `usage` off an images response.
 *
 * Absent usage is reported as nulls — "the provider told us nothing" — which
 * `priceImageCall` refuses to turn into a price, exactly as `priceModelCall`
 * refuses to turn a missing count into a free call.
 */
export function readImageUsage(raw: unknown): ImageModelUsage {
  const u = (raw && typeof raw === "object"
    ? (raw as { usage?: Record<string, unknown> }).usage
    : null) ?? {};
  const d = (u.input_tokens_details ?? {}) as Record<string, unknown>;
  return {
    input_tokens: nonNeg(u.input_tokens),
    text_input_tokens: nonNeg(d.text_tokens),
    image_input_tokens: nonNeg(d.image_tokens),
    output_tokens: nonNeg(u.output_tokens),
  };
}

/**
 * What this image call cost, from the provider's own counts.
 *
 * Input the provider did not attribute to text or image is priced at the IMAGE
 * rate — the higher of the two. For a ceiling, overstating a few prompt tokens
 * is the safe direction; understating a reference image is not. Prompts are
 * text today, so a provider that splits the counts is priced exactly.
 */
export function priceImageCall(i: {
  model: string;
  usage: ImageModelUsage;
}): ExecutionCost & { model_id: string } {
  const model_id = canonicalImageModelId(i.model);
  const price = IMAGE_MODEL_PRICES[model_id];
  if (!price || (i.usage.input_tokens == null && i.usage.output_tokens == null)) {
    return { actual_usd: null, estimated_usd: null, source: "unknown", model_id };
  }
  const input = i.usage.input_tokens ?? 0;
  const text = Math.min(i.usage.text_input_tokens ?? 0, input);
  const image = Math.min(i.usage.image_input_tokens ?? 0, Math.max(0, input - text));
  const unattributed = Math.max(0, input - text - image);
  const output = i.usage.output_tokens ?? 0;
  const usd =
    (text / 1_000_000) * price.text_input_per_1m +
    ((image + unattributed) / 1_000_000) * price.image_input_per_1m +
    (output / 1_000_000) * price.image_output_per_1m;
  return { actual_usd: null, estimated_usd: round6(usd), source: "event_priced", model_id };
}

/**
 * Strip the vendor prefix and any dated suffix from a model id.
 *
 * `openai/gpt-5.6-luna`, `openai:gpt-4.1` and `gpt-4.1-2025-04-14` are the same
 * model billed at the same rate, and three ids for one price is three chances
 * to miss one.
 */
export function canonicalModelId(model: string): string {
  const bare = String(model ?? "").trim().replace(/^[a-z0-9_-]+[/:]/i, "");
  if (MODEL_PRICES[bare]) return bare;
  // A dated snapshot bills as its base model. Longest known prefix wins, so
  // `gpt-4.1-mini-2025-04-14` cannot be read as `gpt-4.1`.
  const match = Object.keys(MODEL_PRICES)
    .filter((id) => bare.startsWith(id))
    .sort((a, b) => b.length - a.length)[0];
  return match ?? bare;
}

/** Token counts as the provider reported them. */
export interface ModelUsage {
  input_tokens: number | null;
  /** The cached SUBSET of `input_tokens`, never additional to it. */
  cached_input_tokens: number | null;
  output_tokens: number | null;
  /**
   * The SUBSET of `input_tokens` written to the provider's cache, when the
   * provider reports it (`cache_write_tokens`). Absent when not reported.
   */
  cache_write_input_tokens?: number;
  /** Of those, written with 12-hour retention (2x the 30-minute write rate). */
  cache_write_12h_tokens?: number;
  /**
   * The SUBSET of `output_tokens` spent on hidden reasoning, when reported
   * (`completion_tokens_details.reasoning_tokens`). Already billed inside output;
   * carried so a router change that adds reasoning is visible in telemetry.
   */
  reasoning_tokens?: number;
}

const nonNeg = (v: unknown): number | null => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.trunc(n) : null;
};

/**
 * Read usage off an OpenAI-shaped response.
 *
 * Both transports speak chat-completions, so one reader serves both. The cached
 * count lives in `prompt_tokens_details.cached_tokens`; its absence means "none
 * cached", which is what a provider that does not report caching looks like and
 * also what a genuine cache miss looks like. Those are indistinguishable from
 * here, and pricing them the same way — at the full input rate — is the
 * conservative direction.
 */
export function readModelUsage(raw: unknown): ModelUsage {
  const u = (raw && typeof raw === "object"
    ? (raw as { usage?: Record<string, unknown> }).usage
    : null) ?? {};
  const details = (u.prompt_tokens_details ?? u.input_tokens_details) as
    Record<string, unknown> | undefined;
  // Cache WRITES, reported by GPT-5.6 and later. Only carried when present,
  // so a response that does not report them reads exactly as before.
  const writes = nonNeg(details?.cache_write_tokens);
  const writeDetails = details?.cache_write_tokens_details as Record<string, unknown> | undefined;
  const writes12h = nonNeg(writeDetails?.ttl_12h_tokens);
  const outDetails = (u.completion_tokens_details ?? u.output_tokens_details) as Record<string, unknown> | undefined;
  const reasoning = nonNeg(outDetails?.reasoning_tokens);
  // ANTHROPIC'S SHAPE IS DIFFERENT: `input_tokens` EXCLUDES cache reads and
  // cache writes, which arrive as separate ADDITIONAL counts. Folded into the
  // OpenAI convention here (cached and written are subsets of input), or a
  // cached Claude call would be billed as if those tokens were never sent.
  if ("cache_read_input_tokens" in u || "cache_creation_input_tokens" in u) {
    const base = nonNeg(u.input_tokens);
    const read = nonNeg(u.cache_read_input_tokens) ?? 0;
    const created = nonNeg(u.cache_creation_input_tokens) ?? 0;
    return {
      input_tokens: base == null && !read && !created ? null : (base ?? 0) + read + created,
      cached_input_tokens: read,
      output_tokens: nonNeg(u.output_tokens),
      ...(created ? { cache_write_input_tokens: created } : {}),
    };
  }
  return {
    input_tokens: nonNeg(u.prompt_tokens) ?? nonNeg(u.input_tokens),
    cached_input_tokens: nonNeg(details?.cached_tokens) ?? 0,
    output_tokens: nonNeg(u.completion_tokens) ?? nonNeg(u.output_tokens),
    ...(writes ? { cache_write_input_tokens: writes } : {}),
    ...(writes && writes12h ? { cache_write_12h_tokens: Math.min(writes12h, writes) } : {}),
    ...(reasoning ? { reasoning_tokens: reasoning } : {}),
  };
}

const round6 = (n: number) => Number(n.toFixed(6));

/** True once a promotional entry's `valid_until` day has passed (UTC). */
export function priceExpired(price: ModelPrice, now: Date): boolean {
  if (!price.valid_until) return false;
  const end = Date.parse(`${price.valid_until}T23:59:59.999Z`);
  return Number.isFinite(end) && now.getTime() > end;
}

/** Is this model priced (and not expired) in the static table? Routing refuses unpriced models. */
export function isModelPriced(model: string, now: Date = new Date()): boolean {
  const p = MODEL_PRICES[canonicalModelId(model)];
  return !!p && !priceExpired(p, now);
}

/**
 * What this model call cost.
 *
 * `cached_input_tokens` is treated as a SUBSET of `input_tokens` — the OpenAI
 * contract — so the uncached portion is the difference. Adding them would
 * double-count the cheap half and overstate a Luna call by up to 10%.
 *
 * An unknown model returns `unknown`, not zero: a model nobody priced is a hole
 * in the audit and must look like one.
 */
export function priceModelCall(i: {
  model: string;
  usage: ModelUsage;
  /** For promotional-price expiry; defaults to the current time. */
  now?: Date;
}): ExecutionCost & { model_id: string } {
  const model_id = canonicalModelId(i.model);
  // A feature-flagged model (GPT-6.1 Terra) is priced from operator config so
  // the spend ceiling counts it; unconfigured, it stays `unknown`, never $0.
  const price: ModelPrice | null = MODEL_PRICES[model_id] ?? runtimeModelPrice(model_id);
  if (!price || priceExpired(price, i.now ?? new Date())) {
    return { actual_usd: null, estimated_usd: null, source: "unknown", model_id };
  }
  // NO USAGE REPORTED IS NOT A FREE CALL.
  //
  // A failed call — a 429, a timeout, a transport fault — parses no body and so
  // reports no counts. Pricing that as `event_priced: $0` would state that we
  // know it cost nothing, on the same provenance grade as a figure computed
  // from real counts. During an outage every row would read as a priced, free
  // call and the model bill would look untouched while nothing worked.
  //
  // `readModelUsage` already draws this distinction — "a response with no usage
  // reports nothing, not zero cost" — and this is the same rule one layer down.
  if (i.usage.input_tokens == null && i.usage.output_tokens == null) {
    return { actual_usd: null, estimated_usd: null, source: "unknown", model_id };
  }
  const input = i.usage.input_tokens ?? 0;
  const cached = Math.min(i.usage.cached_input_tokens ?? 0, input);
  // Writes are a SUBSET of the uncached input. A model with no write rate
  // prices them as ordinary input, which is the sum this always computed.
  const writes = price.cache_write_per_1m == null ? 0 : Math.min(i.usage.cache_write_input_tokens ?? 0, Math.max(0, input - cached));
  const writes12h = Math.min(i.usage.cache_write_12h_tokens ?? 0, writes);
  const uncached = Math.max(0, input - cached - writes);
  const output = i.usage.output_tokens ?? 0;
  // The long-prompt surcharge applies to the WHOLE request once input crosses it.
  const lc = price.long_context && input > price.long_context.above_input_tokens ? price.long_context : null;
  const im = lc?.input_mult ?? 1, om = lc?.output_mult ?? 1;

  const usd =
    (uncached / 1_000_000) * price.input_per_1m * im +
    (cached / 1_000_000) * price.cached_input_per_1m * im +
    (writes / 1_000_000) * (price.cache_write_per_1m ?? price.input_per_1m) * im +
    // A 12-hour write is billed at twice the 30-minute write rate.
    (writes12h / 1_000_000) * (price.cache_write_per_1m ?? 0) * im +
    (output / 1_000_000) * price.output_per_1m * om;

  // NEVER `provider_reported`: OpenAI returns counts, not a charge. The counts
  // are theirs, the prices are ours, and `event_priced` says exactly that.
  return { actual_usd: null, estimated_usd: round6(usd), source: "event_priced", model_id };
}

/**
 * Every field one model call is accounted for by.
 *
 * The logical ROLE is separate from the model, deliberately. "What did mission
 * compilation cost this month" and "what did Luna cost this month" are
 * different questions, and a routing change makes the second one useless for
 * answering the first.
 */
export interface ModelCallTelemetry {
  version: typeof MODEL_COST_MODEL_VERSION;
  /** The stage's name in the routing policy — never the model's name. */
  role: string;
  /** What actually ran, canonicalised. */
  model: string;
  /** As sent. Null for a model that takes no effort parameter. */
  reasoning_effort: string | null;
  input_tokens: number | null;
  cached_input_tokens: number | null;
  output_tokens: number | null;
  estimated_cost_usd: number | null;
  /** Only ever set if a provider begins reporting a charge. */
  actual_cost_usd: number | null;
  cost_source: ExecutionCost["source"];
  latency_ms: number;
  /** Why a cheaper or primary choice was not used. Null on the ordinary path. */
  fallback_reason: string | null;
  /** Reasoning subset of output, when reported. Logged; not a ledger column. */
  reasoning_tokens?: number;
}

export function buildModelTelemetry(i: {
  role: string;
  model: string;
  reasoning_effort?: string | null;
  usage: ModelUsage;
  latency_ms: number;
  fallback_reason?: string | null;
}): ModelCallTelemetry {
  const cost = priceModelCall({ model: i.model, usage: i.usage });
  return {
    version: MODEL_COST_MODEL_VERSION,
    role: i.role,
    model: cost.model_id,
    reasoning_effort: i.reasoning_effort ?? null,
    input_tokens: i.usage.input_tokens,
    cached_input_tokens: i.usage.cached_input_tokens,
    output_tokens: i.usage.output_tokens,
    // `ExecutionCost` leaves these optional; the telemetry record does not.
    // Absent is `null` — "not known" — never an omitted field a reader would
    // have to guess about.
    estimated_cost_usd: cost.estimated_usd ?? null,
    actual_cost_usd: cost.actual_usd ?? null,
    cost_source: cost.source,
    latency_ms: i.latency_ms,
    fallback_reason: i.fallback_reason ?? null,
    ...(i.usage.reasoning_tokens ? { reasoning_tokens: i.usage.reasoning_tokens } : {}),
  };
}

/** Roll a run's model calls into one line. Pure; derived, never stored twice. */
export function summarizeModelSpend(calls: readonly ModelCallTelemetry[]): {
  calls: number;
  input_tokens: number;
  cached_input_tokens: number;
  output_tokens: number;
  estimated_cost_usd: number;
  by_role: Record<string, { calls: number; estimated_cost_usd: number }>;
  by_model: Record<string, { calls: number; estimated_cost_usd: number }>;
  unpriced_calls: number;
} {
  const by_role: Record<string, { calls: number; estimated_cost_usd: number }> = {};
  const by_model: Record<string, { calls: number; estimated_cost_usd: number }> = {};
  let input = 0, cached = 0, output = 0, usd = 0, unpriced = 0;
  for (const c of calls) {
    input += c.input_tokens ?? 0;
    cached += c.cached_input_tokens ?? 0;
    output += c.output_tokens ?? 0;
    usd += c.estimated_cost_usd ?? 0;
    if (c.cost_source === "unknown") unpriced++;
    for (const [bucket, key] of [[by_role, c.role], [by_model, c.model]] as const) {
      const b = bucket[key] ?? { calls: 0, estimated_cost_usd: 0 };
      b.calls++;
      b.estimated_cost_usd = round6(b.estimated_cost_usd + (c.estimated_cost_usd ?? 0));
      bucket[key] = b;
    }
  }
  return {
    calls: calls.length,
    input_tokens: input, cached_input_tokens: cached, output_tokens: output,
    estimated_cost_usd: round6(usd),
    by_role, by_model, unpriced_calls: unpriced,
  };
}

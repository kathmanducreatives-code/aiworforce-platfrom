// IMAGE GENERATION, BEHIND AN INTERFACE.
//
// ── WHY AN INTERFACE FOR ONE IMPLEMENTATION ─────────────────────────────────
//
// Content depends on `ImageGenerationProvider`, not on OpenAI. The same rule
// `aiProvider` already follows for text, where `generateText` hides two
// transports behind one call and the caller never names either. Hard-coding
// `api.openai.com` through the Content path would mean a second provider is a
// Content rewrite rather than one more implementation of this.
//
// ── ACCOUNTING IS NOT OPTIONAL ──────────────────────────────────────────────
//
// `onImageCall` is the same seam shape as `onModelCall`. Four separate times a
// provider call in this codebase reported nothing because the seam existed and
// nothing was passed to it — aiProvider, leadStrategy, chat-respond, and
// run-agent's generic path. An image is the most expensive single call Content
// can make, so it reports before it is allowed to be convenient.
//
// ── AND THE PRICE IS NOT INVENTED ───────────────────────────────────────────
//
// GPT image models bill by token, and the images response reports the tokens.
// So an image is priced the way a text call is: the provider's own counts times
// OpenAI's published per-class rates (`IMAGE_MODEL_PRICES`, sourced and dated),
// recorded as `event_priced`. That is what makes it count toward the spend
// ceiling — which sums `estimated_cost_usd` — instead of sitting in the ledger
// as `unknown` while the most expensive call Content makes went uncounted.
// (Production, 2026-09-11: two gpt-image-1 calls, both `null / unknown`.)
//
// Order of evidence, never a guess:
//   1. reported usage x published rate           -> event_priced
//   2. no usage, `OPENAI_IMAGE_USD_PER_IMAGE` set -> event_priced at that rate
//   3. neither                                    -> unknown — never free

import type { ModelCallTelemetry } from "./modelCostModel.ts";
import {
  MODEL_COST_MODEL_VERSION, priceImageCall, readImageUsage, type ImageModelUsage,
} from "./modelCostModel.ts";
import { type ImageModelChoice, type ImageSize, resolveImageModel } from "./imageModels.ts";

export const IMAGE_PROVIDER_VERSION = "image-provider-v2" as const;

export const OPENAI_IMAGE_PRICE_ENV = "OPENAI_IMAGE_USD_PER_IMAGE";

export interface ImageGenerationRequest {
  prompt: string;
  size?: ImageSize;
  /** The checked choice (imageModels.ts). Absent: read from the environment, and refused there if unusable. */
  choice?: ImageModelChoice;
  /** When this request must be over. Default two minutes from now. */
  deadline?: number;
  /** Attribution for the ledger. Never sent to the provider. */
  workspaceId: string;
  taskId?: string | null;
}

export interface ImageCallTelemetry {
  provider: string;
  model: string;
  images: number;
  latency_ms: number;
  size: string;
  /** As the provider reported them. Null when it reported none — NOT zero. */
  input_tokens: number | null;
  output_tokens: number | null;
  /** From usage x published rate, else a configured per-image price, else null. NOT zero. */
  estimated_cost_usd: number | null;
  cost_source: "event_priced" | "unknown";
  failure_code: string | null;
}

export interface ImageGenerationResult {
  ok: boolean;
  /** Raw bytes. The caller persists them; this never touches storage. */
  bytes: Uint8Array | null;
  contentType: string;
  width: number | null;
  height: number | null;
  provider: string;
  model: string;
  /** The provider's own URL, kept as provenance only — these expire. */
  sourceUrl: string | null;
  error: string | null;
  errorCode: string | null;
  /**
   * What is known about money when there is no picture.
   *   none       the provider turned the request away before doing any work
   *   uncertain  the work may have been done: a timeout, a lost connection, a server error
   * Absent on success.
   */
  charge?: "none" | "uncertain";
}

export interface ImageProviderDeps {
  sleep?: (ms: number) => Promise<void>;
  /** Reports every attempt, success or failure. A failed call was still paid for. */
  onImageCall?: (telemetry: ImageCallTelemetry, ok: boolean) => void;
  fetchImpl?: typeof fetch;
  readEnv?: (key: string) => string | undefined;
}

export interface ImageGenerationProvider {
  readonly name: string;
  available(): boolean;
  generate(req: ImageGenerationRequest, deps?: ImageProviderDeps): Promise<ImageGenerationResult>;
}

function env(deps: ImageProviderDeps | undefined, key: string): string | undefined {
  const read = deps?.readEnv
    ?? ((k: string) => (globalThis as { Deno?: { env: { get(k: string): string | undefined } } })
      .Deno?.env.get(k));
  return read(key);
}

/** A finite positive price, or null. Zero is not a price — it is a claim of free. */
export function resolveImagePrice(read?: (k: string) => string | undefined): number | null {
  const r = read ?? ((k: string) => (globalThis as { Deno?: { env: { get(k: string): string | undefined } } })
    .Deno?.env.get(k));
  const n = Number(String(r(OPENAI_IMAGE_PRICE_ENV) ?? "").trim());
  return Number.isFinite(n) && n > 0 ? n : null;
}

const OPENAI_IMAGES_ENDPOINT = "https://api.openai.com/v1/images/generations";

/**
 * OpenAI's own message and code out of its error envelope — "You have no
 * credits remaining… (credit_balance_exhausted)" rather than a JSON blob. The
 * raw text, trimmed, when the body is not that envelope.
 */
export function providerErrorMessage(body: string): string {
  try {
    const e = (JSON.parse(body) as { error?: { message?: unknown; code?: unknown; type?: unknown } }).error;
    const msg = typeof e?.message === "string" ? e.message.trim() : "";
    const code = typeof e?.code === "string" ? e.code : typeof e?.type === "string" ? e.type : "";
    if (msg) return code ? `${msg} (${code})` : msg;
  } catch { /* not JSON */ }
  return body.replace(/\s+/g, " ").trim().slice(0, 300);
}

export const IMAGE_TIMEOUT_MS = 120_000;
/** One more try, and only after an answer that says no work was done. */
export const IMAGE_MAX_ATTEMPTS = 2;
const MAX_RETRY_WAIT_MS = 10_000;
/** Not worth a second try with less time than this left: it would end as an uncertain charge. */
const MIN_ATTEMPT_MS = 45_000;

/** A 429 for an empty balance or a used-up quota will say the same thing again. */
const OUT_OF_MONEY = /insufficient_quota|credit_balance_exhausted|billing/i;

/**
 * IS IT SAFE TO SEND THE SAME IMAGE REQUEST AGAIN? OpenAI's image endpoint documents no idempotency key, so a second
 * request is a second image. It is sent only when the first was turned away at the door: a rate limit, or "overloaded".
 * A 500, a gateway error, a timeout and a dropped connection all leave open whether a picture was made and billed.
 */
export function afterRefusal(status: number, body: string): { charge: "none" | "uncertain"; retry: boolean } {
  if (status === 429) return { charge: "none", retry: !OUT_OF_MONEY.test(body) };
  if (status === 503) return { charge: "none", retry: true };
  if (status >= 400 && status < 500 && status !== 408 && status !== 409) return { charge: "none", retry: false };
  return { charge: "uncertain", retry: false };
}

/** The picture's own size, from its header. What was asked for is not evidence of what came back. */
export function pngSize(b: Uint8Array): { width: number; height: number } | null {
  if (b.length < 24 || b[0] !== 0x89 || b[1] !== 0x50 || b[2] !== 0x4e || b[3] !== 0x47 || String.fromCharCode(...b.slice(12, 16)) !== "IHDR") return null;
  const v = new DataView(b.buffer, b.byteOffset);
  return { width: v.getUint32(16), height: v.getUint32(20) };
}

/**
 * OpenAI images. The first implementation, not the contract.
 *
 * Returns BYTES, never a URL: GPT image models always answer with base64, and a provider's own URL would expire.
 * Every attempt is reported on its own, so two attempts are two ledger rows.
 */
export function createOpenAIImageProvider(): ImageGenerationProvider {
  return {
    name: "openai",

    available(): boolean {
      return !!env(undefined, "OPENAI_API_KEY");
    },

    async generate(req: ImageGenerationRequest, deps: ImageProviderDeps = {}): Promise<ImageGenerationResult> {
      const read = (k: string) => env(deps, k);
      const key = read("OPENAI_API_KEY"), size: ImageSize = req.size ?? "1024x1024", price = resolveImagePrice(deps.readEnv);
      const chosen = req.choice ? { ok: true as const, choice: req.choice } : resolveImageModel(read, new Date());
      const model = chosen.ok ? chosen.choice.model : chosen.model ?? "";

      const report = (started: number, ok: boolean, failure: string | null, usage?: ImageModelUsage) => {
        // Priced from the provider's own counts whenever it gave them, picture or not. Without counts or an
        // operator's price the cost is unknown, never zero.
        const byUsage = usage ? priceImageCall({ model, usage }) : null;
        const cost: number | null = byUsage && byUsage.source === "event_priced"
          ? byUsage.estimated_usd ?? null
          : ok && price !== null ? Number(price.toFixed(6)) : null;
        deps.onImageCall?.({
          provider: "openai", model, images: ok ? 1 : 0, latency_ms: Date.now() - started, size,
          input_tokens: usage?.input_tokens ?? null, output_tokens: usage?.output_tokens ?? null,
          estimated_cost_usd: cost, cost_source: cost !== null ? "event_priced" : "unknown", failure_code: failure,
        }, ok);
      };
      const failed = (error: string, errorCode: string, charge: "none" | "uncertain"): ImageGenerationResult => ({
        ok: false, bytes: null, contentType: "image/png", width: null, height: null,
        provider: "openai", model, sourceUrl: null, error, errorCode, charge,
      });

      // Nothing is sent, so nothing is reported: a ledger row would claim a call that was never made.
      if (!chosen.ok) return failed("No usable image model is configured", chosen.problem, "none");
      if (!key) return failed("OPENAI_API_KEY is not configured", "not_configured", "none");

      const doFetch = deps.fetchImpl ?? fetch;
      const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
      const deadline = req.deadline ?? Date.now() + IMAGE_TIMEOUT_MS;

      for (let attempt = 1; ; attempt++) {
        const started = Date.now(), ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), Math.max(0, deadline - started));
        try {
          const res = await doFetch(OPENAI_IMAGES_ENDPOINT, {
            method: "POST", signal: ctrl.signal,
            headers: { "Authorization": `Bearer ${key}`, "Content-Type": "application/json" },
            body: JSON.stringify({ model, prompt: req.prompt, size, quality: chosen.choice.quality, output_format: "png", n: 1 }),
          });

          if (!res.ok) {
            const body = (await res.text()).slice(0, 600), after = afterRefusal(res.status, body);
            report(started, false, `http_${res.status}`);
            const asked = Number(res.headers.get("retry-after")), wait = Number.isFinite(asked) && asked > 0 ? asked * 1000 : 2_000;
            if (after.retry && attempt < IMAGE_MAX_ATTEMPTS && wait <= MAX_RETRY_WAIT_MS && Date.now() + wait + MIN_ATTEMPT_MS <= deadline) {
              await sleep(wait);
              continue;
            }
            // The provider's OWN words, not its JSON envelope — this reaches a person.
            return failed(`OpenAI images ${res.status}: ${providerErrorMessage(body)}`, `http_${res.status}`, after.charge);
          }

          const json = await res.json() as { data?: Array<{ b64_json?: string }>; usage?: Record<string, unknown> };
          // THE PROVIDER'S OWN COUNTS — read before anything else can fail, so a call that returned usage but no
          // image is still accounted for.
          const usage = readImageUsage(json), b64 = json?.data?.[0]?.b64_json;
          if (!b64) {
            report(started, false, "no_image_returned", usage);
            return failed("provider returned no image data", "no_image_returned", "uncertain");
          }
          let bytes: Uint8Array;
          try { bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)); } catch { bytes = new Uint8Array(); }
          if (bytes[0] !== 0x89 || bytes[1] !== 0x50) {
            report(started, false, "not_a_png", usage);
            return failed("the provider's answer was not a PNG image", "not_a_png", "uncertain");
          }
          report(started, true, null, usage);
          const real = pngSize(bytes), [w, h] = size.split("x").map(Number);
          return {
            ok: true, bytes, contentType: "image/png", width: real?.width ?? w, height: real?.height ?? h,
            provider: "openai", model, sourceUrl: null, error: null, errorCode: null,
          };
        } catch (e) {
          const late = ctrl.signal.aborted;
          report(started, false, late ? "timeout" : "network_error");
          return late
            ? failed("The image did not arrive in time.", "timeout", "uncertain")
            : failed(`image fetch failed: ${String(e).slice(0, 200)}`, "network_error", "uncertain");
        } finally {
          clearTimeout(timer);
        }
      }
    },
  };
}

/**
 * The configured provider.
 *
 * One place decides, server-side. The frontend asks for an image; it never
 * names a provider, a model or a size, and no key is ever within its reach.
 */
export function resolveImageProvider(): ImageGenerationProvider {
  return createOpenAIImageProvider();
}

// ── AN IMAGE CALL IS A MODEL CALL ───────────────────────────────────────────
//
// The first version of `generate-content-image` wrote its own `insert` into
// `lead_execution_calls`. It omitted `reason`, which is NOT NULL with no
// default, so both production canary rows were rejected and the failure was
// visible only as a `console.warn`. The ledger had a canonical writer the whole
// time; going around it is what lost the rows.
//
// Routing through `recordModelCall` puts image spend in `lead_model_calls` —
// the view every model-spend query and the USD ceiling already read — instead
// of a second, private accounting of the most expensive call Content can make.
//
// TOKEN COUNTS ARE WHAT THE PROVIDER REPORTED. GPT image models bill by token
// and return the counts, so they go on the row like any model call's. A
// response without usage leaves them null — `ExecutionCounts`' rule: null
// means unknown, and zero would claim a call that consumed nothing.

/** The routing role images occupy. Never the model's name. */
export const IMAGE_MODEL_ROLE = "content_visual" as const;

export function imageTelemetryToModelTelemetry(t: ImageCallTelemetry): ModelCallTelemetry {
  return {
    version: MODEL_COST_MODEL_VERSION,
    role: IMAGE_MODEL_ROLE,
    model: t.model,
    // Images take no effort parameter, and `size` is not one — it is recorded
    // on the ledger row's own metadata instead of being disguised as one.
    reasoning_effort: null,
    input_tokens: t.input_tokens,
    cached_input_tokens: null,
    output_tokens: t.output_tokens,
    estimated_cost_usd: t.estimated_cost_usd,
    // Never set: OpenAI reports no charge on the images endpoint, and the
    // database refuses `actual_cost_usd` from anything but `provider_reported`.
    actual_cost_usd: null,
    cost_source: t.cost_source,
    latency_ms: t.latency_ms,
    fallback_reason: null,
  };
}

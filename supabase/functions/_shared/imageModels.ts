// WHICH IMAGE MODEL MAY RUN, AND WHAT IT ACCEPTS.
//
// The model used to be a default in the code. The provider shut that model down, and every image failed after the
// request had been sent. Now there is no default: an operator names a model, and a name that is unknown, retired or
// not priced is refused here, before a draft is touched or a provider is called.
//
// Identifiers, sizes, qualities and shutdown dates: OpenAI's own OpenAPI file and SDK types
// (github.com/openai/openai-openapi, github.com/openai/openai-python), read 2027-01-01.
// Prices: IMAGE_MODEL_PRICES in modelCostModel.ts.
//
//   OPENAI_IMAGE_MODEL              required. One of IMAGE_MODELS.
//   OPENAI_IMAGE_QUALITY            low | medium | high. Default medium.
//   OPENAI_IMAGE_MAX_USD_PER_IMAGE  what one image is reserved at. Default 0.25.
//
// PURE.

import { canonicalImageModelId, IMAGE_MODEL_PRICES } from "./modelCostModel.ts";

export const OPENAI_IMAGE_MODEL_ENV = "OPENAI_IMAGE_MODEL";
export const OPENAI_IMAGE_QUALITY_ENV = "OPENAI_IMAGE_QUALITY";
export const OPENAI_IMAGE_RESERVE_ENV = "OPENAI_IMAGE_MAX_USD_PER_IMAGE";

/** The shapes the product offers: square, landscape, portrait. Every listed model accepts all three. */
export const IMAGE_SIZES = ["1024x1024", "1536x1024", "1024x1536"] as const;
export type ImageSize = (typeof IMAGE_SIZES)[number];
/** `xhigh` and `max` exist on newer models. They are not offered until their cost has been measured. */
export const IMAGE_QUALITIES = ["low", "medium", "high"] as const;
export type ImageQuality = (typeof IMAGE_QUALITIES)[number];

export interface ImageModelSpec { provider: "openai"; /** First day it no longer answers. */ shuts_down: string | null }

export const IMAGE_MODELS: Readonly<Record<string, ImageModelSpec>> = Object.freeze({
  "gpt-image-2.6-sunburst": { provider: "openai", shuts_down: null },
  "gpt-image-2.6-flare": { provider: "openai", shuts_down: null },
  "gpt-image-2.5-sunburst": { provider: "openai", shuts_down: null },
  "gpt-image-2.5-sunburst-2026-09-08": { provider: "openai", shuts_down: null },
  "gpt-image-2.5-flare": { provider: "openai", shuts_down: null },
  "gpt-image-2.5-flare-2026-09-08": { provider: "openai", shuts_down: null },
  "gpt-image-2": { provider: "openai", shuts_down: "2027-02-10" },
  "gpt-image-2-2026-04-21": { provider: "openai", shuts_down: "2027-02-10" },
  "gpt-image-1.5": { provider: "openai", shuts_down: "2026-12-01" },
  "gpt-image-1-mini": { provider: "openai", shuts_down: "2026-12-01" },
  "chatgpt-image-latest": { provider: "openai", shuts_down: "2026-12-01" },
  "gpt-image-1": { provider: "openai", shuts_down: "2026-10-23" },
  "dall-e-3": { provider: "openai", shuts_down: "2026-05-12" },
  "dall-e-2": { provider: "openai", shuts_down: "2026-05-12" },
});

/**
 * Larger than the dearest offered image is expected to cost, so parallel requests cannot pass a ceiling together.
 * An assumption until the first measured images: `reserve_exceeded` is logged when a real one costs more.
 */
export const DEFAULT_RESERVE_USD = 0.25;

export interface ImageModelChoice { model: string; quality: ImageQuality; reserve_usd: number }
export type ImageModelProblem = "not_chosen" | "unknown_model" | "retired" | "no_price" | "bad_quality" | "bad_reserve";
export type ImageModelResult = { ok: true; choice: ImageModelChoice } | { ok: false; problem: ImageModelProblem; model: string | null };

export const isImageSize = (v: unknown): v is ImageSize => IMAGE_SIZES.includes(v as ImageSize);

export function resolveImageModel(read: (k: string) => string | undefined, now: Date): ImageModelResult {
  const model = (read(OPENAI_IMAGE_MODEL_ENV) ?? "").trim();
  const no = (problem: ImageModelProblem): ImageModelResult => ({ ok: false, problem, model: model || null });
  if (!model) return no("not_chosen");
  const spec = Object.hasOwn(IMAGE_MODELS, model) ? IMAGE_MODELS[model] : null;
  if (!spec) return no("unknown_model");
  if (spec.shuts_down && now.getTime() >= Date.parse(spec.shuts_down)) return no("retired");
  if (!IMAGE_MODEL_PRICES[canonicalImageModelId(model)]) return no("no_price");
  const quality = (read(OPENAI_IMAGE_QUALITY_ENV) ?? "").trim() || "medium";
  if (!IMAGE_QUALITIES.includes(quality as ImageQuality)) return no("bad_quality");
  const raw = (read(OPENAI_IMAGE_RESERVE_ENV) ?? "").trim(), reserve = raw ? Number(raw) : DEFAULT_RESERVE_USD;
  // A mistyped reservation stops images rather than reserving nothing.
  if (!Number.isFinite(reserve) || reserve <= 0) return no("bad_reserve");
  return { ok: true, choice: { model, quality: quality as ImageQuality, reserve_usd: reserve } };
}

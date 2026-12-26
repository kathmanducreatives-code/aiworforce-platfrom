// The two outcomes of an asynchronous Apify run that are NOT a plain error (V5 Phase C).
// Dependency-free on purpose: every step module (canonical, signals, discovery, website pages)
// imports these, and apifyRuns.ts imports those modules' prices — a cycle otherwise.

/** The charge state a failed run's receipt reached (apifyRuns.ts `ChargeState`). */
type ChargeState = "estimated" | "reserved" | "provider_reported" | "settled" | "unknown";

/** Thrown when a run outlives this request: the next request with the same plan adopts it. */
export class RunPending extends Error {
  override name = "RunPending";
  constructor(readonly actorKey: string, readonly runId: string | null, readonly status: string, readonly reservedUsd: number) {
    super(runId ? `${actorKey} run ${runId} is still ${status}; it will be adopted by the next request` : `${actorKey} is being started by another request`);
  }
}

/** A run that ended FAILED / ABORTED / TIMED-OUT. Its receipt was still read (it may have billed). */
export class RunFailed extends Error {
  override name = "RunFailed";
  constructor(readonly actorKey: string, readonly runId: string, readonly status: string, readonly chargedUsd: number | null, readonly charge: ChargeState) {
    super(`${actorKey} run ${runId} ended ${status}`);
  }
}

/** For a step's catch: a run still going is not a failure — it propagates to the request (202). */
export function rethrowPending(e: unknown): void {
  if (e instanceof RunPending) throw e;
}

/**
 * A provider REFUSED the call before anything ran (apifyInvoker/apifyRuns `ApifyRefusal`: not on
 * the allowlist, no reviewed build, bad input, the ledger said no, or the provider answered the
 * start with a definite 4xx). Its reservation is released, so it bought nothing. Matched by name:
 * this module stays dependency-free.
 */
export const isProviderRefusal = (e: unknown): boolean =>
  (e as Error)?.name === "ApifyRefusal" && (e as { earlierChargeUncertain?: boolean }).earlierChargeUncertain !== true;
/** The ledger refused because an EARLIER start of this step may have bought: its worst case stands. */
const earlierUncertain = (e: unknown): boolean => (e as { earlierChargeUncertain?: boolean })?.earlierChargeUncertain === true;

/**
 * What a failed step cost: $0 for a refusal (nothing started, reservation released), the run's
 * own receipt when it was read, else its worst case (a start that may have bought).
 */
export const failedChargeUsd = (e: unknown, worstUsd: number): number =>
  isProviderRefusal(e) ? 0
    : e instanceof RunFailed && e.chargedUsd !== null && e.charge !== "unknown" ? e.chargedUsd : worstUsd;

// ── SAFE FAILURE REASONS (D1 2026-12-23) ─────────────────────────────────────────────────────
// The AmericanMaid run reported only "company lookup failed (ApifyRefusal)": the provider's own
// answer (why it refused) was thrown away, so the cause could not be diagnosed. The reason is now
// carried, after removing anything that could be a credential or personal data.
const REASON_MAX = 240;
const REDACTIONS: [RegExp, string][] = [
  [/apify_api_[A-Za-z0-9]+/g, "[token]"],
  [/\b(?:sb_secret_|sb_publishable_|sk-|sk_live_|sk_test_|pk_live_|rk_live_)[A-Za-z0-9_-]+/g, "[key]"],
  [/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi, "$1 [redacted]"],
  [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]+/g, "[jwt]"],
  [/((?:token|apikey|api_key|key|secret|password|auth)[\w-]*["']?\s*[:=]\s*["']?)[^\s"'&,;}]+/gi, "$1[redacted]"],
  [/(https?:\/\/[^\s?#"']+)\?[^\s#"']*/gi, "$1?[query]"],
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[email]"],
  // Long opaque ids/secrets mix letters AND digits; hyphenated words ("not-enough-usage-to-run-paid-actor") are kept.
  [/\b(?=[A-Za-z0-9_-]*\d)(?=[A-Za-z0-9_-]*[A-Za-z])[A-Za-z0-9_-]{32,}\b/g, "[id]"],
];
/** A provider message made safe to show and store: no credentials, emails, query strings or long ids. */
export function safeProviderMessage(raw: unknown): string {
  let t = Array.from(String(raw ?? ""), (ch) => (ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127 ? " " : ch)).join("").replace(/\s+/g, " ").trim();
  for (const [re, to] of REDACTIONS) t = t.replace(re, to);
  return t.length > REASON_MAX ? `${t.slice(0, REASON_MAX - 1)}…` : t;
}
/** "ApifyRefusal: apify refused the start (403): actor-is-not-rented — …" — the error class and its safe reason. */
export function failureDetail(e: unknown): string {
  const name = (e as Error)?.name || "error";
  const msg = safeProviderMessage((e as Error)?.message ?? "");
  return msg && msg !== name ? `${name}: ${msg}` : name;
}
/** How a failed step's spend was counted, in words that match `failedChargeUsd`. */
export const chargeNote = (e: unknown): string =>
  isProviderRefusal(e) ? "refused before it ran; nothing was charged"
    : earlierUncertain(e) ? "an earlier start's charge is still unknown, so its worst case is counted"
    : e instanceof RunFailed && e.chargedUsd !== null && e.charge !== "unknown" ? "counted at its receipt"
    : "counted at its worst case";
/**
 * Apify's own answer to a refused call — `{"error":{"type":"…","message":"…"}}` — as
 * "type — message", made safe (`safeProviderMessage`). A non-JSON body is kept, made safe.
 */
export function apifyErrorMessage(body: string): string {
  let type = "", message = "";
  try {
    const e = (JSON.parse(body) as { error?: { type?: unknown; message?: unknown } })?.error;
    type = typeof e?.type === "string" ? e.type : "";
    message = typeof e?.message === "string" ? e.message : "";
  } catch { /* not JSON */ }
  return safeProviderMessage(type || message ? [type, message].filter(Boolean).join(" — ") : body);
}

// ── WHAT A PERSON CAN DO ABOUT IT (pilot stage 1, 2026-12-26) ────────────────────────────────
// Apify refused a check with "Too many outstanding invoices"; the screen said only "company
// records: refused". A provider problem now travels as one plain message with its next step.
export type ProviderProblemCode = "billing" | "key_rejected" | "rate_limited" | "actor_unavailable" | "budget" | "charge_uncertain" | "refused" | "failed";
export interface ProviderProblem {
  provider: string; step: string; code: ProviderProblemCode;
  /** The provider's own words, made safe (`safeProviderMessage`). */
  detail: string;
  /** What to do next, in plain words. */
  action: string;
  /** Whether anything may have been charged by the failed call. */
  charged: "no" | "unknown";
}
const PROBLEM_ACTION: Record<ProviderProblemCode, string> = {
  billing: "Check billing in the Apify account whose key is connected to this workspace, then plan again.",
  key_rejected: "Connect a working Apify key in Integrations, then plan again.",
  rate_limited: "Wait a few minutes, then plan again.",
  actor_unavailable: "The provider tool is not available to this Apify account. Check its access in Apify.",
  budget: "Raise the limit for this check, or select fewer companies.",
  charge_uncertain: "Check this run in Apify before trying again: it may have been charged.",
  refused: "Nothing ran. Fix the cause, then plan again.",
  failed: "Plan again later. Completed steps are not bought twice.",
};
/** One failed or refused provider step, classified from its already-safe reason. */
export function providerProblem(i: { step: string; stopped: string; detail?: string | null; provider?: string }): ProviderProblem {
  // Only the provider's words: the wrapping ("ApifyRefusal: … (403):", "; nothing was charged") is ours.
  const raw = safeProviderMessage(i.detail || i.stopped);
  const status = Number(/refused the start \((\d{3})\)/.exec(raw)?.[1] ?? 0);
  const said = raw.replace(/^.*?refused the start \(\d{3}\):\s*/, "").replace(/^\w+(?:Refusal|Error|Failed):\s*/, "")
    .replace(/;\s*(?:refused before it ran|counted at|an earlier start).*$/, "").trim();
  const refused = /ApifyRefusal|refused the start/.test(raw) || i.stopped === "refused";
  const code: ProviderProblemCode =
    i.stopped === "budget" || /ledger refused .*(?:budget|cap|ceiling|limit)|exceeds the remaining|worst case .* exceeds/i.test(raw) ? "budget"
    : i.stopped === "charge_uncertain" || /charge_uncertain/.test(raw) ? "charge_uncertain"
    : status === 402 || /invoice|billing|payment|not-enough-usage|usage[- ]hard[- ]limit|platform-feature-disabled|insufficient/i.test(said) ? "billing"
    : status === 401 || /token.*(?:invalid|not valid)|user-or-token-not-found|authentication/i.test(said) ? "key_rejected"
    : status === 429 || /rate[- ]limit/i.test(said) ? "rate_limited"
    : /not-rented|actor-is-not|not found/i.test(said) || status === 404 ? "actor_unavailable"
    : refused ? "refused" : "failed";
  return { provider: i.provider ?? "Apify", step: i.step, code, detail: said || "no reason was given", action: PROBLEM_ACTION[code],
    charged: code === "budget" || refused && code !== "charge_uncertain" ? "no" : "unknown" };
}

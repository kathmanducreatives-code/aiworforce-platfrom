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

/** A refusal before anything started (apifyInvoker.ts `ApifyRefusal`, read by name: no import cycle). */
export const refusedBeforeStart = (e: unknown): boolean =>
  (e as { name?: unknown })?.name === "ApifyRefusal" && (e as { startedNothing?: unknown }).startedNothing === true;

/**
 * What a failed step cost: $0 for a refusal before any start (the ledger holds nothing for it), the
 * run's own receipt when it was read, else its worst case.
 */
export const failedChargeUsd = (e: unknown, worstUsd: number): number =>
  refusedBeforeStart(e) ? 0 : e instanceof RunFailed && e.chargedUsd !== null && e.charge !== "unknown" ? e.chargedUsd : worstUsd;

/**
 * Why a step failed, for its run report: the error's kind AND its message (the run sheet of the
 * D1 AmericanMaid run kept only "ApifyRefusal", so the cause was lost). Bounded, one line, and with
 * anything token-shaped removed: provider messages never carry the key, but this is the last gate.
 */
const REASON_MAX = 240;
const REDACTIONS: [RegExp, string][] = [
  [/apify_api_[A-Za-z0-9]+/g, "[token]"],
  [/\b(?:sb_secret_|sb_publishable_|sk-|sk_live_|sk_test_|pk_live_|rk_live_)[A-Za-z0-9_-]+/g, "[key]"],
  [/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi, "$1 [redacted]"],
  [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]+/g, "[jwt]"],
  [/((?:token|apikey|api_key|key|secret|password|auth)[\w-]*["']?\s*[:=]\s*["']?)[^\s"'&,;}]+/gi, "$1[redacted]"],
  [/(https?:\/\/[^\s?#"']+)\?[^\s#"']*/gi, "$1?[query]"],
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[email]"],
  // Long opaque ids/secrets mix letters AND digits. Hyphenated words are KEPT: Apify's error type
  // "not-enough-usage-to-run-paid-actor" (34 chars) is the cause the owner needs to see (2026-12-23).
  [/\b(?=[A-Za-z0-9_-]*\d)(?=[A-Za-z0-9_-]*[A-Za-z])[A-Za-z0-9_-]{32,}\b/g, "[id]"],
];
/** A provider message made safe to show and store: no credentials, emails, query strings or long ids. */
export function safeProviderMessage(raw: unknown): string {
  let t = Array.from(String(raw ?? ""), (ch) => (ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127 ? " " : ch)).join("").replace(/\s+/g, " ").trim();
  for (const [re, to] of REDACTIONS) t = t.replace(re, to);
  return t.length > REASON_MAX ? `${t.slice(0, REASON_MAX - 1)}…` : t;
}
export function failureReason(e: unknown): string {
  const name = String((e as { name?: unknown })?.name ?? "error").slice(0, 40);
  const msg = safeProviderMessage((e as { message?: unknown })?.message ?? "");
  return msg ? `${name}: ${msg}` : name;
}

/** The "stopped" note of a failed paid step: why, and what it cost. */
export const failureNote = (what: string, e: unknown, chargedUsd: number): string =>
  `${what} failed (${failureReason(e)}); ${refusedBeforeStart(e) ? "refused before any run started, $0 charged" : `counted at $${chargedUsd.toFixed(4)}`}, not retried`;

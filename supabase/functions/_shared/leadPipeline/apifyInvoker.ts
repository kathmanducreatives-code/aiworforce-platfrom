// The pipeline's Apify invoker: a synchronous actor run, bounded three ways.
//
//   allowlist   only the actors this pipeline priced (canonical.ts, signals.ts);
//               anything else is refused before a request is made
//   USD cap     maxTotalChargeUsd = the run's worst case (Apify stops a
//               pay-per-event actor at the cap) and maxItems
//   no retry    one request; a timeout or 5xx is thrown to the caller, which
//               counts the worst case and stops that step (it may have billed)
//
// The token goes in the Authorization header, never in a URL (URLs are logged).
// Apify has no idempotency key: the caller's ledger key is the guard, and this
// invoker refuses a key it has already run in the same process.

import type { ActorInvoker, ActorRun } from "../discoveryProviders/adapters/apify.ts";
import type { FetchLike } from "../discoveryProviders/http.ts";
import { COMPANY_RECORD_ACTOR } from "./canonical.ts";
import { SIGNAL_ACTORS, worstCaseUsd } from "./signals.ts";
import { reviewedBuild, unknownInputKeys } from "./actorBuilds.ts";
import { apifyErrorMessage } from "./runErrors.ts";

/**
 * The Website Content Crawler is billed by COMPUTE (memory × time), not per result, so
 * `maxTotalChargeUsd` does not bound it. Its run is bounded instead by memory and timeout:
 * worst case = memory (GB) × timeout (h) × the compute-unit price. The CU price is an
 * ASSUMPTION (Apify publishes it per plan) — it must be checked against the account's plan,
 * and the first approved run's billed usage, before this estimate is trusted. MRLE Phase 1.
 */
/** harvestapi/linkedin-company-search in short mode (V2 card `apify_linkedin_company_search`). */
export const COMPANY_SEARCH_ACTOR = Object.freeze({ key: "apify_linkedin_company_search", actorId: "harvestapi/linkedin-company-search", perItemUsd: 0.002, perStartUsd: 0.001 });

export const WEBSITE_PAGES_RUN =Object.freeze({ memoryMb: 1024, timeoutS: 120, assumedUsdPerComputeUnit: 0.4 });
export const WEBSITE_PAGES_WORST_USD = Math.ceil((WEBSITE_PAGES_RUN.memoryMb / 1024) * (WEBSITE_PAGES_RUN.timeoutS / 3600) * WEBSITE_PAGES_RUN.assumedUsdPerComputeUnit * 1e5) / 1e5;
/**
 * BOUNDED WEBSITE BATCHES (ATLAS provider readiness, 2026-12-10). One crawler run reads at most
 * 100 pages (the invoker's maxItems ceiling), so companies are read in batches of whole companies
 * (≤3 pages each → 33 per run). Every batch is its own compute-bounded run, priced at the run worst
 * case and counted against the SAME approval and spending cap — never assumed to fit in one run.
 */
export const WEBSITE_PAGES_PER_RUN = 100;
export const WEBSITE_PAGES_PER_COMPANY = 3;
export const WEBSITE_COMPANIES_PER_RUN = Math.floor(WEBSITE_PAGES_PER_RUN / WEBSITE_PAGES_PER_COMPANY);
export const websiteRunsFor = (companies: number) => companies > 0 ? Math.ceil(companies / WEBSITE_COMPANIES_PER_RUN) : 0;
export const websiteWorstUsd = (companies: number) => Math.round(websiteRunsFor(companies) * WEBSITE_PAGES_WORST_USD * 1e6) / 1e6;

export const PIPELINE_ACTORS: Readonly<Record<string, { actorId: string; perItemUsd: number; perStartUsd: number; emptyUsd: number; memoryMb?: number; timeoutS?: number }>> = Object.freeze({
  [COMPANY_RECORD_ACTOR.key]: { actorId: COMPANY_RECORD_ACTOR.actorId, perItemUsd: COMPANY_RECORD_ACTOR.perItemUsd, perStartUsd: COMPANY_RECORD_ACTOR.perStartUsd, emptyUsd: 0 },
  [SIGNAL_ACTORS.profilePosts.key]: SIGNAL_ACTORS.profilePosts,
  [SIGNAL_ACTORS.companyPosts.key]: SIGNAL_ACTORS.companyPosts,
  [SIGNAL_ACTORS.jobs.key]: SIGNAL_ACTORS.jobs,
  // Company-first discovery (industry / size / location filters, never a concept query).
  // Prices are the V2 catalogue card's, re-read from Apify on 2026-11-20: $0.001 start,
  // $0.002 per SHORT-mode company (the mode compiled here). Planning uses it only when
  // LEAD_PIPELINE_COMPANY_SEARCH is on (strategy.ts `companySearch`).
  [COMPANY_SEARCH_ACTOR.key]: { actorId: COMPANY_SEARCH_ACTOR.actorId, perItemUsd: COMPANY_SEARCH_ACTOR.perItemUsd, perStartUsd: COMPANY_SEARCH_ACTOR.perStartUsd, emptyUsd: 0 },
  // First-party pages for business-model verification (businessModelCheck.ts): compute-bounded.
  apify_website_content: { actorId: "apify/website-content-crawler", perItemUsd: 0, perStartUsd: WEBSITE_PAGES_WORST_USD, emptyUsd: 0,
    memoryMb: WEBSITE_PAGES_RUN.memoryMb, timeoutS: WEBSITE_PAGES_RUN.timeoutS },
});

export class ApifyRefusal extends Error { override name = "ApifyRefusal"; }

/**
 * run-sync answers that mean NO RUN WAS CREATED, so nothing was charged. Every other failure may
 * have billed: 400 is also how run-sync reports a run that started and failed (`run-failed`).
 */
const SYNC_REFUSED = new Set([401, 402, 403, 404]);

export function pipelineApifyInvoker(deps: { token: string; fetch: FetchLike; timeoutMs?: number; baseUrl?: string }): ActorInvoker & { runs: { actorKey: string; status: number | null; items: number; capUsd: number }[] } {
  const done = new Set<string>();
  const runs: { actorKey: string; status: number | null; items: number; capUsd: number }[] = [];
  const base = deps.baseUrl ?? "https://api.apify.com";
  const invoke = async (actorKey: string, input: Record<string, unknown>, opts: { maxItems: number; idempotencyKey: string }): Promise<ActorRun> => {
    const a = PIPELINE_ACTORS[actorKey];
    if (!a) throw new ApifyRefusal(`actor ${actorKey} is not on the pipeline allowlist`);
    if (done.has(opts.idempotencyKey)) throw new ApifyRefusal(`run ${opts.idempotencyKey} was already started (no repeats)`);
    if (!Number.isInteger(opts.maxItems) || opts.maxItems < 1 || opts.maxItems > 100) throw new ApifyRefusal("maxItems must be 1–100");
    // The SAME reviewed build and input schema the asynchronous runs pin (actorBuilds.ts): the ICP walk
    // and the LEAD_PIPELINE_SYNC_RUNS rollback never run a publisher's unreviewed new version.
    const build = reviewedBuild(actorKey);
    if (!build || build.actorId !== a.actorId) throw new ApifyRefusal(`actor ${actorKey} has no reviewed build`);
    const unknown = unknownInputKeys(actorKey, input);
    if (unknown.length) throw new ApifyRefusal(`input field(s) ${unknown.join(", ")} are not in ${a.actorId} build ${build.build}'s schema`);
    done.add(opts.idempotencyKey);
    const capUsd = worstCaseUsd({ key: actorKey, ...a }, opts.maxItems);
    const q = new URLSearchParams({ build: build.build, maxItems: String(opts.maxItems), maxTotalChargeUsd: capUsd.toFixed(5),
      timeout: String(a.timeoutS ?? Math.ceil((deps.timeoutMs ?? 120_000) / 1000)),
      // A compute-billed actor is bounded by its memory and timeout (see WEBSITE_PAGES_RUN).
      ...(a.memoryMb ? { memory: String(a.memoryMb) } : {}) });
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), (deps.timeoutMs ?? 120_000) + 5_000);
    let status: number | null = null;
    try {
      const res = await deps.fetch(`${base}/v2/acts/${a.actorId.replace("/", "~")}/run-sync-get-dataset-items?${q}`, {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${deps.token}` }, body: JSON.stringify(input), signal: ctl.signal,
      });
      status = res.status;
      if (!res.ok) {
        const why = apifyErrorMessage(await res.text().catch(() => ""));
        if (SYNC_REFUSED.has(res.status)) throw new ApifyRefusal(`apify refused the start (${res.status}): ${why}`);
        throw new Error(`apify ${res.status}${why ? `: ${why}` : ""}`);
      }
      const items = await res.json();
      const list = Array.isArray(items) ? items.slice(0, opts.maxItems) : [];
      runs.push({ actorKey, status, items: list.length, capUsd });
      // run-sync does not report the charge: the caller records the estimate (worst case for this many items).
      return { items: list, runId: res.headers.get("x-apify-run-id") ?? undefined };
    } catch (e) {
      runs.push({ actorKey, status, items: 0, capUsd });
      throw e;
    } finally {
      clearTimeout(timer);
    }
  };
  return Object.assign(invoke, { runs });
}

/** Ledger units for Apify: 1 unit = $0.00001 (the ledger counts integers). */
export const APIFY_UNIT_USD = 0.00001;
export const usdToUnits = (usd: number) => Math.ceil(usd / APIFY_UNIT_USD - 1e-6);

/**
 * Durable accounting for Apify runs: each run reserves its worst case in the
 * usage ledger under its idempotency key before it starts. A settled key
 * replays the stored items (a re-run never buys twice); a failed run is marked
 * uncertain (it may have billed) and is never retried; `maxUsd` caps the
 * mission's Apify total across runs and sessions.
 */
export function ledgeredInvoker(invoke: ActorInvoker, ledger: import("../discoveryProviders/budget.ts").UsageLedger, scope: { workspaceId: string; missionId: string; maxUsd: number }): ActorInvoker {
  return async (actorKey, input, opts) => {
    const a = PIPELINE_ACTORS[actorKey];
    if (!a) throw new ApifyRefusal(`actor ${actorKey} is not on the pipeline allowlist`);
    const units = usdToUnits(worstCaseUsd({ key: actorKey, ...a }, opts.maxItems));
    const cap = usdToUnits(scope.maxUsd);
    const r = await ledger.reserve({ workspaceId: scope.workspaceId, missionId: scope.missionId, provider: "apify", key: opts.idempotencyKey, credits: units, providerCap: cap, missionCap: Infinity });
    if (!r.ok) throw Object.assign(new ApifyRefusal(`ledger refused ${actorKey}: ${r.reason}`), { earlierChargeUncertain: r.reason === "charge_uncertain" });
    if (r.replay) return { ...(r.result as ActorRun), chargedUsd: 0 };
    try {
      const run = await invoke(actorKey, input, opts);
      const spent = run.chargedUsd ?? worstCaseUsd({ key: actorKey, ...a }, Math.max(1, run.items.length));
      await ledger.settle(opts.idempotencyKey, Math.min(units, usdToUnits(spent)), { items: run.items, runId: run.runId ?? null });
      return run;
    } catch (e) {
      if (!(e instanceof ApifyRefusal)) await ledger.markUncertain(opts.idempotencyKey); else await ledger.release(opts.idempotencyKey);
      throw e;
    }
  };
}

// One LinkedIn company profile, bounded at the provider: one item, a price cap
// and a time limit are part of the request, so Apify itself stops an overrun.
// One start and no retry. The run id is reported as soon as it exists, because a
// run that started is billed whatever happens to the answer.

import type { ApifyTransport } from "../leadPipeline/apifyRuns.ts";
import { APIFY_START_UNCERTAIN } from "../verifierPurchaseRecovery.ts";
import type { ProviderReceiptNote } from "./authorizedResearch.ts";

/** The actor charges $0.004 a profile plus a start fee of $0.00005 (2026-12-29). */
export const COMPANY_READ_CAP_USD = 0.02;
export const COMPANY_READ_TIMEOUT_S = 60;
const TERMINAL = new Set(["SUCCEEDED", "FAILED", "TIMED-OUT", "ABORTED"]);

export async function readCompanyActor(i: {
  transport: ApifyTransport; actor: string; input: Record<string, unknown>;
  note?: (n: ProviderReceiptNote) => void; now?: () => number;
}): Promise<unknown[]> {
  const now = i.now ?? Date.now;
  const started = await i.transport.start(i.actor, i.input, {
    build: "latest", maxItems: 1, maxTotalChargeUsd: COMPANY_READ_CAP_USD, timeoutS: COMPANY_READ_TIMEOUT_S,
  });
  if (!started.ok) throw new Error(started.definite ? `apify_start_failed: ${started.status}` : `${APIFY_START_UNCERTAIN}: ${started.message}`);
  i.note?.({ apify_run_id: started.runId });

  const deadline = now() + (COMPANY_READ_TIMEOUT_S + 15) * 1000;
  let run: Record<string, unknown> | null = null;
  // Bounded twice: by the clock, and by a count, so an unreadable run cannot spin.
  for (let n = 0; n < 6 && now() < deadline; n++) {
    run = await i.transport.run(started.runId, Math.min(30, Math.max(1, Math.floor((deadline - now()) / 1000))));
    if (run && TERMINAL.has(String(run.status))) break;
  }
  const status = String(run?.status ?? "");
  i.note?.({ usd: typeof run?.usageTotalUsd === "number" ? run.usageTotalUsd : null });
  if (!TERMINAL.has(status)) { await i.transport.abort(started.runId); throw new Error("apify_timeout"); }
  if (status !== "SUCCEEDED") throw new Error(`apify_run_${status.toLowerCase().replace("-", "_")}`);
  const dataset = started.datasetId ?? (typeof run?.defaultDatasetId === "string" ? run.defaultDatasetId : null);
  return dataset ? await i.transport.items(dataset, 1) : [];
}

// ONE APIFY RUN WITH A PRICE LIMIT AND A RESERVATION, for actors whose id comes from configuration and which are therefore
// not on the reviewed allowlist (leadPipeline/apifyInvoker.ts). Reserve, one attempt, settle. The limit is also sent to
// Apify, which stops the run there. Without a limit nothing is sent.

import { canonical, sha256 } from "../discoveryProviders/alexandria/policy.ts";
import type { Meter } from "./gateway.ts";

export interface CappedRun {
  workspace: string; /** For the credit record. */ label: string; actor: string; token: string; input: Record<string, unknown>; maxItems: number;
  /** Dollars. Zero, missing or not a number: the run is not started. */ maxUsd: number; seconds: number; now: Date;
}
export type CappedResult = { ok: true; rows: Record<string, unknown>[]; /** At most. Apify does not report the charge in this answer. */ usd: number } | { ok: false; why: "not_configured" | "no_price_limit" | "no_credit" | "asked_before" | "ledger_unavailable" | "refused" | "charge_unclear"; usd: number };
type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

/** "0.25" → 0.25. Anything else, and anything above five dollars, is zero: it stops the run instead of widening it. */
export const priceLimit = (v: string | undefined): number => /^\d(\.\d{1,4})?$/.test((v ?? "").trim()) && Number(v) <= 5 ? Number(v) : 0;

export async function runCapped(r: CappedRun, d: { meter: Meter; fetch: FetchLike }): Promise<CappedResult> {
  const no = (why: Exclude<CappedResult, { ok: true }>["why"], usd = 0): CappedResult => ({ ok: false, why, usd });
  if (!/^[A-Za-z0-9][\w.-]{1,60}[~/][\w.-]{2,80}$|^[A-Za-z0-9]{10,24}$/.test(r.actor) || !r.token) return no("not_configured");
  if (!(r.maxUsd > 0 && r.maxUsd <= 5) || !Number.isInteger(r.maxItems) || r.maxItems < 1 || r.maxItems > 100 || !(r.seconds >= 10 && r.seconds <= 300)) return no("no_price_limit");
  const key = `capped:${await sha256(`${r.workspace}|${r.actor}|${canonical(r.input)}|${r.now.toISOString().slice(0, 10)}`)}`, held = await d.meter.reserve({ workspace: r.workspace, key, source: r.label, usd: r.maxUsd });
  if (!held.ok) return no(held.reason);
  const q = new URLSearchParams({ maxItems: String(r.maxItems), maxTotalChargeUsd: r.maxUsd.toFixed(5), timeout: String(r.seconds) }), ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), r.seconds * 1000 + 5_000);
  let rows: Record<string, unknown>[] | null = null, free = false;
  try {
    // The token goes in the header: an address ends up in logs.
    const res = await d.fetch(`https://api.apify.com/v2/acts/${r.actor.replace("/", "~")}/run-sync-get-dataset-items?${q}`, { method: "POST", signal: ctl.signal, redirect: "error", headers: { Authorization: `Bearer ${r.token}`, "Content-Type": "application/json" }, body: JSON.stringify(r.input) });
    free = [401, 402, 403, 404].includes(res.status); // refused before a run started
    const body = res.ok ? await res.json() : null; if (Array.isArray(body)) rows = body.filter((x) => x && typeof x === "object" && !Array.isArray(x)).slice(0, r.maxItems);
  } catch { /* sent, and the answer is not known: charged at the limit */ } finally { clearTimeout(timer); }
  await d.meter.settle(held.id, !free, free ? 0 : r.maxUsd).catch(() => false); // not written down: the reservation stays
  return rows ? { ok: true, rows, usd: r.maxUsd } : no(free ? "refused" : "charge_unclear", free ? 0 : r.maxUsd);
}

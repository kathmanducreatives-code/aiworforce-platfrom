// WHO MAY BUY WHAT, and what an answer means. A model may SUGGEST a tool; everything here is decided by code.
// See docs/architecture/alexandria/INTELLIGENCE_ARCHITECTURE.md section 4.

import { type Agent, byId, type Capability, providerOf, worstCase } from "./catalogue.ts";
import { type AlexandriaConfig, purposeFor } from "./config.ts";
import type { PurchaseLedger, ReserveRefusal } from "./ledger.ts";

/** What a person approved: one plan, for one mission, up to a number of credits. */
export interface Approval { workspaceId: string; missionId: string; planHash: string; capabilities: string[]; maxCredits: number; contactAuthorization: boolean; approvedBy: string; approvedAt: string }
export interface CallRequest {
  workspaceId: string; missionId: string; planHash: string; agent: Agent; capability: string;
  options: Record<string, unknown>;
  /** The price the free lookup shows now, when one was made. */
  quotedCredits?: number;
}
export type Refusal =
  | "disabled" | "workspace_not_allowed" | "not_reviewed" | "refused_capability" | "agent_not_allowed" | "product_use_not_allowed" | "customer_use_not_confirmed" | "no_approval"
  | "plan_changed" | "capability_not_approved" | "terms_not_accepted" | "contact_authorization_missing" | "price_changed" | "record_limit_missing" | ReserveRefusal;
export type Admission =
  | { ok: true; capability: Capability; key: string; credits: number; replay: false }
  | { ok: true; capability: Capability; key: string; credits: 0; replay: true; result: unknown; deleteBy: string }
  | { ok: false; reason: Refusal; key?: string };

export const canonical = (v: unknown): string =>
  Array.isArray(v) ? `[${v.map(canonical).join(",")}]`
    : v && typeof v === "object" ? `{${Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => a < b ? -1 : 1).map(([k, x]) => `${JSON.stringify(k)}:${canonical(x)}`).join(",")}}`
    : JSON.stringify(typeof v === "string" ? v.trim().toLowerCase() : v);

export async function sha256(s: string): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
  return [...h].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * The same question has the same hash. The workspace is IN it (two customers never share a purchase);
 * the agent and mission are NOT (LISA and ATLAS asking the same thing buy it once).
 */
export const questionHash = (r: Pick<CallRequest, "workspaceId" | "capability" | "options">): Promise<string> => sha256(`${r.workspaceId}|${r.capability}|${canonical(r.options)}`);

/** The most this call can cost, or null when a per-record tool has no usable limit in the request itself. */
export function maximumCredits(k: Capability, options: Record<string, unknown>): number | null {
  if (k.unit === "call") return k.credits;
  const n = options.limit;
  return typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= k.maxRecords ? worstCase(k, n) : null;
}

/** The checks that cost nothing and touch nothing. Null: allowed so far. */
export function check(r: CallRequest, approval: Approval | null, config: AlexandriaConfig): Refusal | null {
  if (!config.enabled) return "disabled";
  if (!config.workspaces.has(r.workspaceId.toLowerCase())) return "workspace_not_allowed";
  const k = byId(r.capability);
  if (!k) return "not_reviewed";
  if (k.decision !== "pilot") return "refused_capability";
  if (!k.agents.includes(r.agent)) return "agent_not_allowed";
  const customer = purposeFor(config, r.workspaceId) === "customer", provider = providerOf(k.id);
  if (k.productUse === "internal_only" || (k.productUse === "unconfirmed" && customer)) return "product_use_not_allowed";
  if (customer && !config.customerUseConfirmed.has(provider)) return "customer_use_not_confirmed";
  if (!config.termsAccepted.has(provider)) return "terms_not_accepted";
  if (!approval || approval.workspaceId !== r.workspaceId || approval.missionId !== r.missionId || !approval.approvedBy) return "no_approval";
  if (approval.planHash !== r.planHash) return "plan_changed";
  if (!approval.capabilities.includes(k.id)) return "capability_not_approved";
  if (k.evidence === "contact_value" && !approval.contactAuthorization) return "contact_authorization_missing";
  if (r.quotedCredits !== undefined && r.quotedCredits !== k.credits) return "price_changed";
  return maximumCredits(k, r.options) === null ? "record_limit_missing" : null;
}

/** Every free check comes before the reservation, and the reservation before the network. */
export async function admit(r: CallRequest, approval: Approval | null, config: AlexandriaConfig, ledger: PurchaseLedger, newId: () => string = () => crypto.randomUUID()): Promise<Admission> {
  const no = check(r, approval, config);
  if (no) return { ok: false, reason: no };
  const k = byId(r.capability)!, credits = maximumCredits(k, r.options)!, key = `alx_${newId()}`, provider = providerOf(k.id);
  const res = await ledger.reserve({
    workspaceId: r.workspaceId, missionId: r.missionId, key, question: await questionHash(r), capability: k.id,
    request: { provider, capability: k.id.slice(provider.length + 1), options: r.options },
    agent: r.agent, purpose: purposeFor(config, r.workspaceId), licence: k.productUse, keepDays: k.reuseDays, credits, missionCap: approval!.maxCredits, monthCeiling: config.monthlyCredits,
  });
  if (!res.ok) return { ok: false, reason: res.reason, ...(res.key ? { key: res.key } : {}) };
  return res.replay ? { ok: true, capability: k, key: res.key, credits: 0, replay: true, result: res.result, deleteBy: res.deleteBy } : { ok: true, capability: k, key, credits, replay: false };
}

/**
 * Only for tools priced per record. `records`: how many were billed, folded duplicates included.
 * `duplicates`: how many of them were folded into another. `statedCredits`: Firecrawl's own figure, when it is lower than ours.
 */
export interface Counted { records?: number; duplicates?: number; statedCredits?: number }
export type Outcome =
  | { kind: "found"; data: unknown; credits: number } & Counted
  | { kind: "nothing_found"; credits: number } & Counted
  | { kind: "provider_failed"; credits: number; detail: string }
  | { kind: "needs_terms" | "needs_plan" | "key_rejected" | "out_of_credits"; credits: 0; detail: string }
  | { kind: "charge_unknown"; detail: string };

const cost = (v: unknown): number | null => typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.ceil(v) : null;

/** The list of records in an answer, whatever the provider calls it. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- untrusted provider JSON
export const rowsOf = (d: any): unknown[] | undefined => Array.isArray(d) ? d : [d?.data, d?.items, d?.jobs, d?.postings, d?.results, d?.companies].find(Array.isArray);
/** Postings the provider folded into another one. They are billed like the rest ("a posting folded into another as a duplicate counts"). */
export const foldedIn = (d: unknown): number => (rowsOf(d) ?? []).reduce<number>((n, r) => { const f = (r as { duplicates?: unknown } | null)?.duplicates; return n + (Array.isArray(f) ? f.length : 0); }, 0);

/** Read one response. An outer `success: true` can hold a failed call, so the inner result decides. */
export function readResponse(status: number | "no_answer", body: unknown, k?: Capability | null): Outcome {
  if (status === "no_answer" || status === 408 || status === 409 || status >= 500 || (status >= 300 && status < 400)) return { kind: "charge_unknown", detail: String(status) };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- untrusted provider JSON, checked field by field
  const b = (body ?? {}) as Record<string, any>;
  if (status === 402) return { kind: "out_of_credits", credits: 0, detail: "402" };
  if (status === 401) return { kind: "key_rejected", credits: 0, detail: "401" };
  if (status === 403) return b.code === "THIRD_PARTY_DATA_TERMS_REQUIRED" ? { kind: "needs_terms", credits: 0, detail: b.code }
    : b.code === "paid_plan_required" || b.error === "paid_plan_required" ? { kind: "needs_plan", credits: 0, detail: "paid_plan_required" }
    : { kind: "provider_failed", credits: 0, detail: String(b.code ?? b.error ?? 403).slice(0, 80) };
  if (status !== 200) return { kind: "provider_failed", credits: 0, detail: String(status) };
  const r = Array.isArray(b.data?.alexandria) ? b.data.alexandria[0] : b.data?.alexandria;
  if (!r || typeof r !== "object") return { kind: "charge_unknown", detail: "unreadable_result" };
  // Documented as always free. If one ever states a cost, the cost is recorded.
  if (r.error) return { kind: "provider_failed", credits: Math.max(cost(r.creditsCost) ?? 0, cost(b.data?.creditsCost) ?? 0), detail: String(r.error.code ?? "error").slice(0, 80) };
  const stated = cost(r.creditsCost);
  // A 200 we cannot price was probably billed. Never report it as free or as "nothing found".
  if (stated === null) return { kind: "charge_unknown", detail: "unreadable_cost" };
  const d = r.data;
  const rows = rowsOf(d);
  const empty = d == null || (rows ? rows.length === 0 : typeof d === "object" && Object.keys(d).length === 0);
  // Per-record prices: the higher of the stated cost and price times records counts against every limit.
  const duplicates = foldedIn(d), records = Math.max((rows?.length ?? 0) + duplicates, cost(r.records) ?? 0), least = k?.unit === "record" ? k.credits * records : 0;
  const credits = Math.max(stated, least), counted: Counted = k?.unit === "record" ? { records, ...(duplicates ? { duplicates } : {}), ...(stated < least ? { statedCredits: stated } : {}) } : {};
  return empty ? { kind: "nothing_found", credits, ...counted } : { kind: "found", data: d, credits, ...counted };
}

/** Finish the reservation. An unclear charge stays held at its maximum and is not bought again. */
export async function settle(ledger: PurchaseLedger, workspaceId: string, key: string, o: Outcome): Promise<void> {
  const done = await ledger.finish(workspaceId, key,
    o.kind === "charge_unknown" ? { state: "uncertain" }
      : o.kind === "found" || o.kind === "nothing_found" ? { state: "settled", credits: o.credits, result: o }
      : o.credits > 0 ? { state: "settled", credits: o.credits, result: null } : { state: "released" });
  if (!done) throw new Error("purchase ledger: nothing was recorded");
}

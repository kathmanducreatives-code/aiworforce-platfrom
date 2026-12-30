// REFERENCE MODEL of the proposed Alexandria call policy. Not imported by the product.
// It exists so the order of the checks can be reviewed and tested before anyone builds the real one
// inside the existing provider layer (see INTELLIGENCE_ARCHITECTURE.md section 4).
//
// Pure except for the ledger, which is the product's own `UsageLedger` contract. A model may
// SUGGEST a capability; everything below is decided by code.

import type { UsageLedger } from "../../supabase/functions/_shared/discoveryProviders/budget.ts";
import type { ProviderId } from "../../supabase/functions/_shared/discoveryProviders/types.ts";
import { type Agent, byId, type Capability, worstCase } from "./catalogue.ts";

/** The product's ProviderId does not have this value yet; adding it is step 2 of the roadmap. */
export const ALEXANDRIA = "alexandria" as unknown as ProviderId;

export interface Approval { workspaceId: string; missionId: string; planHash: string; capabilities: string[]; maxCredits: number; /** `customer`: the result reaches a customer. */ purpose: "our_testing" | "customer"; termsAccepted: string[]; contactAuthorization: boolean }
export interface CallRequest {
  workspaceId: string; missionId: string; planHash: string; agent: Agent; capability: string;
  options: Record<string, unknown>; records?: number;
  /** The price the free catalogue lookup shows now, when one was made. */
  quotedCredits?: number;
}
export type Refusal =
  | "not_reviewed" | "refused_capability" | "agent_not_allowed" | "product_use_not_allowed" | "no_approval" | "plan_changed"
  | "capability_not_approved" | "terms_not_accepted" | "contact_authorization_missing" | "price_changed"
  | "charge_uncertain" | "in_flight" | "provider_cap" | "mission_cap";
export type Admission =
  | { ok: true; capability: Capability; key: string; credits: number; replay: false }
  | { ok: true; capability: Capability; key: string; credits: 0; replay: true; result: unknown }
  | { ok: false; reason: Refusal };

const canonical = (v: unknown): string =>
  Array.isArray(v) ? `[${v.map(canonical).join(",")}]`
    : v && typeof v === "object" ? `{${Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => a < b ? -1 : 1).map(([k, x]) => `${JSON.stringify(k)}:${canonical(x)}`).join(",")}}`
    : JSON.stringify(typeof v === "string" ? v.trim().toLowerCase() : v);

/**
 * One purchase, one key. The workspace is IN the key (two customers never share a purchase); the
 * agent and mission are NOT (LISA and ATLAS asking the same question buy it once). `period` is the
 * reuse window, so a weekly question can be asked again next week.
 * The same string, hashed, is what goes to Firecrawl as `x-request-id`: it must not carry customer data.
 */
export async function purchaseKey(r: CallRequest, reuseDays: number, now: Date): Promise<string> {
  const period = Math.floor(now.getTime() / 86_400_000 / Math.max(1, reuseDays));
  const bytes = new TextEncoder().encode(`${r.workspaceId}|${r.capability}|${canonical(r.options)}|${r.records ?? 0}|${period}`);
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return `alx_${[...h].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

/** Every check that costs nothing comes before the reservation, and the reservation before the network. */
export async function admit(r: CallRequest, approval: Approval | null, ledger: UsageLedger, now: Date): Promise<Admission> {
  const k = byId(r.capability);
  if (!k) return { ok: false, reason: "not_reviewed" };
  if (k.decision !== "pilot") return { ok: false, reason: "refused_capability" };
  if (!k.agents.includes(r.agent)) return { ok: false, reason: "agent_not_allowed" };
  if (k.productUse === "internal_only") return { ok: false, reason: "product_use_not_allowed" };
  if (!approval || approval.workspaceId !== r.workspaceId || approval.missionId !== r.missionId) return { ok: false, reason: "no_approval" };
  if (k.productUse === "unconfirmed" && approval.purpose !== "our_testing") return { ok: false, reason: "product_use_not_allowed" };
  if (approval.planHash !== r.planHash) return { ok: false, reason: "plan_changed" };
  if (!approval.capabilities.includes(k.id)) return { ok: false, reason: "capability_not_approved" };
  if (!approval.termsAccepted.includes(k.id.split("/")[0])) return { ok: false, reason: "terms_not_accepted" };
  if (k.evidence === "contact_value" && !approval.contactAuthorization) return { ok: false, reason: "contact_authorization_missing" };
  if (r.quotedCredits !== undefined && r.quotedCredits !== k.credits) return { ok: false, reason: "price_changed" };
  const credits = worstCase(k, r.records);
  const key = await purchaseKey(r, k.reuseDays, now);
  const res = await ledger.reserve({ workspaceId: r.workspaceId, missionId: r.missionId, provider: ALEXANDRIA, key, credits, providerCap: approval.maxCredits, missionCap: approval.maxCredits });
  if (!res.ok) return { ok: false, reason: res.reason };
  return res.replay ? { ok: true, capability: k, key, credits: 0, replay: true, result: res.result } : { ok: true, capability: k, key, credits, replay: false };
}

export type Outcome =
  | { kind: "found"; data: unknown; credits: number }
  | { kind: "nothing_found"; credits: number }
  | { kind: "needs_terms" | "needs_plan" | "provider_failed" | "out_of_credits"; credits: 0; detail: string }
  | { kind: "charge_unknown"; detail: string };

/** Read one response. An outer `success: true` can hold a failed call, so the inner result decides. */
export function readResponse(status: number | "timeout", body: unknown): Outcome {
  if (status === "timeout" || status === 408 || status === 409 || status >= 500) return { kind: "charge_unknown", detail: String(status) };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- untrusted provider JSON, checked field by field
  const b = (body ?? {}) as Record<string, any>;
  if (status === 402) return { kind: "out_of_credits", credits: 0, detail: "402" };
  if (status === 403) return { kind: b.code === "THIRD_PARTY_DATA_TERMS_REQUIRED" ? "needs_terms" : b.code === "paid_plan_required" || b.error === "paid_plan_required" ? "needs_plan" : "provider_failed", credits: 0, detail: String(b.code ?? b.error ?? 403) };
  if (status !== 200) return { kind: "provider_failed", credits: 0, detail: String(status) };
  const r = Array.isArray(b.data?.alexandria) ? b.data.alexandria[0] : b.data?.alexandria;
  // A 200 we cannot read was probably billed. Never report it as free or as "nothing found".
  if (!r || typeof r !== "object" || (!r.error && typeof r.creditsCost !== "number")) return { kind: "charge_unknown", detail: "unreadable_result" };
  if (r.error) return { kind: "provider_failed", credits: 0, detail: String(r.error.code ?? "error") };
  const d = r.data;
  const rows = Array.isArray(d) ? d : [d?.data, d?.items, d?.jobs, d?.postings, d?.results, d?.companies].find(Array.isArray);
  const empty = d == null || (rows ? rows.length === 0 : typeof d === "object" && Object.keys(d).length === 0);
  return empty ? { kind: "nothing_found", credits: r.creditsCost } : { kind: "found", data: d, credits: r.creditsCost };
}

/** Finish the reservation. Unknown charges stay held at the worst case and are never bought again. */
export async function settle(ledger: UsageLedger, key: string, o: Outcome): Promise<void> {
  if (o.kind === "charge_unknown") return await ledger.markUncertain(key);
  if (o.kind === "found" || o.kind === "nothing_found") return await ledger.settle(key, o.credits, o);
  return await ledger.release(key);
}

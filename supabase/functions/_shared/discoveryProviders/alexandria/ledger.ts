// ALEXANDRIA PURCHASES on the product's one usage ledger (provider_usage_ledger).
//
// Same table, same states as budget.ts. Three rules need more than the discovery reservation, so
// they have their own functions (held migration 20261230120000_alexandria_purchases.sql):
//   · a monthly limit per WORKSPACE, exact even when missions run at the same time
//   · the same QUESTION is bought once per workspace while its answer is kept, by any agent or mission
//   · an unclear charge can be settled later by repeating the SAME request under the SAME id
//
// An unclear charge stays counted at its maximum, and its question is not bought again, until it is
// settled. Every rule is enforced in the database; the in-memory version behaves the same, for tests.

import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import type { Agent, ProductUse } from "./catalogue.ts";
import type { Purpose } from "./config.ts";

export interface AlexandriaRequest { provider: string; capability: string; options: Record<string, unknown> }

export interface Reservation {
  workspaceId: string;
  missionId: string;
  /** Random, unique per purchase. Sent to Firecrawl as `x-request-id`. */
  key: string;
  /** Hash of workspace, tool and options. */
  question: string;
  capability: string;
  request: AlexandriaRequest;
  agent: Agent;
  purpose: Purpose;
  licence: ProductUse;
  keepDays: number;
  credits: number;
  missionCap: number;
  monthCeiling: number;
}

export type ReserveRefusal = "charge_uncertain" | "in_flight" | "month_cap" | "mission_cap" | "product_use_not_allowed";
export type ReserveOutcome =
  | { ok: true; replay: false }
  | { ok: true; replay: true; key: string; result: unknown; deleteBy: string }
  | { ok: false; reason: ReserveRefusal; key?: string };

export type Finish = { state: "settled"; credits: number; /** Null: nothing worth keeping, so the question may be asked again. */ result: unknown } | { state: "uncertain" } | { state: "released" };
export type RecoveryRefusal = "not_uncertain" | "too_old" | "attempts_used" | "too_soon";
export type RecoveryClaim = { ok: true; capability: string; request: AlexandriaRequest; credits: number } | { ok: false; reason: RecoveryRefusal };

export interface PurchaseLedger {
  reserve(r: Reservation): Promise<ReserveOutcome>;
  /** False when there was nothing to finish: already settled, or never reserved. */
  finish(workspaceId: string, key: string, f: Finish): Promise<boolean>;
  /** Permission to repeat one unclear request. Every attempt is counted. */
  claimRecovery(workspaceId: string, key: string): Promise<RecoveryClaim>;
}

/** Firecrawl does not say how long a request id can be replayed. After this, repeating it could buy twice. */
export const RECOVERY_WINDOW_HOURS = 24;
export const RECOVERY_ATTEMPTS = 3;
/** A reservation this old belongs to a call that died. Its charge is unclear, not free. */
export const STALE_RESERVATION_MINUTES = 15;

export interface MemoryPurchase extends Reservation {
  state: "reserved" | "settled" | "uncertain" | "released";
  actual: number | null;
  result: unknown;
  createdAt: number;
  deleteBy: number;
  attempts: number;
  lastAttempt: number;
}

/** `limits`: the workspace's own monthly limit, as in provider_monthly_limits. No entry means zero. */
export function memoryPurchases(limits: Record<string, number> = {}, now: () => Date = () => new Date()): PurchaseLedger & { rows: MemoryPurchase[]; month(ws: string): number } {
  const rows: MemoryPurchase[] = [];
  const held = (r: MemoryPurchase) => r.state === "released" ? 0 : r.state === "settled" ? r.actual ?? r.credits : r.credits;
  const sum = (f: (r: MemoryPurchase) => boolean) => rows.filter(f).reduce((n, r) => n + held(r), 0);
  const month = (ws: string) => { const m = now().toISOString().slice(0, 7); return sum((r) => r.workspaceId === ws && new Date(r.createdAt).toISOString().slice(0, 7) === m); };
  const stale = () => { for (const r of rows) if (r.state === "reserved" && now().getTime() - r.createdAt > STALE_RESERVATION_MINUTES * 60_000) r.state = "uncertain"; };
  return {
    rows, month,
    async reserve(e) {
      if (e.licence === "internal_only" || (e.licence === "unconfirmed" && e.purpose !== "our_testing")) return { ok: false, reason: "product_use_not_allowed" };
      stale();
      const t = now().getTime();
      const prior = rows.findLast((r) => r.workspaceId === e.workspaceId && r.question === e.question && r.state !== "released" && (r.state !== "settled" || r.deleteBy > t));
      if (prior?.state === "uncertain") return { ok: false, reason: "charge_uncertain", key: prior.key };
      if (prior?.state === "reserved") return { ok: false, reason: "in_flight", key: prior.key };
      if (prior) return { ok: true, replay: true, key: prior.key, result: prior.result, deleteBy: new Date(prior.deleteBy).toISOString() };
      if (e.credits > 0 && month(e.workspaceId) + e.credits > Math.min(e.monthCeiling, limits[e.workspaceId] ?? 0)) return { ok: false, reason: "month_cap" };
      if (e.credits > 0 && sum((r) => r.workspaceId === e.workspaceId && r.missionId === e.missionId) + e.credits > e.missionCap) return { ok: false, reason: "mission_cap" };
      rows.push({ ...e, state: "reserved", actual: null, result: null, createdAt: t, deleteBy: t + e.keepDays * 86_400_000, attempts: 0, lastAttempt: 0 });
      return { ok: true, replay: false };
    },
    async finish(ws, key, f) {
      const r = rows.find((x) => x.workspaceId === ws && x.key === key);
      if (!r || (r.state !== "reserved" && !(r.state === "uncertain" && r.attempts > 0 && f.state !== "uncertain"))) return false;
      r.state = f.state;
      if (f.state === "settled") { r.actual = f.credits; r.result = f.result; if (f.result == null) r.deleteBy = now().getTime(); }
      return true;
    },
    async claimRecovery(ws, key) {
      stale();
      const r = rows.find((x) => x.workspaceId === ws && x.key === key), t = now().getTime();
      if (!r || r.state !== "uncertain") return { ok: false, reason: "not_uncertain" };
      if (t - r.createdAt > RECOVERY_WINDOW_HOURS * 3_600_000) return { ok: false, reason: "too_old" };
      if (r.attempts >= RECOVERY_ATTEMPTS) return { ok: false, reason: "attempts_used" };
      if (t - r.lastAttempt < 60_000) return { ok: false, reason: "too_soon" };
      r.attempts++; r.lastAttempt = t;
      return { ok: true, capability: r.capability, request: r.request, credits: r.credits };
    },
  };
}

/** The hosted ledger. Fails until the held migration is applied; the switches keep it unreachable anyway. */
export function supabasePurchases(admin: SupabaseClient): PurchaseLedger {
  const call = async <T>(fn: string, args: Record<string, unknown>): Promise<T> => {
    const { data, error } = await admin.rpc(fn, args);
    if (error) throw new Error(`purchase ledger: ${error.message}`);
    return data as T;
  };
  return {
    reserve: (e) => call("provider_purchase_reserve", {
      p_workspace: e.workspaceId, p_mission: e.missionId, p_key: e.key, p_question: e.question, p_capability: e.capability, p_request: e.request, p_agent: e.agent,
      p_purpose: e.purpose, p_licence: e.licence, p_keep_days: e.keepDays, p_credits: e.credits, p_mission_cap: e.missionCap, p_month_ceiling: e.monthCeiling,
    }),
    finish: (ws, key, f) => call("provider_purchase_finish", { p_workspace: ws, p_key: key, p_state: f.state, p_actual: f.state === "settled" ? f.credits : null, p_result: f.state === "settled" ? f.result ?? null : null }),
    claimRecovery: (ws, key) => call("provider_purchase_recover", { p_workspace: ws, p_key: key }),
  };
}

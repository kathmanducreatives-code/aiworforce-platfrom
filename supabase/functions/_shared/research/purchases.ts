// ONE PURCHASE PER QUESTION, AND DOLLARS HELD BEFORE ANYTHING IS SENT.
//
//   who      the key names the QUESTION, not the agent, the run or the feature: LISA, ATLAS, ORION and LYRA share one answer.
//            A news search has the same key as LISA's own search (`search:<question>:n<size>:<attempt>`), so the product's
//            credit ledger sees both as one question.
//   again    a request that was clearly refused and cost nothing: yes, as the next attempt.
//            Answered while the answer is kept: no. Being asked now: no. Charge not clear: no, until a person settled it.
//   money    the highest price is held against the workspace's monthly limit BEFORE the request leaves, together with one
//            customer credit. No limit means zero. A process that dies leaves the hold, so nothing can be bought on top of it.
//
// The rules live in the database (held migration 20270102120000_research_spending.sql), under one lock per workspace.
// `judge` and `memoryMeter` are the same rules for tests and replays; tests/db-contract/researchSpending compares them.

import { type CreditDb } from "../creditAuthorization.ts";
import type { PurchaseLedger, ReserveOutcome } from "../discoveryProviders/alexandria/ledger.ts";
import { supabasePurchases } from "../discoveryProviders/alexandria/ledger.ts";
import { USD_PER_CREDIT } from "../discoveryProviders/alexandria/catalogue.ts";
import { sha256 } from "../discoveryProviders/alexandria/policy.ts";
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";

/** What is asked, whoever asks it. `size`: how many results. A larger answer covers a smaller question, never the reverse. */
export interface Question { source: string; text: string; size: number }
/** LISA's own searches read news and the web. Their key is hers, so neither side buys what the other has. */
export const LISA_SEARCH = "lisa-search";
/** A reservation this old belongs to a process that died. Its charge is unclear, not free. */
export const STALE_MINUTES = 15;

export async function questionPrefix(q: Pick<Question, "source" | "text">): Promise<string> {
  return `search:${(await sha256(`${q.source}\n${q.text.trim().toLowerCase().replace(/\s+/g, " ")}`)).slice(0, 32)}:`;
}

export type Standing = "asked_before" | "in_flight" | "charge_unclear";
export interface LedgerRow { key: string; status: string; at: number }
/** What the credit ledger says about a question: why it may not be bought, or the key of its next attempt. */
export function judge(prefix: string, rows: readonly LedgerRow[], size: number, since: number, again: boolean): { reason: Standing } | { key: string } {
  let last = 0, answered = false, unclear = false;
  for (const r of rows) {
    const m = r.key.startsWith(prefix) ? /^n(\d+):(\d+)$/.exec(r.key.slice(prefix.length)) : null; if (!m) continue;
    last = Math.max(last, Number(m[2])); if (r.at < since) continue;
    if (r.status === "reserved") return { reason: "in_flight" };
    if (r.status === "released") unclear = true; // never settled, and given back by the clean-up job: it may have been billed
    if ((r.status === "charged" || r.status === "partial") && Number(m[1]) >= size) answered = true;
  }
  if (!again && answered) return { reason: "asked_before" };
  return !again && unclear ? { reason: "charge_unclear" } : { key: `${prefix}n${size}:${last + 1}` };
}

export type MeterRefusal = Standing | "no_credit" | "over_the_month" | "ledger_unavailable";
export interface Purchase {
  workspace: string; question: Question; /** How long its answer is kept. */ hours: number; /** Who is paid, for the record. */ source: string; agent: string; request: string; /** The highest price. */ usd: number;
  /** A person decided to ask again although it was answered, or given up on. Never lifts a request on its way or a charge nobody settled. */ again?: boolean;
}
/** Where the money is reserved. `reserve` is atomic: of two callers with one question, one gets "ok". */
export interface Meter {
  reserve(p: Purchase): Promise<{ ok: true; id: string } | { ok: false; reason: MeterRefusal }>;
  /** `unclear`: sent, and nobody knows what it cost. The whole amount stays held. False: it could not be written down, and then it stays held too. */
  settle(id: string, what: "charged" | "not_charged" | "unclear", usd: number, why?: string): Promise<boolean>;
}

const REFUSALS: readonly string[] = ["asked_before", "in_flight", "charge_unclear", "no_credit", "over_the_month"];
/** The hosted ledger. `monthUsd`: the switch's own limit; the workspace's stored limit applies as well, and the lower one counts. */
export function spendingMeter(db: CreditDb, monthUsd: number): Meter {
  return {
    async reserve(p) {
      try {
        const { data, error } = await db.rpc("research_purchase_reserve", { p_workspace: p.workspace, p_prefix: await questionPrefix(p.question), p_size: Math.max(1, Math.floor(p.question.size)), p_hours: Math.max(1, Math.ceil(p.hours)), p_source: p.source, p_agent: p.agent, p_request: p.request, p_usd: p.usd, p_month_usd: monthUsd, p_usd_per_credit: USD_PER_CREDIT.free_topup, p_again: p.again === true });
        const r = (data ?? {}) as { ok?: boolean; id?: string; reason?: string };
        if (error || (r.ok === true && !r.id)) return { ok: false, reason: "ledger_unavailable" };
        return r.ok === true ? { ok: true, id: r.id! } : { ok: false, reason: REFUSALS.includes(r.reason ?? "") ? r.reason as MeterRefusal : "ledger_unavailable" };
      } catch { return { ok: false, reason: "ledger_unavailable" }; }
    },
    async settle(id, what, usd, why) {
      try { const { data, error } = await db.rpc("research_purchase_settle", { p_id: id, p_what: what, p_usd: usd, p_why: (why ?? what).slice(0, 200) }); return !error && data === true; } catch { return false; }
    },
  };
}

/** Alexandria keeps its own ledger and its limit in credits. This adds the dollars: its credits count in the same month as everything else. */
export function dollarPurchases(admin: SupabaseClient, monthUsd: number): PurchaseLedger {
  return {
    ...supabasePurchases(admin),
    async reserve(e) {
      const { data, error } = await admin.rpc("research_alexandria_reserve", { p_month_usd: monthUsd, p_usd_per_credit: USD_PER_CREDIT.free_topup, p_purchase: {
        workspace: e.workspaceId, mission: e.missionId, key: e.key, question: e.question, capability: e.capability, request: e.request, agent: e.agent, purpose: e.purpose, licence: e.licence, keep_days: e.keepDays, credits: e.credits, mission_cap: e.missionCap, month_ceiling: e.monthCeiling } });
      if (error) throw new Error(`purchase ledger: ${error.message}`);
      return data as ReserveOutcome;
    },
  };
}

// ── the same rules in memory ─────────────────────────────────────────────────────────────────

export interface MemoryRow { id: string; workspace: string; prefix: string; key: string; source: string; agent: string; held: number; state: "reserved" | "settled" | "uncertain" | "released"; /** As the credit ledger would say it. */ credit: string; at: number }
/** For tests and replays. `monthUsd`: what each workspace may hold and spend in one calendar month. */
export function memoryMeter(monthUsd: number, now: () => Date = () => new Date("2027-01-10T12:00:00.000Z")): Meter & { rows: MemoryRow[]; /** A person read the provider's own bill. */ resolve(id: string, usd: number): boolean; /** What the clean-up job does after half an hour. */ reap(): void } {
  const rows: MemoryRow[] = [], month = (t: number) => new Date(t).toISOString().slice(0, 7);
  const stale = () => { for (const r of rows) if (r.state === "reserved" && now().getTime() - r.at > STALE_MINUTES * 60_000) r.state = "uncertain"; };
  return {
    rows,
    async reserve(p) {
      const prefix = await questionPrefix(p.question), t = now().getTime(); stale();
      const mine = rows.filter((r) => r.workspace === p.workspace && r.prefix === prefix);
      if (mine.some((r) => r.state === "reserved")) return { ok: false, reason: "in_flight" };
      if (mine.some((r) => r.state === "uncertain")) return { ok: false, reason: "charge_unclear" };
      const j = judge(prefix, mine.map((r) => ({ key: r.key, status: r.credit, at: r.at })), p.question.size, t - p.hours * 3_600_000, p.again === true);
      if ("reason" in j) return { ok: false, reason: j.reason };
      if (rows.filter((r) => r.workspace === p.workspace && month(r.at) === month(t)).reduce((n, r) => n + r.held, 0) + p.usd > monthUsd + 1e-9) return { ok: false, reason: "over_the_month" };
      const id = `${p.workspace}|${j.key}`; rows.push({ id, workspace: p.workspace, prefix, key: j.key, source: p.source, agent: p.agent, held: p.usd, state: "reserved", credit: "reserved", at: t });
      return { ok: true, id };
    },
    settle(id, what, usd) {
      const r = rows.find((x) => x.id === id); if (!r || (r.state !== "reserved" && r.state !== "uncertain")) return Promise.resolve(false);
      if (what === "unclear") r.state = "uncertain"; else { r.state = what === "charged" ? "settled" : "released"; r.held = what === "charged" ? usd : 0; r.credit = what; }
      return Promise.resolve(true);
    },
    resolve(id, usd) { stale(); const r = rows.find((x) => x.id === id && x.state === "uncertain"); if (!r) return false; r.state = usd > 0 ? "settled" : "released"; r.held = usd; r.credit = "not_charged"; return true; },
    reap() { for (const r of rows) if (r.credit === "reserved" && now().getTime() - r.at > 30 * 60_000) r.credit = "released"; stale(); },
  };
}

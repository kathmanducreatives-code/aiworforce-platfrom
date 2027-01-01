// THE ONE DOOR TO PAID SOURCES. Nothing in research/ sends a request any other way: check, reserve, send once, record.
//
//   · free checks first, then the reservation, then the network
//   · the same question is paid for once per workspace while its answer is kept, also when two agents ask at the same time
//   · one attempt. A request that was sent and has no clear answer is charged at its highest price and not sent again
//   · an answer that cost more than was approved is kept and recorded, and then nothing more is bought

import { authorizeProviderCall, type CreditDb, type CreditEnforcementMode, settleProviderCall } from "../creditAuthorization.ts";
import { canonical, sha256 } from "../discoveryProviders/alexandria/policy.ts";
import { licenceFor, purposeOf, type ResearchConfig, switchedOff } from "./config.ts";
import type { Answer, Ask, Io, Source, State } from "./sources.ts";

/** Where the money is reserved. `reserve` must be atomic: two callers with one key can never both get "ok". */
export interface Meter {
  reserve(i: { workspace: string; key: string; source: string; usd: number }): Promise<{ ok: true; id: string } | { ok: false; reason: "no_credit" | "asked_before" | "ledger_unavailable" }>;
  /** False: it could not be written down. The reservation then stays, so it is never counted as free. */ settle(id: string, charged: boolean, usd: number): Promise<boolean>;
}
/** The workspace's own credits, as every other provider call in the product uses them. One credit per request that was charged. */
export function creditMeter(db: CreditDb, mode: CreditEnforcementMode): Meter {
  return {
    async reserve(i) {
      const a = await authorizeProviderCall({ db, workspace_id: i.workspace, logical_call_key: i.key, capability: i.source, mode });
      if (a.reason === "replayed") return { ok: false, reason: "asked_before" };
      // "observe" lets other paths go on without a reservation. Shared research never spends without one.
      return a.reserved && a.transaction_id ? { ok: true, id: a.transaction_id } : { ok: false, reason: a.reason === "insufficient_credits" ? "no_credit" : "ledger_unavailable" };
    },
    settle: async (id, charged) => (await settleProviderCall({ db, transaction_id: id, started: charged, reason: charged ? null : "nothing_charged" })).settled,
  };
}
/** For tests and replays. `limit`: dollars this workspace may still spend. */
export function memoryMeter(limit: number): Meter & { rows: { key: string; workspace: string; source: string; held: number; state: "reserved" | "settled" }[] } {
  const rows: { key: string; workspace: string; source: string; held: number; state: "reserved" | "settled" }[] = [];
  return {
    rows,
    reserve: (i) => { if (rows.some((r) => r.key === i.key)) return Promise.resolve({ ok: false as const, reason: "asked_before" as const }); if (rows.filter((r) => r.workspace === i.workspace).reduce((n, r) => n + r.held, 0) + i.usd > limit + 1e-9) return Promise.resolve({ ok: false as const, reason: "no_credit" as const }); rows.push({ key: i.key, workspace: i.workspace, source: i.source, held: i.usd, state: "reserved" }); return Promise.resolve({ ok: true as const, id: i.key }); },
    settle: (id, charged, usd) => { const r = rows.find((x) => x.key === id); if (!r) return Promise.resolve(false); r.held = charged ? usd : 0; r.state = "settled"; return Promise.resolve(true); },
  };
}

export type Refused = "disabled" | "workspace_not_allowed" | "source_not_switched_on" | "source_not_in_request" | "not_validated" | "agent_not_allowed" | "product_use_not_allowed" | "not_configured" | "over_the_limit" | "asked_before" | "no_credit" | "ledger_unavailable" | "too_many_at_once";
export interface Gateway { /** Null: it could be sent. Costs nothing. */ refuses(source: Source, ask: Ask, s: State, left: number): Refused | null; call(source: Source, ask: Ask, s: State, left: number, msLeft: number): Promise<Answer> }
export interface GatewayDeps { config: ResearchConfig; io: Io; meter: Meter; /** One line per request: ids, codes and amounts. Never the question, the answer or a key. */ log?: (line: Record<string, string | number | boolean>) => void; atOnce?: number }

export function gateway(d: GatewayDeps): Gateway {
  const waiting = new Map<string, Promise<Answer>>();
  const refuses: Gateway["refuses"] = (x, a, s, left) => {
    const r = s.request, off = switchedOff(d.config, r.workspace_id), licence = licenceFor(d.config, x);
    if (off) return off;
    if (!d.config.sources.has(x.id.toLowerCase())) return "source_not_switched_on";
    if (!r.allowed.includes(x.id)) return "source_not_in_request";
    if (!x.validated) return "not_validated";
    if (!x.agents.includes(r.agent)) return "agent_not_allowed";
    if (licence === "internal_only" || (licence === "unconfirmed" && purposeOf(d.config, r.workspace_id) === "customer")) return "product_use_not_allowed";
    if (!d.io[x.provider]) return "not_configured";
    return Number.isFinite(a.usd) && a.usd >= 0 && a.usd <= left + 1e-9 ? null : "over_the_limit";
  };
  const no = (detail: Refused): Answer => ({ outcome: "refused", usd: 0, found: {}, detail, ...(detail === "no_credit" || detail === "ledger_unavailable" ? { stop: true } : {}) });
  return {
    refuses,
    async call(x, a, s, left, msLeft) {
      const refused = refuses(x, a, s, left);
      if (refused) return no(refused);
      // The period is part of the question: once its answer may no longer be kept, the same question is a new one.
      const r = s.request, period = Math.floor(s.now.getTime() / (Math.max(1, x.keep_days) * 86_400_000)), key = `research:${await sha256(`${r.workspace_id}|${x.id}|${canonical(a.options)}|${period}`)}`, same = waiting.get(key);
      if (same) return { ...await same, usd: 0, reused: true };
      if (waiting.size >= (d.atOnce ?? 4)) return no("too_many_at_once");
      const run = (async (): Promise<Answer> => {
        let id = "";
        if (!x.own_ledger) { const m = await d.meter.reserve({ workspace: r.workspace_id, key, source: x.id, usd: a.usd }); if (!m.ok) return no(m.reason); id = m.id; }
        const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), Math.max(1, Math.min(x.timeout_ms, msLeft)));
        let out: Answer;
        try { out = await x.send(a, s, d.io, ctl.signal); } catch { out = { outcome: "charge_unclear", usd: a.usd, found: {}, detail: "unexpected_error" }; } finally { clearTimeout(timer); }
        if (out.outcome === "charge_unclear") out.usd = Math.max(out.usd, a.usd);
        if (!x.own_ledger && !await d.meter.settle(id, out.usd > 0, out.usd).catch(() => false) && out.usd === 0) out = { ...out, detail: `${out.detail ?? out.outcome}_not_recorded` };
        d.log?.({ event: "shared_research_request", workspace: r.workspace_id, request: r.request_id, agent: r.agent, source: x.id, outcome: out.outcome, usd: out.usd, most: a.usd, ...(out.detail ? { detail: out.detail } : {}) });
        return out;
      })();
      waiting.set(key, run);
      try { return await run; } finally { waiting.delete(key); }
    },
  };
}

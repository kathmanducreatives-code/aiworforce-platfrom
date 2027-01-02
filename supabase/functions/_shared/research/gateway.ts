// THE ONE DOOR TO PAID SOURCES. Nothing in research/ sends a request any other way: check, reserve, send once, record.
//
//   · free checks first, then the reservation, then the network
//   · the same question is paid for once per workspace while its answer is kept, whichever agent asked it (purchases.ts)
//   · its highest price is held in dollars against the month before it is sent, and then settled at what it cost
//   · one attempt. A request that was sent and has no clear answer is held at its highest price and not sent again
//   · a request that was refused and cost nothing is given back, and may be asked again
//   · an answer that cost more than was approved is kept and recorded, and then nothing more is bought

import { canonical } from "../discoveryProviders/alexandria/policy.ts";
import { licenceFor, purposeOf, type ResearchConfig, switchedOff } from "./config.ts";
import { type Meter, type MeterRefusal, type Question, questionPrefix } from "./purchases.ts";
import type { Answer, Ask, Io, Source, State } from "./sources.ts";

export { type Meter, memoryMeter } from "./purchases.ts";

export type Refused = "disabled" | "workspace_not_allowed" | "source_not_switched_on" | "source_not_in_request" | "not_validated" | "agent_not_allowed" | "product_use_not_allowed" | "not_configured" | "over_the_limit" | "too_many_at_once" | MeterRefusal;
/** Somebody else's answer, or one that is on its way, or paid for with an unknown result. Asking elsewhere for the same facts would pay twice. */
export const ALREADY_ASKED: ReadonlySet<string> = new Set(["asked_before", "in_flight", "charge_unclear", /* Alexandria's word for it */ "charge_uncertain"]);
/** What is asked, for the purchase record. Two sources that send the same request have the same question. */
export const questionOf = (x: Source, a: Ask): Question => x.question?.(a) ?? { source: x.id, text: canonical(a.options), size: 1 };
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
  const no = (detail: Refused): Answer => ({ outcome: "refused", usd: 0, found: {}, detail, ...(detail === "no_credit" || detail === "ledger_unavailable" || detail === "over_the_month" ? { stop: true } : {}) });
  return {
    refuses,
    async call(x, a, s, left, msLeft) {
      const refused = refuses(x, a, s, left);
      if (refused) return no(refused);
      const r = s.request, question = questionOf(x, a), key = `${r.workspace_id}|${x.id}|${await questionPrefix(question)}${question.size}`, same = waiting.get(key);
      if (same) return { ...await same, usd: 0, reused: true };
      if (waiting.size >= (d.atOnce ?? 4)) return no("too_many_at_once");
      const run = (async (): Promise<Answer> => {
        let id = "";
        if (!x.own_ledger) { const m = await d.meter.reserve({ workspace: r.workspace_id, question, hours: x.keep_days * 24, source: x.id, agent: r.agent, request: r.request_id, usd: a.usd, again: r.again }); if (!m.ok) return no(m.reason); id = m.id; }
        const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), Math.max(1, Math.min(x.timeout_ms, msLeft)));
        let out: Answer;
        try { out = await x.send(a, s, d.io, ctl.signal); } catch { out = { outcome: "charge_unclear", usd: a.usd, found: {}, detail: "unexpected_error" }; } finally { clearTimeout(timer); }
        if (out.outcome === "charge_unclear") out.usd = Math.max(out.usd, a.usd);
        // Not written down: the hold stays at the highest price, and the next run finds a question whose charge is unclear.
        if (!x.own_ledger && !await d.meter.settle(id, out.outcome === "charge_unclear" ? "unclear" : out.usd > 0 || out.outcome === "answered" || out.outcome === "nothing" ? "charged" : "not_charged", out.usd, out.detail ?? out.outcome).catch(() => false)) out = { ...out, detail: `${out.detail ?? out.outcome}_not_recorded` };
        d.log?.({ event: "shared_research_request", workspace: r.workspace_id, request: r.request_id, agent: r.agent, source: x.id, outcome: out.outcome, usd: out.usd, most: a.usd, ...(out.detail ? { detail: out.detail } : {}) });
        return out;
      })();
      waiting.set(key, run);
      try { return await run; } finally { waiting.delete(key); }
    },
  };
}

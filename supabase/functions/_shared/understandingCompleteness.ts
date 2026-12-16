// SEMANTIC COMPLETENESS OF A READING (2026-12-08).
//
// The strict parser checks that Chat Brain's answer is WELL-FORMED. The live evaluation showed the
// other failure: a well-formed reading that LOST an ask — "find …, determine which match our ICP,
// and recommend the best" read as discovery + a read + an answer (no qualification), or as one
// conversational part. Nothing rejected those, so the repair stage never ran.
//
// The model now returns an ASK INVENTORY with its reading: every distinct thing the user asked for,
// in the user's words, with its kind and the part that serves it. This module checks the reading
// AGAINST THAT INVENTORY — the model's own extraction, not keywords — and names what is missing:
//
//   an ask with no part · two different kinds of work merged into one part · an ask served by an
//   objective that cannot serve it · a later ask that does not depend on the work it needs
//
// It runs only on COMPOUND requests (two or more work asks), so a single-agent request never pays
// for it. A violation is sent through the existing single repair (understandRequest). PURE.
import type { RequestV1, RequestPart } from "./requestV1.ts";

export const ASK_KINDS = [
  "discover_new",        // find entities or events nobody has named yet
  "use_existing",        // read, rank or summarise what the workspace already holds
  "qualify",             // gather NEW evidence to check / verify / qualify companies (an explicit ask, or companies this message finds)
  "assess_fit",          // judge, rank or compare how well HELD records fit the ICP and say what evidence is missing (no new evidence)
  "evaluate_recommend",  // evaluate, prioritise, recommend the best opportunities
  "produce_content",     // write a post, draft, angles
  "opinion",             // advice, strategy, explanation
  "instruction",         // planning-only, approval, spending or scope limits ("prepare the mission first", "don't verify")
] as const;
export type AskKind = typeof ASK_KINDS[number];
export interface Ask { text: string; kind: AskKind; part_id: string | null }

export const ASKS_SCHEMA = {
  type: "array",
  items: {
    type: "object", additionalProperties: false,
    required: ["text", "kind", "part_id"],
    properties: {
      text: { type: "string" },
      kind: { type: "string", enum: [...ASK_KINDS] },
      part_id: { type: ["string", "null"] },
    },
  },
} as const;

/** The inventory from the model's raw answer. Malformed entries are dropped (the check then has less to go on). */
export function readAsks(raw: unknown): Ask[] {
  const list = (raw && typeof raw === "object" && Array.isArray((raw as { asks?: unknown }).asks)) ? (raw as { asks: unknown[] }).asks : [];
  const out: Ask[] = [];
  for (const a of list) {
    if (!a || typeof a !== "object") continue;
    const r = a as Record<string, unknown>;
    if (typeof r.kind !== "string" || !(ASK_KINDS as readonly string[]).includes(r.kind)) continue;
    out.push({ text: typeof r.text === "string" ? r.text.slice(0, 200) : "", kind: r.kind as AskKind,
      part_id: typeof r.part_id === "string" && r.part_id ? r.part_id : null });
  }
  return out;
}

const SERVES: Record<Exclude<AskKind, "instruction">, ReadonlyArray<RequestPart["objective"]>> = {
  discover_new: ["source", "monitor"],
  use_existing: ["read", "converse"],
  // Existing, already-verified companies may be answered from what is held; a check of companies
  // this same message is about to find cannot (see `qualifyMustResearch`).
  qualify: ["research", "read"],
  // Judging fit from what is held is analysis (read). Of companies this same message will find it can
  // only be done by checking them (research): see the order check below.
  assess_fit: ["read", "converse", "research"],
  evaluate_recommend: ["converse", "read"],
  produce_content: ["compose", "converse"],
  opinion: ["converse", "read"],
};
/** Kinds of work that are separate steps when they appear in one message. */
const SEPARATE: ReadonlyArray<[AskKind, AskKind]> = [
  ["discover_new", "qualify"], ["discover_new", "assess_fit"], ["discover_new", "evaluate_recommend"], ["qualify", "evaluate_recommend"], ["discover_new", "produce_content"],
];

export interface Completeness { checked: boolean; work_asks: number; violations: string[] }

/** Does `part` depend, directly or through other parts, on `on`? */
function dependsOn(parts: readonly RequestPart[], part: RequestPart, on: string, seen = new Set<string>()): boolean {
  for (const d of part.depends_on ?? []) {
    if (d === on) return true;
    if (seen.has(d)) continue;
    seen.add(d);
    const next = parts.find((p) => p.id === d);
    if (next && dependsOn(parts, next, on, seen)) return true;
  }
  return false;
}

export function checkCompleteness(request: RequestV1, asks: readonly Ask[]): Completeness {
  const work = asks.filter((a) => a.kind !== "instruction");
  if (work.length < 2) return { checked: false, work_asks: work.length, violations: [] };
  const v: string[] = [];
  const byId = new Map(request.parts.map((p) => [p.id, p]));
  const say = (a: Ask) => `"${a.text.slice(0, 60)}"`;

  for (const a of work) {
    if (!a.part_id || !byId.has(a.part_id)) { v.push(`the ask ${say(a)} (${a.kind}) has no part — every ask needs its own part`); continue; }
    const p = byId.get(a.part_id)!;
    if (!SERVES[a.kind as Exclude<AskKind, "instruction">].includes(p.objective)) {
      v.push(`the ask ${say(a)} (${a.kind}) is served by ${p.id} with objective ${p.objective}, which cannot serve it`);
    }
  }
  // Different kinds of work merged into one part.
  for (const [x, y] of SEPARATE) {
    for (const a of work.filter((w) => w.kind === x && w.part_id)) {
      for (const b of work.filter((w) => w.kind === y && w.part_id === a.part_id)) {
        v.push(`${say(a)} (${x}) and ${say(b)} (${y}) are merged into ${a.part_id}; give the later one its own part with depends_on`);
      }
    }
  }
  // Order of work: qualification and recommendation need the discovery (and the recommendation the qualification).
  const firstOf = (k: AskKind) => work.find((w) => w.kind === k && w.part_id && byId.has(w.part_id));
  const discovery = firstOf("discover_new");
  // Judging the fit of companies this message is about to find is a check of them (nothing is held yet).
  const qualify = firstOf("qualify") ?? (discovery ? firstOf("assess_fit") : undefined);
  const evaluate = firstOf("evaluate_recommend");
  if (discovery && qualify && qualify.part_id !== discovery.part_id) {
    const q = byId.get(qualify.part_id!)!;
    // Companies this message is about to find have no established facts: checking them is research.
    if (q.objective !== "research") v.push(`${say(qualify)} checks companies that ${discovery.part_id} will find — their fit is not established yet, so it is research on company, not ${q.objective}`);
    if (!dependsOn(request.parts, q, discovery.part_id!)) v.push(`${q.id} must depend on ${discovery.part_id} (it checks what that part finds)`);
  }
  if (evaluate && (qualify || discovery)) {
    const e = byId.get(evaluate.part_id!)!;
    const needs = qualify && qualify.part_id !== evaluate.part_id ? qualify : discovery && discovery.part_id !== evaluate.part_id ? discovery : null;
    if (needs && !dependsOn(request.parts, e, needs.part_id!)) v.push(`${e.id} must depend on ${needs.part_id} (the recommendation uses its result)`);
  }
  return { checked: true, work_asks: work.length, violations: [...new Set(v)] };
}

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
  "find_people",         // identify people at companies: decision-makers, buyers, contacts in named or implied roles (research on person)
  "verify_contacts",     // check the contact details or current role of people already found or named (research on person)
  "assess_fit",          // judge, rank or compare how well HELD records fit the ICP and say what evidence is missing (no new evidence)
  "evaluate_recommend",  // evaluate, prioritise, recommend the best opportunities
  "produce_content",     // write a post, draft, angles
  "opinion",             // advice, strategy, explanation
  "instruction",         // planning-only, approval, spending or scope limits ("prepare the mission first", "don't verify")
] as const;
export type AskKind = typeof ASK_KINDS[number];
export interface Ask { text: string; kind: AskKind; part_id: string | null }

/** Kinds of WORK (every kind but instruction). */
export const WORK_KINDS = ASK_KINDS.filter((k) => k !== "instruction") as Exclude<AskKind, "instruction">[];

/**
 * THE INDEPENDENT CHECKLIST (2026-12-18). The ask inventory is the model's own list, so an ask it
 * folds into another one ("verify the companies and identify decision-makers" listed once, as
 * qualify) is invisible to every check that reads the inventory. The model also ticks, separately,
 * every KIND of work the message requests. A ticked kind that no ask carries is an objective the
 * reading lost — found by comparing two structured answers, not by matching words.
 */
export const WORK_REQUESTED_SCHEMA = {
  type: "array",
  items: { type: "string", enum: [...ASK_KINDS.filter((k) => k !== "instruction")] },
} as const;

/** The checklist from the model's raw answer. Unknown entries are dropped; duplicates collapse. */
export function readWorkRequested(raw: unknown): AskKind[] {
  const list = (raw && typeof raw === "object" && Array.isArray((raw as { work_requested?: unknown }).work_requested))
    ? (raw as { work_requested: unknown[] }).work_requested : [];
  return [...new Set(list.filter((k): k is AskKind => typeof k === "string" && (WORK_KINDS as readonly string[]).includes(k)))];
}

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
  // People are found or checked by research on person (route.ts: decision_maker_discovery /
  // contact_verification); `source` on person is accepted because route.ts serves it the same way.
  find_people: ["research", "source"],
  verify_contacts: ["research"],
  evaluate_recommend: ["converse", "read"],
  produce_content: ["compose", "converse"],
  opinion: ["converse", "read"],
};
/** The entity a kind of work operates on, where it is fixed. */
const ENTITY: Partial<Record<AskKind, "person">> = { find_people: "person", verify_contacts: "person" };

/** Kinds of work that are separate steps when they appear in one message. */
const SEPARATE: ReadonlyArray<[AskKind, AskKind]> = [
  ["discover_new", "qualify"], ["discover_new", "assess_fit"], ["discover_new", "evaluate_recommend"], ["qualify", "evaluate_recommend"], ["discover_new", "produce_content"],
  // Company work and people work on the same companies are separate objectives, even in one clause.
  ["discover_new", "find_people"], ["qualify", "find_people"], ["find_people", "verify_contacts"],
  ["find_people", "evaluate_recommend"], ["verify_contacts", "evaluate_recommend"], ["qualify", "verify_contacts"],
];

export interface Completeness { checked: boolean; work_asks: number; violations: string[]; work_requested?: AskKind[]; lost?: AskKind[] }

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

export function checkCompleteness(request: RequestV1, asks: readonly Ask[], workRequested: readonly AskKind[] = []): Completeness {
  const work = asks.filter((a) => a.kind !== "instruction");
  // COVERAGE: every kind of work the checklist ticks must be carried by an ask. A kind ticked but
  // absent was folded into another ask or dropped. Compound only: the checklist or the inventory
  // must name two kinds of work, so a single-ask request is never checked and costs nothing extra.
  const kinds = new Set(work.map((a) => a.kind));
  const lost = [...new Set(workRequested)].filter((k) => k !== "instruction" && !kinds.has(k));
  const compound = work.length >= 2 || new Set([...kinds, ...workRequested]).size >= 2;
  if (!compound) return { checked: false, work_asks: work.length, violations: [] };
  const v: string[] = [];
  for (const k of lost) v.push(`the message requests ${k} work (work_requested) but no ask has kind ${k} — list it as its own ask with its own part`);
  const byId = new Map(request.parts.map((p) => [p.id, p]));
  const say = (a: Ask) => `"${a.text.slice(0, 60)}"`;

  for (const a of work) {
    if (!a.part_id || !byId.has(a.part_id)) { v.push(`the ask ${say(a)} (${a.kind}) has no part — every ask needs its own part`); continue; }
    const p = byId.get(a.part_id)!;
    if (!SERVES[a.kind as Exclude<AskKind, "instruction">].includes(p.objective)) {
      v.push(`the ask ${say(a)} (${a.kind}) is served by ${p.id} with objective ${p.objective}, which cannot serve it`);
    }
    const ent = ENTITY[a.kind];
    if (ent && p.subject.entity !== ent) v.push(`the ask ${say(a)} (${a.kind}) is about people, but ${p.id} is on ${p.subject.entity} — people work is its own part on entity person`);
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
  // People work needs the companies it looks inside, and contact checks need the people.
  const people = firstOf("find_people");
  const contacts = firstOf("verify_contacts");
  const companies = qualify ?? discovery;
  if (people && companies && people.part_id !== companies.part_id && !dependsOn(request.parts, byId.get(people.part_id!)!, companies.part_id!)) {
    v.push(`${people.part_id} must depend on ${companies.part_id} (it finds people at those companies)`);
  }
  if (contacts && people && contacts.part_id !== people.part_id && !dependsOn(request.parts, byId.get(contacts.part_id!)!, people.part_id!)) {
    v.push(`${contacts.part_id} must depend on ${people.part_id} (it checks the people that part finds)`);
  }
  return { checked: true, work_asks: work.length, violations: [...new Set(v)], work_requested: [...new Set(workRequested)], lost };
}

/** An objective put back by `restoreLostObjectives`. */
export interface RestoredObjective { kind: AskKind; part_id: string; anchored_on: string }

/**
 * THE BOUNDED STRUCTURAL REPAIR (2026-12-18). Runs only after the single model repair, and only for
 * a kind of work the model's OWN checklist ticked that its reading still does not carry. It restores
 * only kinds whose shape is fixed by the parts already present — people work on a company population
 * the reading already has — so nothing is guessed:
 *
 *   find_people      research on person, on the companies the qualify part checks (else the
 *                    discovery finds), roles left open (the Company Brain's personas fill them as
 *                    editable defaults downstream)
 *   verify_contacts  research on person, on the people the find_people part finds
 *
 * A recommendation part, if any, is made to depend on the restored part, so the mission stays
 * connected. Any other lost kind is left as a remaining violation (reported, never invented). PURE.
 */
export function restoreLostObjectives(request: RequestV1, asks: readonly Ask[], lost: readonly AskKind[]):
  { request: RequestV1; asks: Ask[]; restored: RestoredObjective[] } {
  const parts: Array<RequestPart & { depends_on: string[] }> = request.parts.map((p) => ({ ...p, depends_on: [...(p.depends_on ?? [])] }));
  const outAsks = [...asks];
  const restored: RestoredObjective[] = [];
  const byKind = (k: AskKind) => outAsks.find((a) => a.kind === k && a.part_id && parts.some((p) => p.id === a.part_id));
  const companyPart = () => {
    const a = byKind("qualify") ?? byKind("discover_new");
    const p = a && parts.find((x) => x.id === a.part_id);
    return p && p.subject.entity === "company" ? p : undefined;
  };
  const nextId = () => { let n = parts.length + 1; while (parts.some((p) => p.id === `p${n}`)) n++; return `p${n}`; };
  const add = (kind: AskKind, anchor: (typeof parts)[number], refText: string) => {
    const id = nextId();
    const rec = byKind("evaluate_recommend");
    const recPart = rec && parts.find((p) => p.id === rec.part_id);
    // Parts are routed in order: the restored part goes after its anchor and before the
    // recommendation that uses it, so the steps stay connected.
    const at = recPart ? parts.indexOf(recPart) : parts.length;
    parts.splice(Math.max(at, parts.indexOf(anchor) + 1), 0, {
      id, objective: "research",
      subject: { entity: "person", references: [{ kind: "prior_result", value: refText, cardinality: "all" }] },
      output: { shape: "records", count: null, completeness: "all", medium: "text" },
      depends_on: [anchor.id],
    });
    outAsks.push({ text: `(restored: ${kind} — ticked in work_requested, missing from the reading)`, kind, part_id: id });
    if (recPart && !recPart.depends_on.includes(id)) recPart.depends_on.push(id);
    restored.push({ kind, part_id: id, anchored_on: anchor.id });
  };
  if (lost.includes("find_people") && !byKind("find_people")) {
    const anchor = companyPart();
    if (anchor) add("find_people", anchor, "the people at those companies");
  }
  if (lost.includes("verify_contacts") && !byKind("verify_contacts")) {
    const a = byKind("find_people");
    const anchor = a && parts.find((p) => p.id === a.part_id);
    if (anchor && anchor.subject.entity === "person") add("verify_contacts", anchor, "the contacts of those people");
  }
  if (!restored.length) return { request, asks: [...asks], restored };
  return { request: { ...request, parts }, asks: outAsks, restored };
}

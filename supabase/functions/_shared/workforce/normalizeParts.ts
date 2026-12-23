// PART NORMALISATION — one task per independent objective (2026-12-12).
//
// The understanding layer splits a message into parts. Two splitting errors turned one LISA request
// into a multi-agent mission with duplicate discovery steps (Brain TEST, P0 Test 1):
//   • a QUALIFIER of an objective (a scope clause, an exclusion, a limit) read as a part of its own;
//   • the SAME objective read twice (two market-event discovery parts for one scan).
// This step repairs both from the understanding's own structure — never from keywords:
//   1. A scope fragment: a discovery part (source / monitor, no references) that NO work ask in the
//      model's own ask inventory points at, while another discovery part is pointed at, is a
//      qualifier of that part. It is folded into it.
//   2. Fact extraction: research on the EVENTS (entity signal) one event discovery in this message finds,
//      that nothing else waits on, is reading the announcements' facts — part of that discovery.
//      An explanation or analysis of the findings (read / converse) stays a separate part.
//   3. Equivalent parts: two independent discovery parts for MARKET EVENTS (entity signal / market)
//      are one scan; two COMPANY discovery parts are merged only when they are the same ask (same
//      events, no references, same output). Different populations stay separate objectives.
// Folding only unions qualifiers: filters, requirements, exclusions, evidence, conditions; the
// tighter of two limits wins. A merged part keeps every dependency. Research, qualification,
// analysis and content parts are never merged or folded here. PURE.
import type { RequestConstraints, RequestLimits, RequestPart, RequestV1 } from "../requestV1.ts";

export interface AskLike { kind: string; part_id: string | null }
/**
 * A part whose objective was corrected from the model's own ask inventory (2026-12-16, S2):
 * "research" on records the workspace ALREADY holds, asked for only to analyse them (rank, compare,
 * judge fit, report missing evidence), is a read. Analysis never authorises acquiring new evidence.
 */
export type PartRewrite =
  | { part: string; from: "research"; to: "read"; why: "analysis_of_held_records" }
  /**
   * R3 (2026-12-19): the part's SUBJECT corrected from the asks that point at it. Hosted L6 ("…check which
   * of those companies fit our ICP, and recommend the three best to approach") had qualify:p2 on a part
   * shaped as people work, so route.ts planned decision-maker discovery instead of company verification.
   * Company work (qualify, assess_fit) is on companies; people work (find_people, verify_contacts) is on
   * people. Only when EVERY work ask on the part agrees; role words removed from a company part are kept here.
   */
  | { part: string; from: "person_work" | "company_work"; to: "company_work" | "person_work"; why: "company_ask" | "people_ask"; dropped_roles?: string[] };
export interface PartMerge { into: string; from: string; why: "scope_fragment" | "fact_extraction" | "equivalent_event_discovery" | "duplicate_company_discovery" }

const DISCOVERY = new Set(["source", "monitor"]);
const EVENT_ENTITIES = new Set(["signal", "market"]);
const isDiscovery = (p: RequestPart) => DISCOVERY.has(p.objective) && !(p.subject.references ?? []).length;
const events = (p: RequestPart) => [...new Set((p.requirements ?? []).map((r) => r.event as string))].sort().join(",");
const uniq = <T>(xs: T[], key: (x: T) => string) => { const seen = new Set<string>(); return xs.filter((x) => { const k = key(x); if (seen.has(k)) return false; seen.add(k); return true; }); };

function tighter(a?: RequestLimits, b?: RequestLimits): RequestLimits | undefined {
  if (!a) return b; if (!b) return a;
  const min = (x?: number | null, y?: number | null) => x == null ? y ?? null : y == null ? x : Math.min(x, y);
  return { max_searches: min(a.max_searches, b.max_searches), max_source_reads: min(a.max_source_reads, b.max_source_reads),
    max_results: min(a.max_results, b.max_results), max_spend_usd: min(a.max_spend_usd, b.max_spend_usd) };
}
export function mergeConstraints(a?: RequestConstraints, b?: RequestConstraints): RequestConstraints | undefined {
  if (!a) return b; if (!b) return a;
  const out: RequestConstraints = {
    exclusions: uniq([...(a.exclusions ?? []), ...(b.exclusions ?? [])], (x) => `${x.kind}|${x.event ?? ""}|${x.value.toLowerCase()}`),
    requirements_exclusive: !!(a.requirements_exclusive || b.requirements_exclusive),
    evidence: uniq([...(a.evidence ?? []), ...(b.evidence ?? [])], (x) => x.toLowerCase()),
    limits: tighter(a.limits, b.limits),
    conditions: uniq([...(a.conditions ?? []), ...(b.conditions ?? [])], (x) => x.toLowerCase()),
  };
  return out;
}
/** `from` folded into `into`: the union of its qualifiers. */
function fold(into: RequestPart, from: RequestPart): RequestPart {
  return {
    ...into,
    subject: { ...into.subject, filters: uniq([...(into.subject.filters ?? []), ...(from.subject.filters ?? [])], (f) => JSON.stringify(f)) },
    requirements: uniq([...(into.requirements ?? []), ...(from.requirements ?? [])], (r) => `${r.event}|${(r.phrase ?? "").toLowerCase()}`),
    ...(mergeConstraints(into.constraints, from.constraints) ? { constraints: mergeConstraints(into.constraints, from.constraints) } : {}),
    output: { ...into.output, count: into.output.count ?? from.output.count ?? null },
    depends_on: [...new Set([...(into.depends_on ?? []), ...(from.depends_on ?? [])])],
  };
}

const filtersKey = (p: RequestPart) => JSON.stringify((p.subject.filters ?? []).map((f) => JSON.stringify(f)).sort());
const limitsKey = (p: RequestPart) => JSON.stringify(p.constraints?.limits ?? null);
/** Two event discoveries are one scan when one carries no qualifiers, or both carry the same ones. */
function compatible(a: RequestPart, b: RequestPart): boolean {
  const bare = (p: RequestPart) => !(p.subject.filters ?? []).length && !p.constraints?.limits;
  return bare(a) || bare(b) || (filtersKey(a) === filtersKey(b) && limitsKey(a) === limitsKey(b));
}

/** Does `a` (transitively) depend on `b`? */
function dependsOn(parts: RequestPart[], a: string, b: string, seen = new Set<string>()): boolean {
  if (seen.has(a)) return false; seen.add(a);
  const p = parts.find((x) => x.id === a);
  return !!p && (p.depends_on ?? []).some((d) => d === b || dependsOn(parts, d, b, seen));
}

/** Ask kinds that analyse what is held. None of them asks for new evidence. */
const ANALYSIS_ASKS: ReadonlySet<string> = new Set(["use_existing", "assess_fit", "evaluate_recommend", "opinion"]);
/** References to records the workspace or this conversation already holds (never a bare name). */
const HELD_REFS: ReadonlySet<string> = new Set(["saved_set", "prior_result"]);

export function normalizeParts(request: RequestV1, asks: readonly AskLike[] | null | undefined): { request: RequestV1; merges: PartMerge[]; rewrites: PartRewrite[] } {
  let parts = request.parts.map((p) => ({ ...p }));
  const merges: PartMerge[] = [];
  const rewrites: PartRewrite[] = [];

  // 0. ANALYSIS OF HELD RECORDS IS NOT RESEARCH (S2, Brain TEST 2026-12-14). "Which of our 10 existing
  // leads best match our ICP? Rank them and explain what evidence is missing" was read once as research
  // (→ an ATLAS verification mission) and once as read (→ ORION answered from the 10 stored leads). The
  // model's OWN ask inventory says which it is: a research part over held records (saved set / earlier
  // result, nothing this message discovers upstream) that only analytical asks point at is a read.
  // An explicit verification ask ("verify them", kind qualify) keeps it research. No inventory, or no
  // ask pointing at the part: unchanged (nothing to judge from).
  const discoveryIds = new Set(parts.filter((p) => DISCOVERY.has(p.objective)).map((p) => p.id));
  for (const p of parts) {
    if (p.objective !== "research") continue;
    const refs = p.subject.references ?? [];
    if (!refs.length || !refs.every((r) => HELD_REFS.has(r.kind))) continue;
    if ([...discoveryIds].some((d) => dependsOn(parts, p.id, d))) continue;
    const pointing = (asks ?? []).filter((a) => a.part_id === p.id && a.kind !== "instruction");
    if (!pointing.length || !pointing.every((a) => ANALYSIS_ASKS.has(a.kind))) continue;
    rewrites.push({ part: p.id, from: "research", to: "read", why: "analysis_of_held_records" });
  }
  if (rewrites.length) {
    const ids = new Set(rewrites.map((r) => r.part));
    parts = parts.map((p) => ids.has(p.id) ? { ...p, objective: "read" as const } : p);
  }
  // 0b. WORK FOLLOWS THE ASK (R3). The kind of work the user asked for decides whether a part is about
  // companies or about people — not a role word or a person entity the reading attached to it.
  const COMPANY_ASKS: ReadonlySet<string> = new Set(["qualify", "assess_fit"]);
  const PEOPLE_ASKS: ReadonlySet<string> = new Set(["find_people", "verify_contacts"]);
  const isRole = (f: { field: string }) => String(f.field) === "role";
  parts = parts.map((p) => {
    if (p.objective !== "research" && p.objective !== "read") return p;
    const pointing = (asks ?? []).filter((a) => a.part_id === p.id && a.kind !== "instruction" && a.kind !== "opinion");
    if (!pointing.length) return p;
    const filters = p.subject.filters ?? [];
    if (pointing.every((a) => COMPANY_ASKS.has(a.kind)) && (p.subject.entity === "person" || filters.some((f) => isRole(f) && f.op !== "not"))) {
      const dropped = filters.filter(isRole).flatMap((f) => Array.isArray(f.value) ? f.value : [f.value]).map((x) => String(x ?? "")).filter(Boolean);
      rewrites.push({ part: p.id, from: "person_work", to: "company_work", why: "company_ask", ...(dropped.length ? { dropped_roles: dropped } : {}) });
      return { ...p, subject: { ...p.subject, entity: "company" as const, filters: filters.filter((f) => !isRole(f)) } };
    }
    if (p.objective === "research" && pointing.every((a) => PEOPLE_ASKS.has(a.kind)) && p.subject.entity === "company") {
      rewrites.push({ part: p.id, from: "company_work", to: "person_work", why: "people_ask" });
      return { ...p, subject: { ...p.subject, entity: "person" as const } };
    }
    return p;
  });
  const apply = (into: string, from: string, why: PartMerge["why"]) => {
    const a = parts.find((p) => p.id === into)!, b = parts.find((p) => p.id === from)!;
    parts = parts.filter((p) => p.id !== from).map((p) => p.id === into ? fold(a, b)
      : { ...p, depends_on: [...new Set((p.depends_on ?? []).map((d) => d === from ? into : d))] });
    parts = parts.map((p) => ({ ...p, depends_on: (p.depends_on ?? []).filter((d) => d !== p.id) }));
    merges.push({ into, from, why });
  };
  const independent = (a: RequestPart, b: RequestPart) => !dependsOn(parts, a.id, b.id) && !dependsOn(parts, b.id, a.id);

  // 1. Scope fragments: discovery parts no work ask points at, while another discovery part is pointed at.
  const work = (asks ?? []).filter((a) => a.kind !== "instruction" && a.kind !== "opinion");
  const pointed = new Set(work.map((a) => a.part_id).filter((x): x is string => !!x));
  if (pointed.size) {
    for (const frag of [...parts]) {
      if (pointed.has(frag.id) || !isDiscovery(frag)) continue;
      if (parts.some((p) => (p.depends_on ?? []).includes(frag.id))) continue; // something waits on it: an objective
      const hosts = parts.filter((p) => p.id !== frag.id && pointed.has(p.id) && isDiscovery(p) && independent(p, frag));
      const sameFamily = (p: RequestPart) => EVENT_ENTITIES.has(p.subject.entity) === EVENT_ENTITIES.has(frag.subject.entity);
      // Only an unambiguous host: one candidate, or exactly one of the same entity family.
      const host = hosts.length === 1 ? hosts[0] : hosts.filter(sameFamily).length === 1 ? hosts.filter(sameFamily)[0] : null;
      if (host) apply(host.id, frag.id, "scope_fragment");
    }
  }
  // 2. Fact extraction.
  for (const r of [...parts]) {
    if (r.objective !== "research" || r.subject.entity !== "signal") continue;
    const deps = r.depends_on ?? [];
    const host = deps.length === 1 ? parts.find((p) => p.id === deps[0]) : undefined;
    if (!host || !isDiscovery(host) || !EVENT_ENTITIES.has(host.subject.entity)) continue;
    if (parts.some((p) => (p.depends_on ?? []).includes(r.id))) continue;
    if ((r.subject.references ?? []).some((x) => x.kind !== "prior_result")) continue;
    parts = parts.filter((p) => p.id !== r.id);
    parts = parts.map((p) => p.id === host.id ? fold(host, { ...r, depends_on: [], subject: { ...r.subject, filters: [] } }) : p);
    merges.push({ into: host.id, from: r.id, why: "fact_extraction" });
  }
  // 3. Equivalent parts.
  for (let changed = true; changed;) {
    changed = false;
    outer: for (const a of parts) for (const b of parts) {
      if (a.id === b.id || a.objective !== b.objective || !isDiscovery(a) || !isDiscovery(b) || !independent(a, b)) continue;
      if (parts.indexOf(b) < parts.indexOf(a)) continue;
      // Same scan only when neither narrows the population differently: differing filters or limits are
      // two qualified objectives and stay separate parts (their qualifiers stay with them).
      if (EVENT_ENTITIES.has(a.subject.entity) && EVENT_ENTITIES.has(b.subject.entity) && compatible(a, b)) {
        apply(a.id, b.id, "equivalent_event_discovery"); changed = true; break outer;
      }
      if (a.subject.entity === "company" && b.subject.entity === "company" && events(a) === events(b)
        && a.output.shape === b.output.shape && JSON.stringify(a.subject.filters ?? []) === JSON.stringify(b.subject.filters ?? [])) {
        apply(a.id, b.id, "duplicate_company_discovery"); changed = true; break outer;
      }
    }
  }
  const changed = merges.length || rewrites.length;
  // The dominant objective follows: a request with no research left is not a research request.
  const objective = request.objective === "research" && rewrites.some((r) => r.to === "read") && !parts.some((p) => p.objective === "research") ? "read" as const : request.objective;
  return { request: changed ? { ...request, objective, parts } : request, merges, rewrites };
}

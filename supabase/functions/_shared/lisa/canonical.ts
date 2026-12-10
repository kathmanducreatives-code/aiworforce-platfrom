// LISA · READ-TIME CANONICAL EVENTS (V2.2, 2026-12-09). PURE, no imports beyond pure helpers, so the
// Signals page (src/), ORION, ATLAS, mission handoffs, counts and briefs all use this one rule.
//
// THE DEFECT: V2.1 stored one real-world event under several dedupe keys (e.g. Bayer's plant as
// "…|plant-ohio-2026" from a dispatch and "…|plant-new-albany-2026" from a trade article). V2.2 writes
// new events under a grounded key and lists the keys it covers in `lisa.supersedes_keys`, but stored
// rows are never rewritten or deleted (historical records are kept as they are). So every reader must
// collapse them the same way, at read time, without a migration.
//
// RULE (conservative; when in doubt rows stay separate):
//   1. EXPLICIT: a row whose dedupe_key another row lists in `lisa.supersedes_keys` belongs to that row's event.
//   2. HISTORICAL DUPLICATE: two LISA rows are one event when ALL hold:
//        same subject_type and signal_type; same company (normalised name, or the same domain) that is not
//        an unresolved candidate; no two different stated domains; and a compatible event instance —
//        identical, or (expansion only) a state-only place ("plant-ohio-2026") and exactly ONE city-level
//        event of the same facility class and year whose text names that state; or a PLACELESS instance
//        (its place is only facility words, e.g. V2.1's "site-new-manufacturing-site-2026" taken from a
//        title-case headline) and exactly ONE event of the same year whose city the placeless row's own
//        text names ("…in New Albany, Ohio" → "site-new-albany-2026"; historical audit 2026-12-09).
//      Rows whose stored facts state different investments (>10% apart) or different cities never merge.
//   3. The representative is the V2.2 row with grounded facts, else the row with the most evidence
//      sources, else the newest. The others are listed in `duplicate_ids` and never shown as separate
//      opportunities, counted twice or handed off twice.
// Rows without a `normalized_value.lisa` block (Lead missions, Radar) pass through unchanged.

import { factDisagreements, type EventFactsV1, type FactConflictV1 } from "./eventFacts.ts";
import { normalizeCompany } from "./sourceQuality.ts";

export const US_STATE_NAMES = ["alabama", "alaska", "arizona", "arkansas", "california", "colorado", "connecticut", "delaware", "florida", "georgia", "hawaii", "idaho", "illinois", "indiana", "iowa", "kansas", "kentucky", "louisiana", "maine", "maryland", "massachusetts", "michigan", "minnesota", "mississippi", "missouri", "montana", "nebraska", "nevada", "new hampshire", "new jersey", "new mexico", "new york", "north carolina", "north dakota", "ohio", "oklahoma", "oregon", "pennsylvania", "rhode island", "south carolina", "south dakota", "tennessee", "texas", "utah", "vermont", "virginia", "washington", "west virginia", "wisconsin", "wyoming"];

/** The columns a reader must select for canonicalisation to work. */
export const CANONICAL_COLUMNS = "id, dedupe_key, signal_type, subject_type, subject_key, observed_at, normalized_value";

export interface CanonicalInputRow {
  id: string;
  workspace_id?: string | null;
  dedupe_key?: string | null;
  signal_type?: string | null;
  subject_type?: string | null;
  subject_key?: string | null;
  observed_at?: string | null;
  normalized_value?: unknown;
}

export interface CanonicalGroup<T> {
  /** The row every surface shows, counts and hands off. */
  row: T;
  /** The other stored rows of the same real-world event (never shown separately). */
  duplicates: T[];
  duplicate_ids: string[];
  /** Why each duplicate was folded in: "supersedes_key" | "historical_duplicate". */
  reasons: Record<string, "supersedes_key" | "historical_duplicate">;
}

type Lisa = {
  schema?: string; supersedes_keys?: unknown; event_instance?: unknown; company?: { name?: unknown; domain?: unknown };
  facts?: { facts?: Array<{ field?: string; value?: unknown; unit?: unknown }> } | null; title?: unknown; description?: unknown;
};
const lisaOf = (r: CanonicalInputRow): Lisa | null => {
  const nv = r.normalized_value as { lisa?: Lisa } | null | undefined;
  return nv && typeof nv === "object" && nv.lisa && typeof nv.lisa === "object" ? nv.lisa : null;
};
const str = (v: unknown) => (typeof v === "string" ? v : "");
const domainOf = (r: CanonicalInputRow) => {
  const l = lisaOf(r);
  const nv = r.normalized_value as { company_domain?: unknown } | null;
  return (str(l?.company?.domain) || str(nv?.company_domain)).toLowerCase().replace(/^www\./, "") || null;
};
const companyOf = (r: CanonicalInputRow) => {
  const l = lisaOf(r);
  const nv = r.normalized_value as { company_name?: unknown } | null;
  return normalizeCompany(str(l?.company?.name) || str(nv?.company_name));
};
const unresolved = (r: CanonicalInputRow) => (r.subject_key ?? "").startsWith("unresolved-") || !companyOf(r);
const instanceOf = (r: CanonicalInputRow) => str(lisaOf(r)?.event_instance) || (r.dedupe_key ?? "").split("|")[3] || "";
const grounded = (r: CanonicalInputRow) => Array.isArray(lisaOf(r)?.facts?.facts) && (lisaOf(r)!.facts!.facts!.length > 0);
const factValue = (r: CanonicalInputRow, field: string) => lisaOf(r)?.facts?.facts?.find((f) => f.field === field) ?? null;
const textOf = (r: CanonicalInputRow) => `${str(lisaOf(r)?.title)} ${str(lisaOf(r)?.description)}`.toLowerCase();

/** A state-only expansion instance: "<facility>-<state>-<year>" → {facility, state, year}. */
function stateOnlyInstance(inst: string): { facility: string; state: string; year: string } | null {
  const m = /^(.+)-(\d{4})$/.exec(inst);
  if (!m) return null;
  for (const st of [...US_STATE_NAMES].sort((a, b) => b.length - a.length)) {
    const s = st.replace(/ /g, "-");
    if (m[1].endsWith(`-${s}`) && m[1].length > s.length + 1) return { facility: m[1].slice(0, -(s.length + 1)), state: st, year: m[2] };
  }
  return null;
}

/** An expansion instance "<facility class>-<place>-<year>" split into its parts (known classes only). */
const FACILITY_CLASSES = ["distribution-center", "r-and-d", "plant", "site", "office", "store", "market"];
function instanceParts(inst: string): { facility: string; place: string; year: string } | null {
  const m = /^(.+)-(\d{4})$/.exec(inst);
  if (!m) return null;
  const facility = FACILITY_CLASSES.find((c) => m[1].startsWith(`${c}-`));
  return facility ? { facility, place: m[1].slice(facility.length + 1), year: m[2] } : null;
}
/** A place made only of facility / headline words names no place ("new-manufacturing-site"). */
const NOT_A_PLACE = new Set(["new", "the", "a", "its", "first", "largest", "next", "generation", "advanced", "manufacturing", "production",
  "site", "sites", "plant", "facility", "factory", "warehouse", "distribution", "logistics", "center", "centre", "campus", "hub",
  "headquarters", "hq", "office", "operations", "investment", "expansion", "billion", "million", "jobs"]);
const placeless = (inst: string) => { const p = instanceParts(inst); return !!p && p.place.split("-").every((w) => NOT_A_PLACE.has(w)); };

/**
 * A folded duplicate whose read facts state a figure or date differently from the representative's
 * (same field and scope) must not lose it: the disagreement is added to the representative's
 * `lisa.facts.conflicts`, so no reader holds either value. Rows that state different projects never fold.
 */
function withDisagreements<T extends CanonicalInputRow>(rep: T, duplicates: T[]): T {
  const facts = lisaOf(rep)?.facts as EventFactsV1 | null | undefined;
  if (!facts || !Array.isArray(facts.facts)) return rep;
  const found: FactConflictV1[] = [];
  for (const d of duplicates) {
    const df = lisaOf(d)?.facts as EventFactsV1 | null | undefined;
    if (df && Array.isArray(df.facts)) found.push(...factDisagreements(facts, df));
  }
  if (!found.length) return rep;
  const nv = rep.normalized_value as Record<string, unknown>;
  const lisa = lisaOf(rep) as Record<string, unknown>;
  return { ...rep, normalized_value: { ...nv, lisa: { ...lisa, facts: { ...facts, conflicts: [...(facts.conflicts ?? []), ...found] } } } };
}

/** Do the stored facts of two rows state a different project? */
function factsConflict(a: CanonicalInputRow, b: CanonicalInputRow): boolean {
  const ia = factValue(a, "investment"), ib = factValue(b, "investment");
  if (ia && ib) {
    const na = Number(ia.value), nb = Number(ib.value);
    if (str(ia.unit) !== str(ib.unit)) return true;
    if (!(na > 0 && nb > 0 && Math.abs(na - nb) / Math.min(na, nb) <= 0.1)) return true;
  }
  const ca = factValue(a, "facility_city"), cb = factValue(b, "facility_city");
  return !!(ca && cb && normalizeCompany(str(ca.value)) !== normalizeCompany(str(cb.value)));
}

function sameCompany(a: CanonicalInputRow, b: CanonicalInputRow): boolean {
  if (unresolved(a) || unresolved(b)) return false;
  const da = domainOf(a), db = domainOf(b);
  if (da && db) return da === db;
  return companyOf(a) === companyOf(b);
}

function rank<T extends CanonicalInputRow>(r: T, evidenceCount: (r: T) => number): [number, number, number, number] {
  return [lisaOf(r)?.schema === "lisa-v2.2" ? 1 : 0, grounded(r) ? 1 : 0, evidenceCount(r), Date.parse(r.observed_at ?? "") || 0];
}
function better<T extends CanonicalInputRow>(a: T, b: T, ev: (r: T) => number): boolean {
  const ra = rank(a, ev), rb = rank(b, ev);
  for (let i = 0; i < ra.length; i++) if (ra[i] !== rb[i]) return ra[i] > rb[i];
  return a.id < b.id;
}

/**
 * Collapse stored rows into one entry per real-world event. Order of the input is kept (by each
 * group's representative's first position). `evidenceCount` is optional (rows with more independent
 * sources are preferred as the representative).
 */
export function canonicalEvents<T extends CanonicalInputRow>(rows: T[], evidenceCount: (r: T) => number = defaultEvidenceCount): CanonicalGroup<T>[] {
  // A row with no id cannot be identified, so it is never folded: it stays its own event, in place.
  const hasId = (r: T) => typeof r.id === "string" && r.id.length > 0;
  if (!rows.every(hasId)) {
    const grouped = canonicalEvents(rows.filter(hasId), evidenceCount);
    const seen = new Set<string>();
    const out: CanonicalGroup<T>[] = [];
    for (const r of rows) {
      if (!hasId(r)) { out.push({ row: r, duplicates: [], duplicate_ids: [], reasons: {} }); continue; }
      const g = grouped.find((x) => x.row.id === r.id || x.duplicate_ids.includes(r.id));
      if (g && !seen.has(g.row.id)) { seen.add(g.row.id); out.push(g); }
    }
    return out;
  }
  const parent = new Map<string, string>();
  const reason = new Map<string, "supersedes_key" | "historical_duplicate">();
  const find = (id: string): string => { let p = parent.get(id) ?? id; while (p !== (parent.get(p) ?? p)) p = parent.get(p)!; return p; };
  const members = (root: string) => rows.filter((r) => find(r.id) === root);
  const union = (a: T, b: T, why: "supersedes_key" | "historical_duplicate") => {
    const ra = find(a.id), rb = find(b.id);
    if (ra === rb) return;
    // Never fold a group into another when any pair of their rows states a different project.
    if (members(ra).some((x) => members(rb).some((y) => factsConflict(x, y)))) return;
    parent.set(rb, ra);
    reason.set(b.id, why);
  };
  const lisa = rows.filter((r) => lisaOf(r));
  // 1. Explicit supersession.
  const byKey = new Map(lisa.filter((r) => r.dedupe_key).map((r) => [r.dedupe_key!, r]));
  for (const r of lisa) {
    const keys = lisaOf(r)!.supersedes_keys;
    if (!Array.isArray(keys)) continue;
    for (const k of keys) {
      const old = typeof k === "string" ? byKey.get(k) : undefined;
      if (old && old.id !== r.id && (old.workspace_id ?? null) === (r.workspace_id ?? null)) union(r, old, "supersedes_key");
    }
  }
  // 2a. Historical duplicates with the identical event instance.
  for (let i = 0; i < lisa.length; i++) {
    for (let j = i + 1; j < lisa.length; j++) {
      const a = lisa[i], b = lisa[j];
      if ((a.workspace_id ?? null) !== (b.workspace_id ?? null)) continue;
      if (a.subject_type !== b.subject_type || a.signal_type !== b.signal_type) continue;
      if (!instanceOf(a) || instanceOf(a) !== instanceOf(b) || !sameCompany(a, b)) continue;
      union(a, b, "historical_duplicate");
    }
  }
  // 2b. A state-only expansion folds into exactly ONE city-level event of that state (same facility class, year).
  for (const g of lisa) {
    const so = stateOnlyInstance(instanceOf(g));
    if (!so) continue;
    const targets = lisa.filter((m) => m !== g && find(m.id) !== find(g.id)
      && (m.workspace_id ?? null) === (g.workspace_id ?? null)
      && m.subject_type === g.subject_type && m.signal_type === g.signal_type && sameCompany(m, g)
      && !stateOnlyInstance(instanceOf(m))
      && instanceOf(m).startsWith(`${so.facility}-`) && instanceOf(m).endsWith(`-${so.year}`)
      && new RegExp(`\\b${so.state}\\b`).test(textOf(m)));
    const roots = new Set(targets.map((t) => find(t.id)));
    if (roots.size === 1) union(targets[0], g, "historical_duplicate");
  }
  // 2c. A placeless expansion folds into exactly ONE event of the same year whose city its own text names.
  for (const g of lisa) {
    if (!placeless(instanceOf(g))) continue;
    const gp = instanceParts(instanceOf(g))!;
    const text = textOf(g);
    const targets = lisa.filter((m) => {
      if (m === g || find(m.id) === find(g.id) || (m.workspace_id ?? null) !== (g.workspace_id ?? null)) return false;
      if (m.subject_type !== g.subject_type || m.signal_type !== g.signal_type || !sameCompany(m, g)) return false;
      const mp = instanceParts(instanceOf(m));
      if (!mp || mp.year !== gp.year || placeless(instanceOf(m)) || stateOnlyInstance(instanceOf(m))) return false;
      return new RegExp(`\\b${mp.place.replace(/-/g, "[ -]")}\\b`).test(text);
    });
    const roots = new Set(targets.map((t) => find(t.id)));
    if (roots.size === 1) union(targets[0], g, "historical_duplicate");
  }
  // 3. Representatives, in input order.
  const groups = new Map<string, T[]>();
  for (const r of rows) {
    const root = find(r.id);
    groups.set(root, [...(groups.get(root) ?? []), r]);
  }
  const out: CanonicalGroup<T>[] = [];
  for (const g of groups.values()) {
    const best = g.reduce((b, r) => (better(r, b, evidenceCount) ? r : b), g[0]);
    const duplicates = g.filter((r) => r !== best);
    const rep = withDisagreements(best, duplicates);
    const reasons: CanonicalGroup<T>["reasons"] = {};
    for (const d of duplicates) reasons[d.id] = reason.get(d.id) ?? "historical_duplicate";
    out.push({ row: rep, duplicates, duplicate_ids: duplicates.map((d) => d.id), reasons });
  }
  const pos = new Map(rows.map((r, i) => [r.id, i]));
  return out.sort((a, b) => Math.min(...[a.row, ...a.duplicates].map((r) => pos.get(r.id)!)) - Math.min(...[b.row, ...b.duplicates].map((r) => pos.get(r.id)!)));
}

const evidenceOf = (r: CanonicalInputRow): Array<{ url?: unknown }> => {
  const ev = (lisaOf(r) as { evidence?: unknown } | null)?.evidence;
  return Array.isArray(ev) ? ev as Array<{ url?: unknown }> : [];
};
const defaultEvidenceCount = (r: CanonicalInputRow) => evidenceOf(r).length;

/**
 * The rows every surface shows: one per real-world event. The representative keeps its own fields and
 * gains the duplicates' evidence sources (by URL) and `lisa.duplicate_ids`, so no source is lost.
 */
export function canonicalRows<T extends CanonicalInputRow>(rows: T[], evidenceCount: (r: T) => number = defaultEvidenceCount): T[] {
  return canonicalEvents(rows, evidenceCount).map((g) => {
    if (!g.duplicates.length) return g.row;
    const nv = g.row.normalized_value as Record<string, unknown>;
    const lisa = lisaOf(g.row) as Record<string, unknown>;
    const evidence = [...evidenceOf(g.row)];
    for (const d of g.duplicates) for (const e of evidenceOf(d)) if (!evidence.some((x) => x.url === e.url)) evidence.push(e);
    return { ...g.row, normalized_value: { ...nv, lisa: { ...lisa, ...(evidence.length ? { evidence } : {}), duplicate_ids: g.duplicate_ids } } };
  });
}

/** How many distinct real-world events these rows are (for counts and summaries). */
export function canonicalCount<T extends CanonicalInputRow>(rows: T[]): number {
  return canonicalEvents(rows).length;
}

/** For a single-row reader (handoff by id): the representative of the event `id` belongs to, among `siblings`. */
export function canonicalFor<T extends CanonicalInputRow>(id: string, siblings: T[], evidenceCount: (r: T) => number = defaultEvidenceCount): CanonicalGroup<T> | null {
  return canonicalEvents(siblings, evidenceCount).find((g) => g.row.id === id || g.duplicate_ids.includes(id)) ?? null;
}

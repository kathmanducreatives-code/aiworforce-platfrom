// LISA V2.2 · EVENT REFINEMENT: from snippet observations to events grounded in the source.
//
// Snippet extraction guesses a company, a place, a facility class and a date from a headline. When the
// original source has been read (sourceReading.ts), its validated facts REPLACE those guesses for every
// observation of the event: identity, domain, date and date precision, location and facility class.
// The event is then re-keyed, so two headlines about one project ("site in New Albany" and "plant in
// Ohio") become one event once either page is read.
//
// CONSERVATIVE MERGING. Two groups merge only when they describe the same project:
//   * same subject, signal type, facility class and year (the dedupe key), and
//   * the places are compatible: equal, or one is only a US state and the other is a city IN that
//     state (state-only reports are folded into the single city-level event; with two candidate
//     cities nothing is merged), and
//   * no read source contradicts the other (different stated investment amounts or cities).
// Same company + same city + same year is NOT enough when the sources state different projects.
// Evidence is never discarded: a merge unions the observations; a refused merge keeps both events.
//
// IDENTITY. An observation whose name was unresolved (a government announcer, a category word, a
// publisher) becomes a company ONLY from a validated `company_name` fact quoted from the page. If no
// fact names one, the event is dropped as `identity_unresolved` (counted, never stored as a company).
//
// PURE.

import { assessCandidateName } from "./identity.ts";
import { factDisagreements, factsOf, firstFact, type EventFactsV1, type FactV1 } from "./eventFacts.ts";
import { slug } from "./extract.ts";
import { dedupeKeyFor, eventInstance, legacyDedupeKey, SIGNAL_TYPE, subjectKeyFor } from "./verify.ts";
import { normalizeCompany, normalizeUrl } from "./sourceQuality.ts";
import type { DatePrecision } from "./window.ts";
import type { Observation, WatchSubject } from "./types.ts";

export interface ObsGroup {
  key: string;
  obs: Observation[];
  instance: string;
  signalType: string;
  subjectKey: string;
  legacy: string | null;
  /** Facts read from this event's original source (null when not read). */
  facts: EventFactsV1 | null;
  /** Snippet-stage keys this event now covers (V2.1 used them as event keys). */
  origin_keys?: string[];
}

const US_STATES = ["alabama", "alaska", "arizona", "arkansas", "california", "colorado", "connecticut", "delaware", "florida", "georgia", "hawaii", "idaho", "illinois", "indiana", "iowa", "kansas", "kentucky", "louisiana", "maine", "maryland", "massachusetts", "michigan", "minnesota", "mississippi", "missouri", "montana", "nebraska", "nevada", "new hampshire", "new jersey", "new mexico", "new york", "north carolina", "north dakota", "ohio", "oklahoma", "oregon", "pennsylvania", "rhode island", "south carolina", "south dakota", "tennessee", "texas", "utah", "vermont", "virginia", "washington", "west virginia", "wisconsin", "wyoming"];
const stateIn = (place: string) => US_STATES.filter((s) => new RegExp(`\\b${s}\\b`).test(place.toLowerCase())).sort((a, b) => b.length - a.length)[0] ?? null;
/** "Ohio" (or "Ohio, US") — a place that names only a state, no city. */
export function stateOnly(place: unknown): string | null {
  if (typeof place !== "string") return null;
  const first = place.split(",")[0].trim().toLowerCase();
  return US_STATES.includes(first) ? first : null;
}

/** A short stable hash (FNV-1a) of a URL: identity of an unresolved candidate. */
function urlHash(u: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < u.length; i++) { h ^= u.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(36);
}

const keyOf = (subject: WatchSubject, o: Observation, discovered: string) => {
  const signalType = SIGNAL_TYPE[o.category].type(o);
  // An unresolved name is not an identity: each such observation is its own candidate (keyed by its
  // source) until its page is read, so unrelated "Group …" / government headlines never merge.
  const subjectKey = o.identity?.status === "unresolved" ? `unresolved-${urlHash(normalizeUrl(o.source_url) ?? o.source_url)}` : subjectKeyFor(o);
  const instance = eventInstance(o, discovered);
  const subjectType = subject.kind === "competitor" ? "competitor" : "company";
  return { key: dedupeKeyFor(subjectType, subjectKey, signalType, instance), signalType, subjectKey, instance,
    legacy: legacyDedupeKey(o, subjectType, signalType, discovered) };
};

/** Group observations by event identity (one evidence row per normalised URL). PURE. */
export function groupObservations(subject: WatchSubject, observations: Observation[], discovered: string): ObsGroup[] {
  const groups = new Map<string, ObsGroup>();
  for (const o of observations) {
    const k = keyOf(subject, o, discovered);
    const g = groups.get(k.key) ?? { ...k, obs: [], facts: null, origin_keys: [k.key] };
    const norm = normalizeUrl(o.source_url) ?? o.source_url;
    if (!g.obs.some((x) => (normalizeUrl(x.source_url) ?? x.source_url) === norm)) g.obs.push({ ...o, source_url: norm, fetch_url: o.fetch_url ?? o.source_url });
    groups.set(k.key, g);
  }
  return [...groups.values()];
}

/** A fact-stated company name is usable only if it is not itself a government body, publisher or category word. */
function usableCompany(f: FactV1 | null): string | null {
  if (!f) return null;
  const name = String(f.value).trim();
  // The excerpt is the evidence; a name quoted from its own announcement counts as recurring.
  const a = assessCandidateName(name, { text: `${f.excerpt} ${name}`, sourceDomain: null });
  return a.status === "candidate" ? name : null;
}

const FACILITY_OF: Record<string, string> = {
  new_manufacturing_facility: "plant", manufacturing_capacity_expansion: "plant", distribution_or_warehouse: "distribution_center",
  office_or_headquarters: "office", research_and_development: "r-and-d-center", market_entry: "market",
};

/** The observation as the read source states it. Unstated fields keep the snippet's value. */
export function refineObservation(o: Observation, f: EventFactsV1): Observation {
  const out: Observation = { ...o, attributes: { ...o.attributes } };
  const company = usableCompany(firstFact(f, "company_name"));
  if (company) {
    out.company_name = company;
    out.identity = { status: "candidate", role_hint: "company", reason: "named in the original source" };
  }
  const domain = firstFact(f, "company_domain");
  if (domain) out.company_domain = String(domain.value).toLowerCase();
  const date = firstFact(f, "announcement_date") ?? firstFact(f, "publication_date");
  if (date) { out.event_date = String(date.value).slice(0, 10); out.date_precision = (date.precision ?? "day") as DatePrecision; }
  const city = firstFact(f, "facility_city"), region = firstFact(f, "facility_region"), country = firstFact(f, "facility_country");
  if (city || region) out.attributes.location = [city?.value, region?.value ?? (city ? country?.value : null)].filter(Boolean).join(", ");
  else if (country) out.attributes.location = String(country.value);
  const type = firstFact(f, "event_type");
  if (type && o.category === "expansion" && FACILITY_OF[String(type.value)]) out.attributes.facility = FACILITY_OF[String(type.value)];
  return out;
}

const investmentOf = (f: EventFactsV1 | null) => factsOf(f, "investment").map((x) => `${x.unit}:${x.value}`);
const cityOf = (f: EventFactsV1 | null) => firstFact(f, "facility_city") ? slug(String(firstFact(f, "facility_city")!.value)) : null;

/** Do two read sources describe different projects? (Unread sources never contradict.) */
export function sourcesConflict(a: EventFactsV1 | null, b: EventFactsV1 | null): string | null {
  if (!a || !b) return null;
  const ia = investmentOf(a), ib = investmentOf(b);
  if (ia.length && ib.length && !ia.some((x) => ib.includes(x))) {
    const na = Number(firstFact(a, "investment")!.value), nb = Number(firstFact(b, "investment")!.value);
    if (!(na > 0 && nb > 0 && Math.abs(na - nb) / Math.min(na, nb) <= 0.1)) return `different stated investments (${ia[0]} vs ${ib[0]})`;
  }
  const ca = cityOf(a), cb = cityOf(b);
  if (ca && cb && ca !== cb) return `different stated cities (${ca} vs ${cb})`;
  return null;
}

/**
 * Apply read facts (by group key) to every observation of their group, re-key, and merge groups that
 * now describe the same project — conservatively (see the header). Returns the refined groups and the
 * merges refused because the sources conflict (kept as separate events).
 */
export function refineGroups(
  subject: WatchSubject, groups: ObsGroup[], factsByKey: Map<string, EventFactsV1>, discovered: string,
): { groups: ObsGroup[]; refused_merges: string[] } {
  const refused: string[] = [];
  // 1. Refine and re-key each group as a unit (all its observations take the source's facts).
  const rekeyed: ObsGroup[] = groups.map((g) => {
    const f = factsByKey.get(g.key) ?? null;
    if (!f) return g;
    const obs = g.obs.map((o) => refineObservation(o, f));
    const k = keyOf(subject, obs[0], discovered);
    return { ...k, legacy: g.legacy ?? k.legacy, obs, facts: f, origin_keys: g.origin_keys ?? [g.key] };
  });
  // 2. Same event → merge unless the read sources conflict. "Same event" is the same key, or the same
  //    normalised company name + signal type + event instance when one side was keyed by the domain a read
  //    source stated and the other (unread) by the name. Two different stated domains never merge.
  const merged: ObsGroup[] = [];
  for (const g of rekeyed) {
    const same = merged.find((m) => m.key === g.key || sameCompanyEvent(m, g));
    if (!same) { merged.push(g); continue; }
    const conflict = sourcesConflict(same.facts, g.facts);
    if (conflict) { refused.push(`${g.key}: ${conflict}`); merged.push({ ...g, key: `${g.key}#${merged.filter((m) => m.key.startsWith(g.key)).length + 1}` }); continue; }
    absorb(same, g);
  }
  // 3. A state-only expansion folds into the ONE city-level event in that state (same subject, type, facility, year).
  const out: ObsGroup[] = [];
  for (const g of merged) {
    const o = g.obs[0];
    const st = o.category === "expansion" ? stateOnly(o.attributes.location) : null;
    if (!st) { out.push(g); continue; }
    const prefix = (x: ObsGroup) => `${companyKey(x)}|${x.signalType}|${String(x.obs[0].attributes.facility ?? "site")}|${x.instance.slice(-4)}`;
    // A group already absorbed by an earlier fold is empty: never a target (it crashed a run with two
    // state-only expansions when the first of them merged).
    const targets = merged.filter((m) => m !== g && m.obs.length > 0 && m.obs[0].category === "expansion" && prefix(m) === prefix(g)
      && !stateOnly(m.obs[0].attributes.location)
      // Any report of the city-level event may name the state ("New Albany" + "New Albany, Ohio").
      && m.obs.some((x) => typeof x.attributes.location === "string" && stateIn(String(x.attributes.location)) === st));
    if (targets.length !== 1) { out.push(g); continue; }
    const conflict = sourcesConflict(targets[0].facts, g.facts);
    if (conflict) { refused.push(`${g.key}: ${conflict}`); out.push(g); continue; }
    absorb(targets[0], g);
  }
  return { groups: out.filter((g) => g.obs.length), refused_merges: refused };
}

/** The company as the merge compares it: its normalised name (domains are compared separately). */
const companyKey = (g: ObsGroup) => normalizeCompany(g.obs[0]?.company_name ?? "") || g.subjectKey;
const domainOfGroup = (g: ObsGroup) => g.obs.find((o) => o.company_domain)?.company_domain?.toLowerCase().replace(/^www\./, "") ?? null;
function sameCompanyEvent(a: ObsGroup, b: ObsGroup): boolean {
  if (a.signalType !== b.signalType || a.instance !== b.instance) return false;
  if (!companyKey(a) || companyKey(a) !== companyKey(b) || companyKey(a).startsWith("unresolved-")) return false;
  const da = domainOfGroup(a), db = domainOfGroup(b);
  return !(da && db && da !== db);
}

/** Both read sources' facts, each keeping its own source and passage (exact repeats once), and every disagreement. */
function mergeFacts(into: EventFactsV1, from: EventFactsV1): EventFactsV1 {
  const same = (x: FactV1, y: FactV1) => x.field === y.field && String(x.value) === String(y.value) && (x.scope ?? null) === (y.scope ?? null) && x.qualifier === y.qualifier;
  const conflicts = [...(into.conflicts ?? []), ...(from.conflicts ?? []), ...factDisagreements(into, from)];
  return { ...into, facts: [...into.facts, ...from.facts.filter((y) => !into.facts.some((x) => same(x, y)))], ...(conflicts.length ? { conflicts } : {}) };
}

/** Merge `from` into `into`. The side established by a read source (facts, a stated domain) gives the key. */
function absorb(into: ObsGroup, from: ObsGroup) {
  if (into.facts && from.facts) into.facts = mergeFacts(into.facts, from.facts);
  if (!into.facts && from.facts) {
    into.key = from.key; into.subjectKey = from.subjectKey; into.instance = from.instance; into.signalType = from.signalType;
    into.obs = [...from.obs, ...into.obs.filter((o) => !from.obs.some((x) => x.source_url === o.source_url))];
    into.facts = from.facts;
  } else {
    for (const o of from.obs) {
      if (!into.obs.some((x) => x.source_url === o.source_url)) into.obs.push(o);
    }
  }
  // Every observation of one event names the event's company as its best source states it.
  const lead = into.obs[0];
  into.obs = into.obs.map((o) => ({ ...o, company_name: lead.company_name, company_domain: lead.company_domain ?? o.company_domain }));
  into.legacy ??= from.legacy;
  into.origin_keys = [...new Set([...(into.origin_keys ?? []), ...(from.origin_keys ?? [from.key])])];
  from.obs = [];
}

/** Is this group's identity established (a candidate name, from the headline or the source)? */
export function identityResolved(g: ObsGroup): boolean {
  return g.obs.some((o) => !o.identity || o.identity.status === "candidate") && !!g.obs[0].company_name;
}

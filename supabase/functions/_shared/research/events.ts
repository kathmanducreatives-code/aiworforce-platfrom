// ONE REAL EVENT, ONCE. The same event told by two providers, on two days or with two addresses for the company is one
// event with two sources. Built on LISA's own rules (lisa/verify.ts, sourceQuality.ts, samePosting.ts). PURE.

import { foldRepeatedPostings } from "../lisa/samePosting.ts";
import { markSyndication, normalizeUrl } from "../lisa/sourceQuality.ts";
import type { LisaCategory, Observation, Verification } from "../lisa/types.ts";
import { dedupeKeyFor, eventInstance, isStale, SIGNAL_TYPE, verify } from "../lisa/verify.ts";

/**
 *   current     it happened (or is announced), and is recent enough to act on
 *   planned     the source says it has not happened yet
 *   outdated    too old for its kind
 *   cancelled   a source says it will not happen or did not happen
 *   disputed    the sources contradict each other
 *   undated     no source gives a day, or only a rough one that may be too old. It is never shown as recent
 */
export type EventState = "current" | "planned" | "outdated" | "cancelled" | "disputed" | "undated";
export interface EventView {
  id: string; category: LisaCategory; title: string; date: string | null; state: EventState;
  /** "approximate": the search said something like "3 months ago". */ date_precision: Observation["date_precision"];
  /** How well the EVENT is supported. Says nothing about whether the company is a good customer. */ support: Verification["level"]; independent_sources: number;
  sources: { url: string; domain: string; quote: string; published_on: string | null; kind: Observation["source_type"] }[]; conflicts: string[];
  attributes: Observation["attributes"];
}

/** The same kind of event, told up to this many days apart, across a month, quarter or year boundary. */
const SAME_EVENT_DAYS = 45, DAY = 86_400_000;
const day = (o: Observation) => { const t = Date.parse(o.event_date ?? ""); return Number.isFinite(t) ? t : null; };
const exact = (o: Observation) => !o.event_date ? 0 : o.date_precision === "approximate" ? 1 : 2;
/** "site-new-albany-2026" → "site-new-albany". The period at the end is where one event falls apart into two. */
const withoutPeriod = (instance: string) => instance.replace(/-(?:\d{4}-(?:\d{2}|q[1-4])|\d{4})$/i, "");

/** `judged`: sources LISA judged already, from their whole text. Here only an excerpt is left, so her verdict on them stands. */
/** `subject`: the company as identified by research/identity.ts, so a source that gives no address still lands on it. */
export function events(observations: readonly Observation[], subject: string, now: Date, judged: ReadonlySet<string> = new Set()): { events: EventView[]; left_out: Record<string, number> } {
  const left_out: Record<string, number> = {}, drop = (why: string) => { left_out[why] = (left_out[why] ?? 0) + 1; }, at = now.toISOString(), groups: { stem: string; category: LisaCategory; rows: Observation[] }[] = [];
  const jobs = observations.filter((o) => o.source_type === "job_board" || o.source_type === "provider_structured"), rest = observations.filter((o) => !jobs.includes(o)), folded = foldRepeatedPostings([jobs]);
  if (folded.repeated[0]) left_out.same_posting_again = folded.repeated[0];
  for (const o of [...rest, ...folded.groups[0]]) {
    const t = day(o);
    // A report dated after today is a wrong date, not news. A planned opening keeps its plan in `planned`, not in the date.
    if (t !== null && t > now.getTime() + DAY) { drop("date_in_the_future"); continue; }
    const posting = o.source_type === "job_board" || o.source_type === "provider_structured", stem = posting ? `posting-${normalizeUrl(o.source_url) ?? o.source_url}` : withoutPeriod(eventInstance(o, at));
    const near = (r: Observation) => { const u = day(r); return t === null || u === null || Math.abs(t - u) <= SAME_EVENT_DAYS * DAY || !!o.negation || !!r.negation; };
    const g = groups.find((x) => x.category === o.category && x.stem === stem && x.rows.some(near));
    if (!g) groups.push({ stem, category: o.category, rows: [o] });
    else {
      const again = g.rows.findIndex((r) => normalizeUrl(r.source_url) === normalizeUrl(o.source_url));
      if (again < 0) g.rows.push(o);
      // The search result gave no day and the article itself does: the same article, told better.
      else { drop("same_article_again"); if (exact(o) > exact(g.rows[again]) && o.negation === g.rows[again].negation) g.rows[again] = o; }
    }
  }
  // One source names no place, and exactly one other event of that kind and time does: the same event, told with less detail.
  for (const g of groups.filter((x) => x.category === "expansion" && x.stem.endsWith("-unspecified"))) {
    const kind = g.stem.slice(0, -"unspecified".length), same = groups.filter((x) => x !== g && x.category === g.category && x.stem.startsWith(kind) && x.rows.some((a) => g.rows.some((b) => day(a) !== null && day(b) !== null && Math.abs(day(a)! - day(b)!) <= SAME_EVENT_DAYS * DAY)));
    if (same.length === 1) { same[0].rows.push(...g.rows); groups.splice(groups.indexOf(g), 1); }
  }
  const views = groups.map((g): EventView => {
    const rows = markSyndication(g.rows).map((r) => judged.has(r.source_url) ? { ...r, source_type: g.rows.find((x) => x.source_url === r.source_url)!.source_type } : r), v = verify(rows), told = rows.filter((r) => !r.negation), dates = (told.length ? told : rows).map((r) => r.event_date).filter((d): d is string => !!d).sort(), date = dates[0]?.slice(0, 10) ?? null, date_precision = date ? (told.length ? told : rows).find((r) => r.event_date === dates[0])?.date_precision ?? "day" : null;
    const first = told[0] ?? rows[0], planned = told.length > 0 && told.every((r) => String(r.attributes.planned ?? "") === "true");
    const state: EventState = v.retracted ? "cancelled" : v.level === "contradicted" ? "disputed" : !date ? "undated" : isStale(g.category, date, now) ? date_precision === "approximate" ? "undated" : "outdated" : planned ? "planned" : "current";
    return { id: dedupeKeyFor("company", subject, SIGNAL_TYPE[g.category].type(first), `${g.stem}${date ? `-${date.slice(0, 7)}` : ""}`), category: g.category, title: first.title, date, date_precision, state, support: v.level, independent_sources: v.independent_sources,
      sources: rows.map((r) => ({ url: r.source_url, domain: r.source_domain, quote: r.excerpt.slice(0, 300), published_on: r.event_date, kind: r.source_type })), conflicts: v.contradictions, attributes: first.attributes };
  });
  return { events: views.sort((a, b) => (b.date ?? "").localeCompare(a.date ?? "") || a.id.localeCompare(b.id)), left_out };
}

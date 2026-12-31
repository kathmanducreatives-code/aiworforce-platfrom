// WHAT WEB SEARCH INTEREST CAN AND CANNOT TELL US. Reads the two Firecrawl Trends answers into plain facts. PURE.
//
//   * The numbers compare a word with its own busiest week. They are not searches, visitors or buyers.
//   * They describe web searches in one place. They say nothing about LinkedIn.
//   * "Too few searches to measure" is not "nobody is interested".
//   * The newest week is usually unfinished and always looks low. It is never used for a direction.
//   * Related searches come from the same searchers, on any subject. Being listed does not make one relevant.
//
// Field names: Firecrawl's published examples (interest_over_time, related_queries), read on 2026-12-30; one real
// answer of each on 2026-12-31 had 53 points, and 3 rising and 12 top queries.
// NOT CONNECTED: service.ts, its only caller, is off, and Trends has no confirmed licence for customer use.

import { cleanText } from "./inputs.ts";

type Row = Record<string, unknown>;
const obj = (v: unknown): Row => (v && typeof v === "object" && !Array.isArray(v) ? v as Row : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const DAY = 864e5, WEEK = 7 * DAY;
const date = (ms: number) => new Date(ms).toISOString().slice(0, 10);
/** Milliseconds, from the ISO time or from the unix SECONDS beside it. They must agree when both are there. */
function moment(p: Row): number | null {
  const s = typeof p.time === "string" && /^\d{4}-\d{2}-\d{2}T[\d:.]+(Z|[+-]\d{2}:\d{2})$/.test(p.time) ? Date.parse(p.time) : NaN, u = num(p.timestamp);
  if (Number.isFinite(s)) return u !== null && Math.abs(u * 1000 - s) >= DAY ? null : s;
  return u !== null && u > 1e9 && u < 1e11 ? u * 1000 : null;
}
const checked = (d: Row): number | null => { const n = num(d.observed_at_ms); return n !== null && n > 1e12 ? n : null; };

/** "US" → "United States", "US-CA" → "US-CA (part of United States)", "" → everywhere. Null: not a place code. */
export function placeName(geo: string): string | null {
  if (!geo) return "all countries";
  if (!/^[A-Z]{2}(-[A-Z0-9]{1,3})?$/.test(geo)) return null;
  let country: string | undefined;
  try { country = new Intl.DisplayNames(["en"], { type: "region", fallback: "none" }).of(geo.slice(0, 2)); } catch { /* unknown code */ }
  return !country ? null : geo.length === 2 ? country : `${geo} (part of ${country})`;
}

export type Direction = "rising" | "falling" | "steady" | "one_week_spike";
export type NoDirection = "too_few_searches" | "too_many_gaps" | "too_short" | "too_close_to_zero" | "period_not_supported";
export interface SearchInterest {
  term: string; geo: string; place: string;
  /** Full weeks only. `to` is the last day of the last one. */
  from: string | null; to: string | null;
  checked_on: string;
  direction: Direction | null;
  /** Set when there is no direction: the reason, which is never "no interest". */
  no_direction: NoDirection | null;
  weeks: { used: number; unfinished: number; without_data: number; outside_period: number; unreadable: number };
  /** Firecrawl's page showing the same chart. */
  source_url: string | null;
}
export type Unread = "not_an_answer" | "another_place" | "another_term" | "undated_answer" | "not_web_search";

/** Four recent full weeks against the twelve before them. Twelve months cannot show whether a rise comes back every year. */
export const RECENT = 4, BEFORE = 12;
/** The scale is whole numbers up to 100, so a small number can double by rounding alone. */
const FLOOR = 5, RISE = 1.25, FALL = 0.8, STEP = 5;
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

function directionOf(v: number[]): Direction | NoDirection {
  const now = v.slice(-RECENT), then = v.slice(-RECENT - BEFORE, -RECENT), a = median(then), b = median(now);
  if (Math.max(a, b) < FLOOR) return "too_close_to_zero";
  if (b >= a * RISE && b - a >= STEP && now.filter((x) => x > a).length >= RECENT - 1) return "rising";
  if (b <= a * FALL && a - b >= STEP && now.filter((x) => x < a).length >= RECENT - 1) return "falling";
  return Math.max(...now) >= Math.max(a, FLOOR) * 2 ? "one_week_spike" : "steady";
}

/** `asked` is what we sent. An answer about another place or term is not used, however good it looks. */
export function mapSearchInterest(data: unknown, asked: { terms: readonly string[]; geo?: string }): { terms: SearchInterest[]; left_out: Partial<Record<Unread, number>> } {
  const d = obj(data), geo = typeof d.geo === "string" ? d.geo.trim() : "", place = placeName(geo), at = checked(d);
  const none = (why: Unread, n = asked.terms.length) => ({ terms: [], left_out: { [why]: n } });
  if (!Array.isArray(d.points) || !Array.isArray(d.keywords)) return none("not_an_answer");
  if (geo !== (asked.geo ?? "") || !place) return none("another_place");
  if (at === null) return none("undated_answer");
  if (d.property !== undefined && d.property !== "web") return none("not_web_search");
  const keywords = d.keywords.map(String), terms: SearchInterest[] = [], left_out: Partial<Record<Unread, number>> = {};
  const warned = (term: string) => list(d.warnings).map(obj).some((w) => /insufficient_search_volume/.test(String(w.code ?? w.type ?? w.warning ?? "")) && JSON.stringify(w).toLowerCase().includes(term.toLowerCase())) || list(d.warnings).some((w) => typeof w === "string" && /insufficient_search_volume/.test(w) && w.toLowerCase().includes(term.toLowerCase()));
  for (const term of asked.terms) {
    const k = keywords.findIndex((x) => same(x, term));
    if (k < 0) { left_out.another_term = (left_out.another_term ?? 0) + 1; continue; }
    const weeks = { used: 0, unfinished: 0, without_data: 0, outside_period: 0, unreadable: 0 }, seen = new Map<number, number | null>();
    for (const p of list(d.points).map(obj)) {
      const t = moment(p), v = num(list(p.values)[k]), flag = list(p.has_data)[k];
      if (t === null || seen.has(t)) { weeks.unreadable++; continue; }
      if (p.extends_beyond_range === true) { weeks.outside_period++; continue; }
      if (p.partial === true || t + WEEK > at) { weeks.unfinished++; continue; }
      // A zero without data means "too little to show". Only a zero that is marked as measured is a zero.
      const ok = v !== null && v >= 0 && v <= 100 && (flag === true || (flag === undefined && v > 0));
      if (!ok) weeks.without_data++; else weeks.used++;
      seen.set(t, ok ? v : null);
    }
    const all = [...seen].sort(([a], [b]) => a - b), last = all.slice(-RECENT - BEFORE), good = last.filter(([, v]) => v !== null);
    const got = d.data_status === "insufficient_volume" || !weeks.used || warned(term) ? "too_few_searches"
      : d.resolution !== "WEEK" ? "period_not_supported"
      : last.length < RECENT + BEFORE ? "too_short"
      // Every recent week must be measured, and three quarters of the earlier ones. A gap in the calendar is a gap too.
      : last.slice(-RECENT).some(([, v]) => v === null) || good.length < RECENT + BEFORE * 0.75 || last.at(-1)![0] - last[0][0] > (RECENT + BEFORE) * WEEK || at - last.at(-1)![0] > 4 * WEEK ? "too_many_gaps"
      : directionOf(good.map(([, v]) => v!));
    const dir = (["rising", "falling", "steady", "one_week_spike"] as const).find((x) => x === got) ?? null, measured = all.filter(([, v]) => v !== null);
    terms.push({ term, geo, place, from: measured.length ? date(measured[0][0]) : null, to: measured.length ? date(measured.at(-1)![0] + WEEK - DAY) : null, checked_on: date(at),
      direction: dir, no_direction: dir ? null : got as NoDirection, weeks, source_url: link(d.source_url) });
  }
  return { terms, left_out };
}

const link = (v: unknown): string | null => (typeof v === "string" && /^https:\/\/[a-z0-9.-]+\//i.test(v) ? v : null);

export interface RelatedQuery {
  query: string;
  /** Growth against the period before. A breakout has no percentage: it grew more than fiftyfold, usually from almost nothing. */
  rising: { breakout: boolean; growth_percent: number | null } | null;
  /** 1 to 100 against the most common related search. Null: not in that list. */
  top: number | null;
}
export interface RelatedSearches {
  term: string; geo: string; place: string; checked_on: string; queries: RelatedQuery[];
  /** Which lists were too small to show. Not the same as no interest. */
  not_enough: ("rising" | "top")[]; unreadable: number; source_url: string | null;
}
/** Above this Trends itself stops giving a number. */
const BREAKOUT_PERCENT = 5000;
/** What strangers typed. It is shown to a person, never followed, and contact details in it are dropped. */
const typed = (v: unknown): string | null => {
  const s = typeof v === "string" ? cleanText(v.normalize("NFKC").replace(/[\p{Cc}\p{Cf}]/gu, " ")).replace(/\s+/g, " ").trim() : "";
  return s.length >= 2 && s.length <= 100 && !/https?:|[<>{}]/i.test(s) ? s : null;
};

export function mapRelatedSearches(data: unknown, asked: { term: string; geo?: string }): { related: RelatedSearches | null; left_out: Partial<Record<Unread, number>> } {
  const d = obj(data), geo = typeof d.geo === "string" ? d.geo.trim() : "", place = placeName(geo), at = checked(d);
  const none = (why: Unread) => ({ related: null, left_out: { [why]: 1 } });
  if (!Array.isArray(d.rising) && !Array.isArray(d.top)) return none("not_an_answer");
  if (geo !== (asked.geo ?? "") || !place) return none("another_place");
  if (typeof d.keyword !== "string" || !same(d.keyword, asked.term)) return none("another_term");
  if (at === null) return none("undated_answer");
  if (d.property !== undefined && d.property !== "web") return none("not_web_search");
  const by = new Map<string, RelatedQuery>();
  let unreadable = 0;
  const entry = (r: Row): RelatedQuery | null => { const q = typed(r.query); if (!q || same(q, asked.term)) { unreadable++; return null; } const k = q.toLowerCase(), e = by.get(k) ?? { query: q, rising: null, top: null }; by.set(k, e); return e; };
  for (const r of list(d.rising).map(obj)) {
    const e = entry(r); if (!e) continue;
    const said = String(r.formatted_value ?? "").replace(/,/g, "").match(/^\+?(\d+(?:\.\d+)?)%$/)?.[1], n = num(r.value) ?? (said ? Number(said) : null);
    const breakout = r.breakout === true || /^breakout$/i.test(String(r.formatted_value ?? "").trim()) || (n !== null && n > BREAKOUT_PERCENT);
    e.rising ??= { breakout, growth_percent: breakout ? null : n };
  }
  for (const r of list(d.top).map(obj)) { const n = num(r.value); const e = entry(r); if (e && n !== null && n >= 0 && n <= 100) e.top ??= n; }
  return { left_out: {}, related: { term: asked.term, geo, place, checked_on: date(at), queries: [...by.values()].filter((q) => q.rising || q.top !== null), not_enough: (["rising", "top"] as const).filter((l) => !list(d[l]).length), unreadable, source_url: link(d.source_url) } };
}

const LONG: Record<Direction, string> = {
  rising: "were clearly higher in the last four full weeks than in the twelve before", falling: "were clearly lower in the last four full weeks than in the twelve before",
  steady: "were about the same in the last four full weeks as in the twelve before", one_week_spike: "jumped for a week or two and have not stayed up",
};
/** The one sentence anyone may show about a direction. It names the place, the dates and the kind of search. */
export const says = (s: SearchInterest): string => s.direction
  ? `Web searches for “${s.term}” in ${s.place} ${LONG[s.direction]} (to ${s.to}).${s.direction === "rising" ? " One year of data cannot show whether this happens every year." : ""}`
  : `There is not enough web search data for “${s.term}” in ${s.place} to say whether interest is changing. That does not mean there is none.`;

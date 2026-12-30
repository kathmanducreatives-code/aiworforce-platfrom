// FROM ITEMS TO TOPICS. One story counts once, however many sites reprinted it, and "growing" is only said
// when there is something to compare with.
//
// Grouping is by shared uncommon words, so every group can be explained by showing the words. It is deliberately
// cautious: two groups about one subject is a small nuisance, one group about two subjects is a wrong claim.
// PURE.

import { phraseMatches, phraseTokens } from "../exclusionPhrase.ts";
import { SYNDICATION_THRESHOLD, textSimilarity } from "../lisa/sourceQuality.ts";
import type { Item } from "./inputs.ts";

const COMMON = new Set(("a about after again all also an and any are as at be because been before being but by can could did do does doing down each even every few first for from get give go going had has have he her here his how i if in into is it its itself just last least less let like made make many may me might month more most much must my need never new next no not now of off on once one only or other our out over own per put quite said same say see she should since so some still such take than that the their them then there these they thing this those three through time to today too two under until up upon us use used very want was way we week well were what when where which while who why will with without work would year yet you your " +
  "win sign land close mid size small large help independent unclear slow hard bad poor high low " +
  "company business firm team people customer client report announce announced launch plan post says said according million percent day linkedin").split(" ").map((w) => phraseTokens(w)[0]).filter(Boolean));
const wordsOf = (t: string): string[] => phraseTokens(t.replace(/['’]s\b/g, "")).filter((w) => w.length >= 3 && !/^\d+$/.test(w) && !COMMON.has(w));
/** "picking", "picked", "picks" and "pick" are one word here. Used to compare, never to show. */
const root = (w: string) => { const r = w.length >= 6 ? w.replace(/(ing|ed)$/, "") : w; return (r.length >= 3 ? r : w).replace(/(.{3,})e$/, "$1"); };
export const termsOf = (t: string): string[] => [...new Set(wordsOf(t).map(root))];

/** One story: the item we show, and the copies of it. */
export interface Story extends Item { copies: Item[] }
const rank = (i: Item) => ({ corroborated: 0, self_reported: 1, single_source: 2, supplied: 3 })[i.support];

export function dedupe(items: readonly Item[]): Story[] {
  const out: Story[] = [];
  for (const i of [...items].sort((a, b) => rank(a) - rank(b) || (a.date ?? "9").localeCompare(b.date ?? "9") || a.id.localeCompare(b.id))) {
    const same = out.find((o) => (o.url && o.url === i.url) || textSimilarity(o.text, i.text) >= SYNDICATION_THRESHOLD);
    if (same) same.copies.push(i); else out.push({ ...i, copies: [] });
  }
  return out;
}

/** `words` are the shared words as somebody wrote them; `terms` the same words as they are compared. */
export interface Topic { stories: Story[]; words: string[]; terms: string[] }
/** Two stories belong together when their uncommon shared words weigh enough, and there are at least two of them. */
export const SAME_TOPIC = 0.08;

export function cluster(stories: readonly Story[]): Topic[] {
  const terms = stories.map((s) => termsOf(s.text)), df = new Map<string, number>();
  for (const t of terms) for (const w of t) df.set(w, (df.get(w) ?? 0) + 1);
  const n = stories.length, weight = (w: string) => Math.log(1 + n / df.get(w)!);
  const size = terms.map((t) => Math.sqrt(t.reduce((a, w) => a + weight(w) ** 2, 0)));
  // A competitor's announcement is its own story. Only a text that names that competitor joins it, or their
  // launch and somebody's general remark would be offered as one thing.
  const theirs = (a: Story, b: Story) => a.who.role === "competitor" && !!a.who.name && a.who.name !== b.who.name && !phraseMatches(b.text, a.who.name);
  const near = (a: number, b: number) => {
    if (theirs(stories[a], stories[b]) || theirs(stories[b], stories[a])) return 0;
    const shared = terms[a].filter((w) => terms[b].includes(w));
    return shared.length < 2 || !size[a] || !size[b] ? 0 : shared.reduce((x, w) => x + weight(w) ** 2, 0) / (size[a] * size[b]);
  };
  let groups = stories.map((_, i) => [i]);
  for (;;) {
    let best = 0, at: [number, number] | null = null;
    for (let a = 0; a < groups.length; a++) for (let b = a + 1; b < groups.length; b++) {
      const s = groups[a].reduce((x, i) => x + groups[b].reduce((y, j) => y + near(i, j), 0), 0) / (groups[a].length * groups[b].length);
      if (s > best) { best = s; at = [a, b]; }
    }
    if (!at || best < SAME_TOPIC) break;
    groups = [...groups.filter((_, i) => i !== at![0] && i !== at![1]), [...groups[at[0]], ...groups[at[1]]]];
  }
  return groups.map((g) => {
    const count = new Map<string, number>();
    for (const i of g) for (const w of terms[i]) count.set(w, (count.get(w) ?? 0) + 1);
    const words = [...count].filter(([, c]) => g.length === 1 || c > 1).sort((a, b) => b[1] - a[1] || weight(b[0]) - weight(a[0]) || a[0].localeCompare(b[0])).slice(0, 5).map(([w]) => w);
    const written = g.flatMap((i) => wordsOf(stories[i].text));
    return { stories: g.map((i) => stories[i]), terms: words, words: words.map((w) => written.find((x) => root(x) === w) ?? w) };
  });
}

export const WEEK_DAYS = 7, HISTORY_DAYS = 28, SEVERAL = 3;
const DAY = 864e5;
export const ageInDays = (date: string | null, now: Date) => (date ? Math.floor((now.getTime() - Date.parse(date)) / DAY) : null);
export const thisWeek = (i: Item, now: Date) => { const a = ageInDays(i.date, now); return a !== null && a >= -1 && a < WEEK_DAYS; };
/** Who said it. Ten posts by one author are one voice, and so are ten copies of one release. */
const voice = (s: Story) => (s.who.name ?? s.host ?? s.id).toLowerCase();
const voices = (xs: Story[]) => new Set(xs.map(voice)).size;

export type Movement = "new" | "growing" | "steady" | "several" | "few" | "one";
export interface Trend { movement: Movement; voices_this_week: number; voices_before: number; says: string }

export function trendOf(t: Topic, now: Date, collectingSince: string | null): Trend {
  const week = t.stories.filter((s) => thisWeek(s, now)), before = t.stories.filter((s) => { const a = ageInDays(s.date, now); return a !== null && a >= WEEK_DAYS && a < WEEK_DAYS + HISTORY_DAYS; });
  const v = voices(week), b = voices(before), since = ageInDays(collectingSince, now), known = since !== null && since >= WEEK_DAYS + HISTORY_DAYS;
  const base = { voices_this_week: v, voices_before: b };
  if (v < 2) return { ...base, movement: "one", says: v ? "One source this week. That is a story, not a trend." : "Nothing dated this week." };
  if (v < SEVERAL) return { ...base, movement: "few", says: "Two separate sources this week. Too few to call it a trend." };
  if (!known) return { ...base, movement: "several", says: `${v} separate sources this week. There are not yet four earlier weeks to compare with.` };
  if (!b) return { ...base, movement: "new", says: `${v} separate sources this week, none in the four weeks before, among the sources we read.` };
  const usual = b / (HISTORY_DAYS / WEEK_DAYS);
  return v >= SEVERAL && v >= 2 * usual
    ? { ...base, movement: "growing", says: `${v} separate sources this week, against ${b} in the four weeks before, among the sources we read.` }
    : { ...base, movement: "steady", says: `${v} separate sources this week, much as before, among the sources we read.` };
}

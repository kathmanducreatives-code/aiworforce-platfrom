// COMPANY BRAIN · W5 — place concept keys → search phrases. PURE.
//
// Goal places are concept keys ("ohio", "midwest", "united states"). A search needs words. A US
// region is searched one state at a time, rotated by day, so a "Midwest" goal reaches Ohio today and
// Indiana another day without ever adding a query. Anything else is its own phrase, title-cased.

import { regionStates } from "./concepts.ts";

const SMALL = new Set(["and", "of", "the"]);
const UPPER = new Set(["uk", "eu", "uae", "dach", "apac", "latam"]);
/** "north dakota" → "North Dakota"; "uk" → "UK". */
export function placePhrase(key: string): string {
  return key.trim().split(/\s+/).map((w, i) => UPPER.has(w.toLowerCase()) ? w.toUpperCase()
    : i > 0 && SMALL.has(w.toLowerCase()) ? w.toLowerCase() : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(" ");
}

/** The day number used for rotation (UTC days since 1970). */
export const rotationOf = (now: Date) => Math.floor(now.getTime() / 86_400_000);

/** The phrase one run searches for a place key: a region's state for this rotation, else the place itself. */
export function searchPlace(key: string, rotation: number): { phrase: string; of_region: string | null } {
  const states = regionStates(key);
  if (!states.length) return { phrase: placePhrase(key), of_region: null };
  const i = ((Math.trunc(rotation) % states.length) + states.length) % states.length;
  return { phrase: placePhrase(states[i]), of_region: placePhrase(key) };
}

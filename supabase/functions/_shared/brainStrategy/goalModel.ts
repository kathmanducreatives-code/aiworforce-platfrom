// COMPANY BRAIN · STRATEGIC INTELLIGENCE — semantic goals (proposal; NOT wired).
//
// The Brain stores goals as free text (`profile.goals.{gtm,content,…}`, `founder.first_help_goal`,
// memory items in `goals` / `sales_priority`) and the loader hands agents `{ text, source }`. Every
// consumer then matches WORDS. This module reads each goal ONCE into a structure the workforce can
// reason with:
//
//   objective   what it asks for (acquire customers, enter a market, monitor competitors …)
//   targets     industries (with their taxonomy families), places, company size, named companies
//   triggers    the event types that make an account relevant to it ("expanding", "hiring")
//   metric      "10 new customers" → { count: 10, unit: "customers" }
//   horizon     "by Q2 2027", "in 90 days", "this quarter" → an ISO deadline (when stated)
//
// Nothing is invented: a dimension the text does not state is ABSENT (not "any"), and a goal with no
// recognisable structure keeps `objective: "unknown"` and `confidence: "low"` so callers fall back to
// showing the text. A goal can only rank and explain; it never filters, rejects or broadens (the
// precedence model in missionContract/brain.ts is unchanged). PURE, deterministic, no model.

import { industryFamilies, objectiveOf, placesIn, triggerTypesIn, type Objective, type TriggerType } from "./concepts.ts";

export interface StrategicGoal {
  id: string;
  text: string;
  source: string;
  objective: Objective;
  targets: {
    industries: Array<{ label: string; families: string[] }>;
    places: string[];
    company_size: { min: number | null; max: number | null } | null;
    named_companies: string[];
  };
  triggers: TriggerType[];
  metric: { count: number; unit: string } | null;
  /**
   * `anchor` says what a year-less or relative phrase ("by March", "in 90 days", "this quarter") was
   * resolved against: `written` = when the goal was written (stable), `load_time` = when it was read
   * (the writing time was unknown, so the deadline is approximate and moves with each load).
   */
  horizon: { deadline: string; basis: "explicit_date" | "quarter" | "relative"; anchor: "written" | "load_time" } | null;
  /** high: objective + ≥1 target; medium: objective or a target; low: neither (show the text only). */
  confidence: "high" | "medium" | "low";
}

const fnv = (s: string) => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(16).padStart(8, "0"); };
const lc = (s: string) => s.toLowerCase();

// Industry phrases: noun phrases that the existing taxonomy recognises. We split on connectors and
// keep the fragments that evidence a family, with their original wording for display.
function industryTargets(text: string): StrategicGoal["targets"]["industries"] {
  const frags = text.split(/,|;|\band\b|\bor\b|\bin\b|\bacross\b|\bfor\b|\bwith\b|\bfrom\b|\bat\b/i).map((s) => s.trim()).filter(Boolean);
  const out: StrategicGoal["targets"]["industries"] = [];
  for (const f of frags) {
    const families = industryFamilies(f);
    if (!families.length) continue;
    const label = f.replace(/^(win|land|close|sign|find|get|acquire|book|target|reach|grow|build|enter)\s+/i, "")
      .replace(/^(the\s+)?\d+\s+/i, "").replace(/^(new|more|qualified|additional)\s+/i, "")
      .replace(/\s+(customers?|clients?|accounts?|companies|logos?|deals?|businesses|firms)$/i, "").trim();
    if (label && !out.some((o) => lc(o.label) === lc(label))) out.push({ label, families });
  }
  return out;
}

function sizeTarget(text: string): StrategicGoal["targets"]["company_size"] {
  const t = text.replace(/,/g, "");
  const range = t.match(/(\d{1,6})\s*(?:-|–|to)\s*(\d{1,6})\s*(?:employees|staff|people|fte)/i);
  if (range) return { min: Number(range[1]), max: Number(range[2]) };
  const under = t.match(/(?:under|fewer than|less than|below|up to|<)\s*(\d{1,6})\s*(?:employees|staff|people|fte)/i);
  if (under) return { min: null, max: Number(under[1]) };
  const over = t.match(/(?:over|more than|above|at least|>)\s*(\d{1,6})\s*(?:employees|staff|people|fte)/i) ?? t.match(/(\d{1,6})\+\s*(?:employees|staff|people|fte)/i);
  if (over) return { min: Number(over[1]), max: null };
  if (/\b(smb|small (and|&) mid-?sized|small businesses)\b/i.test(t)) return { min: null, max: 500 };
  if (/\b(mid-?market)\b/i.test(t)) return { min: 100, max: 1000 };
  if (/\b(enterprise|large companies)\b/i.test(t)) return { min: 1000, max: null };
  return null;
}

const UNITS = "customers?|clients?|accounts?|logos?|deals?|meetings?|demos?|leads?|opportunities|partners?|hires?|posts?|followers|subscribers";
function metricOf(text: string): StrategicGoal["metric"] {
  const m = text.replace(/,/g, "").match(new RegExp(`\\b(\\d{1,6})\\s+(?:[a-z&-]+\\s+){0,3}?(${UNITS})\\b`, "i"));
  if (!m) return null;
  const unit = lc(m[2]).replace(/ies$/, "y").replace(/s$/, "");
  return { count: Number(m[1]), unit };
}

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const iso = (d: Date) => d.toISOString().slice(0, 10);
type Horizon = { deadline: string; basis: "explicit_date" | "quarter" | "relative" } | null;
function horizonOf(text: string, now: Date): Horizon {
  const t = lc(text);
  const q = t.match(/\b(?:by|in|before|end of)?\s*q([1-4])\s*(?:of\s*)?(\d{4})?\b/);
  if (q) {
    const year = q[2] ? Number(q[2]) : now.getUTCFullYear() + (Number(q[1]) * 3 < now.getUTCMonth() + 1 ? 1 : 0);
    return { deadline: iso(new Date(Date.UTC(year, Number(q[1]) * 3, 0))), basis: "quarter" };
  }
  const md = t.match(new RegExp(`\\b(?:by|before|until|end of)\\s+(${MONTHS.join("|")})\\s*(\\d{4})?\\b`));
  if (md) {
    const mi = MONTHS.indexOf(md[1]);
    const year = md[2] ? Number(md[2]) : now.getUTCFullYear() + (mi < now.getUTCMonth() ? 1 : 0);
    return { deadline: iso(new Date(Date.UTC(year, mi + 1, 0))), basis: "explicit_date" };
  }
  const ymd = t.match(/\b(?:by|before)\s+(\d{4}-\d{2}-\d{2})\b/);
  if (ymd) return { deadline: ymd[1], basis: "explicit_date" };
  const rel = t.match(/\b(?:in|within|next)\s+(\d{1,3})\s+(days?|weeks?|months?)\b/);
  if (rel) {
    const n = Number(rel[1]), d = new Date(now);
    if (rel[2].startsWith("day")) d.setUTCDate(d.getUTCDate() + n);
    else if (rel[2].startsWith("week")) d.setUTCDate(d.getUTCDate() + 7 * n);
    else d.setUTCMonth(d.getUTCMonth() + n);
    return { deadline: iso(d), basis: "relative" };
  }
  if (/\bthis quarter\b/.test(t)) { const qe = Math.floor(now.getUTCMonth() / 3) * 3 + 3; return { deadline: iso(new Date(Date.UTC(now.getUTCFullYear(), qe, 0))), basis: "quarter" }; }
  if (/\bthis year\b|\bby (the )?end of (the )?year\b/.test(t)) return { deadline: `${now.getUTCFullYear()}-12-31`, basis: "explicit_date" };
  if (/\b(30|thirty)[- ]day\b/.test(t)) { const d = new Date(now); d.setUTCDate(d.getUTCDate() + 30); return { deadline: iso(d), basis: "relative" }; }
  return null;
}

/** Named companies: "like Acme Corp and Globex" / quoted names. Only explicit patterns; never guessed. */
function namedOf(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/"([^"]{2,60})"|“([^”]{2,60})”/g)) out.push((m[1] ?? m[2]).trim());
  const like = text.match(/\b(?:such as|like|including)\s+([A-Z][\w&.-]*(?:\s+[A-Z][\w&.-]*)*(?:\s*(?:,|and)\s*[A-Z][\w&.-]*(?:\s+[A-Z][\w&.-]*)*)*)/);
  if (like) out.push(...like[1].split(/\s*(?:,|\band\b)\s*/).map((s) => s.trim()).filter((s) => s.length > 1));
  return [...new Set(out)];
}

/**
 * The goal without its own verb: "Acquire 20 customers" and "Expand into Texas" say what WE will do,
 * not that prospects were acquired or are expanding.
 */
const eventText = (text: string) => text.replace(/^\s*(?:(?:we|our (?:goal|aim|priority) is) (?:want |need |plan )?(?:to )?|to )?(?:acquire|open|expand|hire|launch|raise|recruit|release|adopt|implement|partner with|merge)\b/i, " ");

/** A goal as the loader holds it. `written_at`: when a person wrote it (ISO), when known. */
export interface GoalInput { text: string; source: string; written_at?: string | null }

export function parseGoal(g: GoalInput, now: Date = new Date()): StrategicGoal {
  const text = g.text.trim();
  const objective = objectiveOf(text);
  const industries = industryTargets(text);
  const places = placesIn(text);
  const company_size = sizeTarget(text);
  const named_companies = namedOf(text);
  const targeted = industries.length + places.length + (company_size ? 1 : 0) + named_companies.length;
  const confidence = objective !== "unknown" && targeted > 0 ? "high" : objective !== "unknown" || targeted > 0 ? "medium" : "low";
  return {
    id: `goal:${fnv(`${g.source}|${lc(text)}`)}`, text, source: g.source, objective,
    targets: { industries, places, company_size, named_companies },
    triggers: triggerTypesIn(eventText(text)), metric: metricOf(text), horizon: anchoredHorizon(text, g.written_at, now), confidence,
  };
}

/** Resolve the horizon against the writing time when it is known and not in the future. */
function anchoredHorizon(text: string, writtenAt: string | null | undefined, now: Date): StrategicGoal["horizon"] {
  const w = writtenAt ? Date.parse(writtenAt) : NaN;
  const written = Number.isFinite(w) && w <= now.getTime() + 60_000;
  const h = horizonOf(text, written ? new Date(w) : now);
  return h ? { ...h, anchor: written ? "written" : "load_time" } : null;
}

/** All Brain goals, parsed; duplicates (same text) kept once, first source wins. */
export function parseGoals(goals: ReadonlyArray<GoalInput>, now: Date = new Date()): StrategicGoal[] {
  const seen = new Set<string>();
  const out: StrategicGoal[] = [];
  for (const g of goals) {
    const key = lc(g.text.trim().replace(/\s+/g, " "));
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(parseGoal(g, now));
  }
  return out;
}

/** Days left on a goal's horizon (negative = past). Null when the goal states none. */
export function daysLeft(g: StrategicGoal, now: Date): number | null {
  return g.horizon ? Math.round((Date.parse(g.horizon.deadline) - now.getTime()) / 86_400_000) : null;
}

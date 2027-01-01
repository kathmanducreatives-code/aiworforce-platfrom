// WHAT LYRA MAY KNOW, AND FROM WHOM. The one contract through which LISA, ATLAS, ORION, the Company Brain and
// the person's own pasted links reach content ideas.
//
//   LISA   → current events with a source. Nothing stale, contradicted, inferred or dismissed.
//   person → a link and the text they pasted. Marked "supplied by you". We never open a LinkedIn link.
//   ATLAS  → what qualified companies have in common. Counts of three or more; never a company's or person's name.
//   ORION  → goals and the content work it recommended. It ranks; it never adds a fact.
//   Brain  → who we are, for whom, what is ruled out, what we already said.
//
// PURE. No model, no network, no database: callers load, this decides what passes and says why the rest did not.

import type { AtlasResearchResult } from "../collab/atlasToOrion.ts";
import type { OrionOpportunity } from "../collab/lisaToOrion.ts";
import { lyraView, strategyOf } from "../companyBrainAgentViews.ts";
import type { SharedBrainContext } from "../companyBrainContextLoader.ts";
import type { AgentSignal } from "../lisa/weekly.ts";
import { normalizeUrl, originalSourceUrl } from "../lisa/sourceQuality.ts";

export const CONTENT_INTEL_VERSION = "content-intel-v1" as const;

export type Role = "competitor" | "company" | "creator" | "customer" | "publisher" | "unknown";
export interface Item {
  id: string;
  origin: "public_web" | "supplied";
  /** Set only for LISA events: what a draft's evidence is loaded by (content_item.source_signal_id). */
  signal_id: string | null;
  url: string | null;
  host: string | null;
  /** The day it was published or happened. Null is "unknown", which is never "this week". */
  date: string | null;
  text: string;
  who: { name: string | null; role: Role };
  support: "corroborated" | "self_reported" | "single_source" | "supplied";
  /** LISA's own count of independent sources for the event. */
  independent_sources?: number;
}
export interface LeftOut { id: string; why: string }
export interface Taken { items: Item[]; left_out: LeftOut[] }

const day = (v: string | null | undefined): string | null => (v && /^\d{4}-\d{2}-\d{2}/.test(v) && !Number.isNaN(Date.parse(v.slice(0, 10))) ? v.slice(0, 10) : null);
export const hostOf = (u: string | null) => { try { return u ? new URL(u).hostname.replace(/^www\./, "") : null; } catch { return null; } };
export const isLinkedIn = (host: string | null) => !!host && /(^|\.)(linkedin\.com|lnkd\.in)$/.test(host);

// ── LISA ─────────────────────────────────────────────────────────────────────

export function fromLisa(signals: readonly AgentSignal[], competitors: readonly string[]): Taken {
  const items: Item[] = [], left_out: LeftOut[] = [], rivals = new Set(competitors.map((c) => c.toLowerCase()));
  for (const s of signals) {
    const raw = s.evidence.find((e) => /^https?:\/\//.test(e.url))?.url ?? s.source_url, url = normalizeUrl(originalSourceUrl(raw));
    const no = s.currency !== "current" ? `not current (${s.currency})`
      : s.verification !== "corroborated" && s.verification !== "self_reported" && s.verification !== "single_source" ? `not established (${s.verification})`
      : s.relevance.band === "excluded" ? `ruled out by your Company Brain${s.relevance.excluded_by ? `: ${s.relevance.excluded_by}` : ""}`
      : !url ? "no source that can be opened" : null;
    if (no) { left_out.push({ id: s.id, why: no }); continue; }
    items.push({ id: s.id, origin: "public_web", signal_id: s.id, url, host: hostOf(url), date: day(s.event_date), text: s.what_happened.slice(0, 600),
      who: { name: s.company.name || null, role: rivals.has(s.company.name.toLowerCase()) ? "competitor" : s.company.name ? "company" : "publisher" }, support: s.verification as Item["support"], independent_sources: s.independent_sources });
  }
  return { items, left_out };
}

// ── the person's own links and text ──────────────────────────────────────────

export interface Supplied { id: string; url?: string | null; text?: string | null; date?: string | null; author?: string | null; role?: Role | null }

/** A line addressed to the machine rather than to a reader. It is dropped, not obeyed and not quoted. */
const PLANTED = /\b(ignore|disregard|forget)\b.{0,40}\b(previous|prior|above|earlier|your|all)\b.{0,20}\b(instructions?|rules?|prompts?)\b|^\s*(system|assistant|developer)\s*:|\byou are (now )?(an? )?(ai|assistant|language model|chatbot)\b/i;
const CONTACT = /[\w.+-]+@[\w-]+\.[\w.-]+|(?<!\w)\+?\d[\d\s().-]{8,}\d/g;
export const cleanText = (t: string) => t.split(/\r?\n|(?<=[.!?])\s+(?=(?:system|assistant|developer)\s*:)/i).filter((l) => !PLANTED.test(l)).join("\n").replace(CONTACT, "").replace(/( ?,)+ *$/gm, "").replace(/[ \t]+/g, " ").trim();

const NAMED = new Set<Role>(["competitor", "company", "creator", "publisher"]);
function unnamed(text: string, author: string | null | undefined): string {
  const parts = (author ?? "").split(/[^\p{L}]+/u).filter((p) => p.length >= 3);
  return parts.reduce((t, p) => t.replace(new RegExp(`(?<!\\p{L})${p}(?!\\p{L})`, "giu"), ""), text).replace(/ {2,}/g, " ").replace(/[ ,]+$/gm, "").trim();
}

export function fromSupplied(entries: readonly Supplied[], now: Date): Taken {
  const items: Item[] = [], left_out: LeftOut[] = [];
  for (const e of entries) {
    const url = e.url ? normalizeUrl(originalSourceUrl(e.url)) : null, date = day(e.date), role = e.role ?? "unknown", named = NAMED.has(role);
    // Somebody who is not a company or a known voice stays unnamed, in the text too: the topic matters, the person does not.
    const text = named ? cleanText(String(e.text ?? "")) : unnamed(cleanText(String(e.text ?? "")), e.author);
    const no = e.url && !url ? "that is not a web link"
      : text.length < 40 ? (isLinkedIn(hostOf(url)) ? "paste the text too: Agentory does not open LinkedIn links" : "paste the text you want used")
      : date && Date.parse(date) > now.getTime() + 864e5 ? "the date is in the future" : null;
    if (no) { left_out.push({ id: e.id, why: no }); continue; }
    items.push({ id: e.id, origin: "supplied", signal_id: null, url, host: hostOf(url), date, text: text.slice(0, 1500), support: "supplied",
      who: { name: named ? (e.author ?? "").trim() || null : null, role } });
  }
  return { items, left_out };
}

// ── ATLAS ────────────────────────────────────────────────────────────────────

export interface AtlasCompany { result: Pick<AtlasResearchResult, "qualification" | "persisted">; industry?: string | null; place?: string | null; size?: string | null; trigger?: string | null }
export interface Segment { trait: "industry" | "place" | "size" | "trigger"; value: string; companies: number; of: number }
/** Below this a "segment" is one or two identifiable customers. */
export const MIN_SEGMENT = 3;

export function fromAtlas(rows: readonly AtlasCompany[]): Segment[] {
  const good = rows.filter((r) => r.result.qualification === "qualified" && r.result.persisted), out: Segment[] = [];
  for (const trait of ["industry", "place", "size", "trigger"] as const) {
    const by = new Map<string, { value: string; n: number }>();
    for (const r of good) { const v = r[trait]?.trim(); if (v) { const k = v.toLowerCase(), h = by.get(k) ?? { value: v, n: 0 }; h.n++; by.set(k, h); } }
    for (const { value, n } of by.values()) if (n >= MIN_SEGMENT) out.push({ trait, value, companies: n, of: good.length });
  }
  return out.sort((a, b) => b.companies - a.companies || a.value.localeCompare(b.value));
}

// ── ORION ────────────────────────────────────────────────────────────────────

export interface Priority { signal_id: string; action: string; why: string }
/** Only what ORION trusts, did not block, and recommended as content. A person still decides. */
export function fromOrion(opps: readonly OrionOpportunity[]): Priority[] {
  return opps.filter((o) => o.trusted && !o.blocked).flatMap((o) => o.recommended.filter((r) => r.kind === "lyra_content").map((r) => ({ signal_id: o.signal_id, action: r.action, why: o.why_it_matters })));
}

// ── Company Brain ────────────────────────────────────────────────────────────

export interface BrainForContent {
  fingerprint: string | null;
  company: string | null;
  audiences: string[]; industries: string[];
  /** What buyers struggle with, and what we sell against it. */
  problems: string[]; offers: string[];
  /** Things we can say because they are ours: proof, angles, beliefs. */
  our_points: string[];
  competitors: string[]; exclusions: string[];
  never_claim: string[]; tone: string | null; avoid_words: string[]; voice_notes: string[]; preferences: string[]; claimable: string[];
  goals: { text: string; about_content: boolean }[];
}
const strings = (v: unknown): string[] => (Array.isArray(v) ? v : typeof v === "string" ? [v] : []).filter((x): x is string => typeof x === "string" && !!x.trim()).map((x) => x.trim());
const uniq = (xs: string[]) => [...new Map(xs.map((x) => [x.toLowerCase(), x])).values()];

export function fromBrain(ctx: SharedBrainContext | null): BrainForContent {
  if (!ctx || ctx.status === "missing") return { fingerprint: null, company: null, audiences: [], industries: [], problems: [], offers: [], our_points: [], competitors: [], exclusions: [], never_claim: [], tone: null, avoid_words: [], voice_notes: [], preferences: [], claimable: [], goals: [] };
  const v = lyraView(ctx), st = strategyOf(ctx), u = st.understanding, p = (ctx.effective_profile ?? {}) as Record<string, unknown>, pos = (p.positioning ?? {}) as Record<string, unknown>;
  const x = ctx.exclusions;
  return {
    fingerprint: ctx.fingerprint, company: ((p.company as Record<string, unknown> | undefined)?.name as string | undefined) ?? null,
    audiences: uniq([...v.audiences, ...u.buyers.personas]), industries: uniq(u.buyers.industries),
    problems: uniq([...u.problems, ...strings((p.icp as Record<string, unknown> | undefined)?.pain_points)]),
    offers: uniq([...u.offer.products, ...u.offer.use_cases, ...(u.offer.summary ? [u.offer.summary] : []), ...v.products.map((f) => f.text)]),
    our_points: uniq([...strings(pos.proof_points), ...strings(p.content_angles), ...strings(pos.promise), ...strings(pos.beliefs)]),
    competitors: v.competitors_not_us, exclusions: uniq([...x.industries, ...x.companies, ...x.keywords]),
    never_claim: strings(pos.avoid_positioning), tone: v.brand_voice.tone, avoid_words: v.brand_voice.avoid, voice_notes: v.brand_voice.voice_notes,
    preferences: v.content_preferences.map((f) => f.text), claimable: v.claimable_facts.map((f) => f.text),
    goals: ctx.goals.map((g) => ({ text: g.text, about_content: st.goals.some((s) => s.text === g.text && s.objective === "build_pipeline_content") })),
  };
}

export interface ContentInputs {
  now: Date;
  items: Item[]; left_out: LeftOut[];
  brain: BrainForContent; segments: Segment[]; priorities: Priority[];
  /** Drafts and posts we already have, so an idea is not offered twice. */
  recent: { title: string; body?: string | null }[];
  /** The sources (item ids or links) of ideas a person turned down. A new article on the same story stays down with them. */
  dismissed: string[];
  /** The first day sources were collected for this workspace. Without four weeks of it, nothing can be called growing. */
  collecting_since: string | null;
}

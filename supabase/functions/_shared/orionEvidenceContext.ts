// ORION'S EVIDENCE DIGEST FOR A BUSINESS QUESTION. PURE.
//
// ── THE GAP THIS CLOSES ─────────────────────────────────────────────────────
//
// ORION's conversational answer was given the Company Brain profile and three
// counters — nothing about the workspace's actual leads, signals or decisions.
// So "which opportunities best match our ICP?" could only be answered with
// "I'd have to look", on ANY model: the limit was retrieval, not reasoning.
// A stronger model (GPT-6.1 Terra) cannot reason over records it never sees.
//
// This turns the stored-evidence retrieval (evidence/retrieve.ts — membership
// checked, workspace isolated, reads only, $0) into a short list of facts the
// model may cite as [E1]…[En], each with its verification class, its date, its
// age, and a Company Brain exclusion warning where one applies. Nothing here
// fetches or spends; the caller supplies the retrieved items.
//
// Feature-flagged by the caller (AGENTORY_ORION_EVIDENCE_CONTEXT); off by default.

import type { SharedBrainContext } from "./companyBrainContextLoader.ts";
import { VERIFICATION_LABEL, type EvidenceItem } from "./evidence/model.ts";
import { workspaceFact, type GroundedFact } from "./groundedFacts.ts";
import { retrieveEvidence, type EvidenceDb } from "./evidence/retrieve.ts";
import { withoutNegatedClauses } from "./orionIntelligence.ts";
import { brainWarningFact, calendarDaysBetween, HIRING_RE, loadWorkspaceFacts, type WorkspaceFacts } from "./orionWorkspaceFacts.ts";
import { loadExecutiveFacts, orionExecutiveEnabledFor } from "./orionExecutiveContext.ts";
import { isExecutiveQuestion } from "./orionExecutiveIntent.ts";
import { buildLeadTable, type LeadTable } from "./orionRankedList.ts";
import { applyGoalOrder, buildRecommendations, goalOrderEnabled, rankTable, type ExclusionSubject, type GoalOrderRecord, type RecommendationCard } from "./orionRecommendations.ts";
import { orionAssessmentFor, type OrionAssessmentView } from "./orionAssessmentReadModel.ts";
import { brainExclusionFor, strategyOf } from "./companyBrainAgentViews.ts";
import { brainShadowEnabled } from "./brainStrategy/shadow.ts";

export const ORION_EVIDENCE_CONTEXT_VERSION = "orion-evidence-context-v1" as const;
export const ORION_EVIDENCE_MAX_ITEMS = 8;
/** Upper bound when the question asks for more ("list ten…", "latest 12 signals"). */
export const ORION_EVIDENCE_MAX_ITEMS_ASKED = 12;

const WORD_NUMBERS: Record<string, number> = { three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
/** How many records the question asks to see, capped; null when it does not say. */
export function requestedItemCount(message: string): number | null {
  const m = String(message ?? "").toLowerCase().match(/\b(?:list|show|latest|top|give me|recommend|identify)\s+(?:the\s+)?(?:latest\s+|top\s+|most recent\s+)?(\d{1,2}|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b/);
  if (!m) return null;
  const n = /^\d+$/.test(m[1]) ? Number(m[1]) : WORD_NUMBERS[m[1]];
  return n ? Math.min(n, ORION_EVIDENCE_MAX_ITEMS_ASKED) : null;
}

/** "older than 30 days" → 30. */
function olderThanDays(message: string): number | null {
  const m = String(message ?? "").match(/\bolder than (\d{1,3}) days?\b|\bmore than (\d{1,3}) days? old\b/i);
  return m ? Number(m[1] ?? m[2]) : null;
}
const itemTime = (e: EvidenceItem) => { const t = Date.parse(e.published_at ?? e.retrieved_at); return Number.isFinite(t) ? t : null; };
const isHiring = (e: EvidenceItem) => HIRING_RE.test(e.content);

const DAY = 86_400_000;
const norm = (s: string | null | undefined) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const host = (u: string | null) => { try { return u ? new URL(u).hostname.replace(/^www\./, "") : null; } catch { return null; } };

/**
 * Which evidence a question should see: items about companies the message
 * NAMES come first (comparisons, "why did we reject X"), then the strongest
 * current items. Company Brain workspace facts are excluded — the profile block
 * already carries them.
 */
export function selectEvidenceForQuestion(items: readonly EvidenceItem[], message: string, max = ORION_EVIDENCE_MAX_ITEMS, now: Date = new Date(),
  /** Phase O1 (executive context on): the converse task, for executive relevance and whole-lead-set coverage. */
  exec: { task?: string | null } | null = null): EvidenceItem[] {
  const m = ` ${norm(message)} `;
  max = Math.max(max, requestedItemCount(message) ?? 0);
  let pool = items.filter((e) => e.source_type !== "company_brain" || !!e.subject.name);
  // WHAT THE QUESTION IS ABOUT CHOOSES THE SOURCE. "List the latest ten
  // signals" answered from eight lead records is not an answer about signals.
  // R1.2: what the question says it does NOT want ("not just the eight ATLAS lead
  // examples") does not choose the source.
  const topical = ` ${norm(withoutNegatedClauses(message))} `;
  const aboutSignals = /\bsignals?\b/.test(topical);
  const aboutLeads = /\b(?:leads?|accounts?|atlas)\b/.test(topical);
  if (aboutSignals && !aboutLeads) {
    const sig = pool.filter((e) => e.source_type === "lisa_signal");
    if (sig.length) pool = [...sig.sort((a, b) => (itemTime(b) ?? 0) - (itemTime(a) ?? 0)), ...pool.filter((e) => e.source_type !== "lisa_signal")];
  } else if (aboutLeads && !aboutSignals) {
    pool = [...pool.filter((e) => e.source_type === "lead"), ...pool.filter((e) => e.source_type !== "lead")];
  } else {
    // BOTH OR NEITHER: every source is represented, in rank order within each,
    // so ranking (single-source signals above lead inferences) cannot crowd a
    // whole source out of a question that spans them.
    const bySource = new Map<string, EvidenceItem[]>();
    for (const e of pool) bySource.set(e.source_type, [...(bySource.get(e.source_type) ?? []), e]);
    const lanes = [...bySource.values()];
    const mixed: EvidenceItem[] = [];
    for (let k = 0; mixed.length < pool.length; k++) for (const lane of lanes) if (lane[k]) mixed.push(lane[k]);
    pool = mixed;
  }
  if (/\bhir(?:e|es|ing)\b/.test(m)) pool = [...pool.filter(isHiring), ...pool.filter((e) => !isHiring(e))];
  const older = olderThanDays(message);
  if (older != null) {
    const cutoff = now.getTime() - older * DAY;
    const match = pool.filter((e) => { const t = itemTime(e); return t != null && t < cutoff; });
    pool = [...match, ...pool.filter((e) => !match.includes(e))];
  }
  const named = pool.filter((e) => {
    const n = norm(e.subject.name);
    const d = norm(e.subject.domain).split(" ")[0];
    // First-word matching only for company-style names ("Newton" → Newton
    // Software). R1.2: a TOPIC subject ("buyer-intent") matched "buyer roles".
    const companyStyle = /^[A-Z0-9]/.test(e.subject.name ?? "");
    return (n.length > 2 && m.includes(` ${n} `)) ||
      (companyStyle && n.split(" ")[0]?.length > 3 && m.includes(` ${n.split(" ")[0]} `)) ||
      (d.length > 3 && m.includes(d));
  });
  const rest = pool.filter((e) => !named.includes(e));
  // PHASE O1 · THE WHOLE LEAD SET WHEN IT FITS. Live (S2), "which of our 10
  // leads…" ranked 8: the digest stopped at 8 although the workspace held 10.
  // With the executive context on, a question about leads (or an executive
  // question) sees every lead when there are no more than the asked-for cap.
  if (exec) {
    const leadCount = pool.filter((e) => e.source_type === "lead").length;
    if ((aboutLeads || isExecutiveQuestion(message, exec.task)) && leadCount > 0 && leadCount <= ORION_EVIDENCE_MAX_ITEMS_ASKED) {
      max = Math.max(max, Math.min(ORION_EVIDENCE_MAX_ITEMS_ASKED, aboutLeads && !aboutSignals ? leadCount : leadCount + 2));
      // Executive questions spanning sources: leads first, so none is crowded out by signals.
      if (!aboutSignals) {
        const order = (e: EvidenceItem) => (e.source_type === "lead" ? 0 : 1);
        rest.sort((a, b) => order(a) - order(b));
      }
    }
    // S1: "what should we focus on to reach our goal" names no pipeline word, and got no records.
    if (!named.length && !PIPELINE_RE.test(message) && isExecutiveQuestion(message, exec.task)) return [...rest].slice(0, max);
  }
  // R1.2 · RELEVANT EVIDENCE ONLY. Live, eight ATLAS lead records were attached
  // to a Company Brain audit and to content about Agentory itself, because the
  // selection always filled up to `max` from the pool. Records about other
  // companies are sent only when the question names them or is about the
  // workspace's leads, signals, pipeline or evidence.
  if (!named.length && !PIPELINE_RE.test(message)) return [];
  return [...named, ...rest].slice(0, max);
}

/** Words that make workspace records (leads, signals) relevant to a question. */
export const PIPELINE_RE = /\b(?:leads?|accounts?|atlas|lisa|pipeline|funnel|prospects?|opportunit(?:y|ies)|candidates?|companies|signals?|hiring|funding|evidence|records?|priorit(?:y|ies|i[sz]e)|recommend\w*|brief(?:ing)?|report|stored|saved|workspace data|which compan(?:y|ies)|research first)\b/i;

export function ageLabel(iso: string | null, now: Date): string {
  if (!iso) return "undated";
  const days = calendarDaysBetween(iso, now);   // R1.2: calendar days (UTC)
  if (days == null) return "undated";
  return `${iso.slice(0, 10)}, ${days === 0 ? "today" : `${days} day${days === 1 ? "" : "s"} ago`}`;
}

export interface OrionEvidenceDigest {
  facts: GroundedFact[];
  /** Evidence ids in [E#] order, for reply provenance. */
  cited_ids: string[];
  /** Companies the digest named, in order — persisted so "the second one" / "it" resolve. */
  subjects: Array<{ name: string; domain: string | null }>;
  /** Wall-clock time spent retrieving and building the digest (pilot speed criterion). */
  retrieval_ms?: number;
  /** The same evidence as display rows for the chat UI's Evidence panel, [E#] order. */
  items: OrionEvidenceDisplayItem[];
  /** R1.1: authoritative totals and named-account lookup (rendered BEFORE the evidence). */
  workspace?: WorkspaceFacts | null;
  /** Every retrieved lead, one row per account, in ranked order (orionRankedList.ts). */
  lead_table?: LeadTable;
  /** Why it matters / why now / next step for each row of `lead_table` (orionRecommendations.ts). */
  recommendations?: RecommendationCard[];
  /** W6: the goal-aware tie order, applied or shadow only (null without a strategy). */
  goal_order?: GoalOrderRecord | null;
}

/**
 * R1.2 · WHAT A FOLLOW-UP CAN POINT AT. Live, after an answer about Hyperbound,
 * Laminar, Epsilon3 and Civilgrid, the stored referents were the eight [E#]
 * lead subjects — so "the second one" would have meant Newton Software. The
 * referents are now the companies the QUESTION named (in its order), then the
 * subjects of the [E#] items the REPLY actually cites ([E1], [E2]–[E4]).
 *
 * R1.2 redesign (stable referents): then every OTHER digest company the reply
 * names in its text, in the order the reply names them — a brief that discusses
 * "Hyperbound and Laminar" without an [E#] still SHOWED those two, so "these
 * companies" can bind to them. Only companies actually shown: an evidence row
 * the reply neither cites nor names is never pointable (no silent widening).
 * Bounded at PRESENTED_SUBJECTS_MAX; ordinals keep the order above.
 */
export const PRESENTED_SUBJECTS_MAX = 25;
export function presentedSubjectsFor(d: OrionEvidenceDigest, reply: string): Array<{ name: string; domain: string | null }> {
  const out: Array<{ name: string; domain: string | null }> = [];
  const add = (name: string | null | undefined, domain: string | null) => {
    if (name && norm(name) && out.length < PRESENTED_SUBJECTS_MAX && !out.some((x) => norm(x.name) === norm(name))) out.push({ name, domain });
  };
  for (const n of d.workspace?.named ?? []) add(n.name, n.domain);
  const cited = new Set<number>();
  // "[E3]", "[E1–E8]" and "[E2]–[E4]" all cite.
  for (const m of String(reply ?? "").matchAll(/\[E(\d+)(?:\]\s*[–-]\s*\[|\s*[–-]\s*)E?(\d+)\]|\[E(\d+)\]/g)) {
    if (m[3]) { cited.add(Number(m[3])); continue; }
    const a = Number(m[1]), b = m[2] ? Number(m[2]) : a;
    for (let k = Math.min(a, b); k <= Math.max(a, b) && k - Math.min(a, b) < 50; k++) cited.add(k);
  }
  [...cited].sort((a, b) => a - b).forEach((k) => {
    const it = d.items[k - 1];
    if (it) add(it.subject, d.subjects.find((x) => norm(x.name) === norm(it.subject))?.domain ?? null);
  });
  // Named in the reply's text (whole-word match on the normalised name), in reply order.
  const text = ` ${norm(reply)} `;
  const candidates = [...d.subjects, ...d.items.map((it) => ({ name: it.subject, domain: null as string | null }))];
  candidates
    .filter((c) => norm(c.name).length >= 3 && text.includes(` ${norm(c.name)} `))
    .map((c) => ({ c, at: text.indexOf(` ${norm(c.name)} `) }))
    .sort((a, b) => a.at - b.at)
    .forEach(({ c }) => add(c.name, c.domain ?? d.subjects.find((x) => norm(x.name) === norm(c.name))?.domain ?? null));
  return out;
}

/** Every fact the prompt gets, in order: totals and named companies first, then [E#] evidence. */
export function digestFacts(d: OrionEvidenceDigest): GroundedFact[] {
  return [...(d.workspace?.facts ?? []), ...d.facts];
}

/** One row of the chat Evidence panel. Display only — never fed back to a model. */
export interface OrionEvidenceDisplayItem {
  ref: string;
  subject: string;
  content: string;
  verification: string;
  verification_label: string;
  date: string | null;
  age_days: number | null;
  source_type: string;
  source_host: string | null;
  source_url: string | null;
  excluded_by: string | null;
}

const HIRING_CURRENT_DAYS = 30;
const SOURCE_KIND: Record<string, string> = {
  lead: "ATLAS lead record", lisa_signal: "LISA signal", web_page: "cached company page", company_brain: "Company Brain memory",
};
/** What kind of claim each verification class is — observed fact, agent inference, or unverified. */
const EVIDENCE_CLASS: Record<string, string> = {
  verified: "observed fact, verified by 2+ independent sources",
  single_source: "observed fact from a single source (not independently verified)",
  inference: "agent inference (ATLAS's judgement, no quotable source)",
  contradicted: "contradicted (sources disagree)",
  stale: "stale (past its freshness window; may no longer be true)",
  unknown: "unverified (verification missing)",
};
function ageInDays(iso: string | null, now: Date): number | null {
  return calendarDaysBetween(iso, now);
}
/**
 * The date a record carries, named for what it is (R1.2):
 *   - a LISA signal: its EVENT date when recorded, else its OBSERVED date — and
 *     then the event is "at least N days old", never dated by the observation;
 *   - an ATLAS lead: the date ATLAS SAVED it. Its reason may mention hiring, but
 *     when that hiring was observed is not recorded.
 */
function dateLabel(e: EvidenceItem, now: Date): string {
  if (e.source_type === "lisa_signal") {
    if (e.published_at) return `event date ${ageLabel(e.published_at, now)}; observed ${e.retrieved_at.slice(0, 10)}`;
    const n = ageInDays(e.retrieved_at, now);
    // D1: an undated event observed today is not a current event. Its freshness is unproven.
    return `observed ${ageLabel(e.retrieved_at, now)}; event date not recorded — the event is at least ${n ?? "?"} day${n === 1 ? "" : "s"} old. ` +
      "FRESHNESS UNPROVEN: not evidence of a current buying trigger until its date is known";
  }
  if (e.source_type === "lead") {
    return `ATLAS saved this lead on ${ageLabel(e.retrieved_at, now)}` + (isHiring(e) ? "; when the hiring was observed is not recorded" : "") + atlasLabel(e);
  }
  return ageLabel(e.published_at ?? e.retrieved_at, now);
}

/**
 * D1 · WHAT ATLAS'S COMPANY VERIFICATION STORED for a lead, as stored — never inferred from its
 * status. A lead's fit reason stays an agent inference; the verification is a separate record.
 */
function atlasLabel(e: EvidenceItem): string {
  const a = e.atlas;
  if (!a || !a.verdict) return "; ATLAS has not verified this company";
  const on = a.verified_at ? ` on ${a.verified_at.slice(0, 10)}` : "";
  if (a.stale) return `; ATLAS verification ${a.verdict}${on} is STALE (past its freshness window): re-verify before relying on it`;
  return a.verdict === "qualified" ? `; ATLAS verified it eligible${on}`
    : a.verdict === "rejected" ? `; REJECTED by ATLAS verification${on}: do not recommend pursuing it`
    : `; ATLAS verification pending${on}: not every criterion is confirmed`;
}

export function buildOrionEvidenceDigest(i: {
  items: readonly EvidenceItem[];
  brain: SharedBrainContext | null;
  sources: Record<string, string>;
  now: Date;
  /** How many records the retrieval returned before selection (for the sample notice). */
  retrieved?: number;
}): OrionEvidenceDigest {
  const facts: GroundedFact[] = [];
  const subjects: OrionEvidenceDigest["subjects"] = [];
  const display: OrionEvidenceDisplayItem[] = [];
  i.items.forEach((e, n) => {
    const who = e.subject.name ?? e.subject.domain ?? "workspace";
    const ex = i.brain ? brainExclusionFor(i.brain, { name: e.subject.name, domain: e.subject.domain, text: e.content, industry: e.d2?.industry, location: e.d2?.location }) : null;
    const src = host(e.source_url) ?? e.provenance.table;
    const ageDays = ageInDays(e.published_at ?? e.retrieved_at, i.now);
    const historical = isHiring(e) && ageDays != null && ageDays > HIRING_CURRENT_DAYS;
    facts.push(workspaceFact(
      `[E${n + 1}] ${who} (${SOURCE_KIND[e.source_type] ?? e.source_type}): ${e.content.slice(0, 200)} — ${e.synthetic ? "SYNTHETIC TEST FIXTURE — not market evidence (its verification is within the fixture only)" : EVIDENCE_CLASS[e.verification]}; ` +
        `${dateLabel(e, i.now)}; source ${src}` +
        (historical ? (e.source_type === "lead"
          ? `. HISTORICAL: this lead was saved ${ageDays} days ago and the hiring is at least that old; not proof the role is open today`
          : `. HISTORICAL hiring evidence (at least ${ageDays} days old): not proof the role is open today; re-check before treating it as active`) : "") +
        (ex ? `. EXCLUDED by the Company Brain (${ex}): do not recommend pursuing it.` : ""),
      `evidence.${e.id}`,
    ));
    const when = e.published_at ?? e.retrieved_at;
    const t = when ? Date.parse(when) : NaN;
    display.push({
      ref: `E${n + 1}`, subject: who, content: e.content.slice(0, 200), verification: e.verification,
      verification_label: VERIFICATION_LABEL[e.verification], date: when ? when.slice(0, 10) : null,
      age_days: Number.isFinite(t) ? calendarDaysBetween(when, i.now) : null,
      source_type: e.source_type, source_host: host(e.source_url),
      source_url: e.source_url && /^https?:\/\//.test(e.source_url) ? e.source_url : null, excluded_by: ex,
    });
    if (e.subject.name && !subjects.some((s) => norm(s.name) === norm(e.subject.name))) {
      subjects.push({ name: e.subject.name, domain: e.subject.domain });
    }
  });
  const gaps = Object.entries(i.sources).filter(([, s]) => s === "unavailable").map(([k]) => k);
  const pool = i.retrieved ?? i.items.length;
  facts.push(workspaceFact(
    i.items.length
      ? `Evidence above was read from stored workspace records at ${i.now.toISOString().slice(0, 16)}Z; no live web search was run. ` +
        `The [E#] items are ${i.items.length} records SELECTED for this question from ${pool} retrieved — a sample, not a census: ` +
        "never report their number as a total (use WORKSPACE TOTALS). They are records about OTHER companies (leads, signals), " +
        "not facts about the user's own company — those are in the Company Brain profile. Cite an [E#] only for a claim that record itself supports. " +
        "Dates: a lead's date is when ATLAS saved it; a signal's event date and observed date are different, and you must never treat a missing event date as the observation date." +
        (gaps.length ? ` Could not read (retrieval failed, not empty): ${gaps.join(", ")}.` : "")
      : "No stored leads, signals or research matched this question; the workspace may still hold records not retrieved here." +
        (gaps.length ? ` Could not read (retrieval failed, not empty): ${gaps.join(", ")}.` : ""),
    "evidence.meta",
  ));
  return { facts, cited_ids: i.items.map((e) => e.id), subjects, items: display };
}

/** The answer shape ORION uses for a business question (appended to the converse prompt). */
export const ORION_BUSINESS_ANSWER_SHAPE = [
  "ANSWER SHAPE for this business question (as long as the question needs, normally under about 350 words; tables are fine for lists and comparisons):",
  "1. What happened / the answer — lead with it.",
  "2. Why it matters — tie it to the Company Brain (ICP, goals, exclusions).",
  "3. Evidence — cite the facts you used as [E1], [E2]…; say which are single-source, agent inferences, stale, historical or contradicted.",
  "4. Recommended action — the next step and which department does it (ATLAS research, LISA monitoring, LYRA draft);",
  "   say when it needs the user's approval. Never recommend a company marked EXCLUDED.",
  "If the evidence does not answer the question, say exactly what is missing and how to get it. Do not fill gaps.",
  "",
  "COUNTS AND ABSENCES:",
  "- Every count comes from WORKSPACE TOTALS. Never count the [E#] items and call that a total.",
  "- Accounts and lead candidates are different things: say which one a number refers to.",
  "- Keep three answers apart: a count that is 0 ('0 saved contacts'), data that is not recorded ('no event date is recorded for it'), and data that could not be read ('could not be read — retrieval failed'). Never turn a failed read into a zero.",
  "- A company listed under COMPANIES NAMED IN THE QUESTION exists in this workspace; report what is and is not stored about it. Never say a named company has 'no record' when it is listed there.",
  "",
  "CITATIONS: cite an [E#] or [S#] only next to a claim that record itself supports. Give a signal's date as recorded (event date, or observed date when no event date is recorded).",
  "DATES: a lead's date is when ATLAS saved it — not when any hiring was observed. A signal with no event date is AT LEAST as old as its observation; you can say it is older than N days, never that it is younger. Never treat a missing event date as the observation date.",
  "ROWS: when a LISA SIGNAL TABLE is given, it lists every stored signal (or says how many are not listed). Use it for row-level questions; a field shown as 'not recorded' / 'not stored' is absent from the record, which is different from data you could not read.",
].join("\n");

/**
 * The answer shape for one question: the business shape plus, when the
 * question has several parts, an instruction to answer each under its own
 * label — so no part is silently dropped.
 */
export function orionAnswerShapeFor(subQuestions: readonly string[]): string {
  if (subQuestions.length < 2) return ORION_BUSINESS_ANSWER_SHAPE;
  return [
    ORION_BUSINESS_ANSWER_SHAPE,
    "",
    `THIS QUESTION HAS ${subQuestions.length} PARTS. Answer every one, in order, each under its own short label; if a part cannot be answered, say so under its label rather than leaving it out:`,
    ...subQuestions.map((q, n) => `  ${n + 1}. ${q}`),
  ].join("\n");
}

/**
 * Load the digest for one business question: membership-checked retrieval
 * (evidence/retrieve.ts — reads only, $0), question-aware selection, rendering.
 * Null when retrieval is refused or fails; the answer then proceeds without it.
 */
export async function loadOrionEvidenceDigest(db: EvidenceDb, i: {
  workspaceId: string; userId: string; message: string; now?: Date; withWorkspaceFacts?: boolean;
  /** Phase O1: add goal progress, credits and Brain examples, and widen selection (executive context on). */
  executive?: boolean; task?: string | null;
}): Promise<OrionEvidenceDigest | null> {
  try {
    const now = i.now ?? new Date();
    const t0 = Date.now();
    // R1.2: each source capped separately, so leads can never crowd out signals.
    const got = await retrieveEvidence(db, { workspaceId: i.workspaceId, userId: i.userId, limit: 50, perSourceLimit: 50, now });
    // A REFUSED MEMBERSHIP READS NOTHING — not evidence, not totals.
    if (!got.ok) return null;
    // Membership verified by the retrieval above; totals are read for the same workspace only.
    const loaded = i.withWorkspaceFacts === false ? null
      : await loadWorkspaceFacts(db as unknown as Parameters<typeof loadWorkspaceFacts>[0], { workspaceId: i.workspaceId, message: i.message, now });
    const executiveFacts = i.executive && loaded
      ? await loadExecutiveFacts(db as unknown as Parameters<typeof loadExecutiveFacts>[0], {
        workspaceId: i.workspaceId, profile: got.brain?.effective_profile ?? got.brain?.profile ?? null, totals: loaded.totals,
        canonical: got.brain?.canonical ?? null,
      })
      : [];
    const workspace = loaded ? { ...loaded, facts: [...loaded.facts, ...brainWarningFact(got.brain?.profile), ...executiveFacts] } : null;
    const selected = selectEvidenceForQuestion(got.items, i.message, ORION_EVIDENCE_MAX_ITEMS, now, i.executive ? { task: i.task ?? null } : null);
    const d = buildOrionEvidenceDigest({
      items: selected,
      brain: got.brain, sources: got.sources, now,
      retrieved: got.items.length,
    });
    const held = buildLeadTable(got.items, selected);
    // The cards read the SAME membership-checked retrieval: the Brain's goals and exclusions of
    // this workspace, its leads and signals. Nothing else is read.
    // D2 per lead, from what each lead stores (Account 2's bridge + assessment + score; no model, $0).
    const profile = (got.brain?.effective_profile ?? got.brain?.profile ?? null) as Record<string, unknown> | null;
    const personas = Array.isArray(profile?.buyer_personas) ? (profile!.buyer_personas as unknown[]).map(String).filter(Boolean) : [];
    const assessments = new Map<string, OrionAssessmentView>();
    for (const e of got.items) {
      if (e.source_type !== "lead" || !e.d2) continue;
      const sig = e.atlas?.signal_id ? got.items.find((x) => x.source_type === "lisa_signal" && x.provenance.record_id === e.atlas!.signal_id) ?? null : null;
      try { assessments.set(e.provenance.record_id, orionAssessmentFor({ lead: e, d2: e.d2, signal: sig, profile, buyerPersonas: personas, now })); }
      catch { /* a malformed stored row is shown without an assessment, never guessed */ }
    }
    // W3 shadow (record only): the Brain strategy and each lead's stored D2 facts, so every card can
    // carry the word-vs-concept goal comparison. AGENTORY_BRAIN_SHADOW=false switches it off.
    const leadFacts = new Map<string, { industry: string | null; employee_count: string | null; location?: string | null }>();
    for (const e of got.items) if (e.source_type === "lead" && e.d2) leadFacts.set(e.provenance.record_id, { industry: e.d2.industry, employee_count: e.d2.employee_count, location: e.d2.location ?? null });
    // W6: goal-aware order inside ties. AGENTORY_ORION_GOAL_ORDER=true applies it; otherwise (shadow on)
    // only what WOULD move is recorded. Either way eligibility, tiers and the five answers are untouched.
    const shadowOn = brainShadowEnabled(), orderOn = goalOrderEnabled();
    const strategy = got.brain && (shadowOn || orderOn) ? strategyOf(got.brain) : null;
    const recInput = {
      table: held, buyerPersonas: personas, sample: selected, all: got.items, goals: got.brain?.goals ?? [], now, assessments, strategy, leadFacts, shadow: shadowOn,
      excluded: got.brain ? (c: ExclusionSubject) => { const hit = brainExclusionFor(got.brain!, c); return hit ? { label: hit } : null; } : undefined,
    };
    // The ranked list carries the exclusions and the five answers too, so its rules, check and fallback never offer an excluded company.
    const ruled = rankTable(recInput);
    const built = buildRecommendations({ ...recInput, table: ruled });
    const ordered = applyGoalOrder(ruled, built, { enabled: orderOn });
    return { ...d, workspace, retrieval_ms: Date.now() - t0, lead_table: ordered.table, recommendations: ordered.cards, goal_order: ordered.record };
  } catch (e) {
    console.warn("[orion-evidence] unavailable", e instanceof Error ? e.message : String(e));
    return null;
  }
}

export const ORION_EVIDENCE_FLAG = "AGENTORY_ORION_EVIDENCE_CONTEXT";
/** Optional pilot scope: when set, only these workspace ids get the evidence context. */
export const ORION_EVIDENCE_WORKSPACES = "AGENTORY_ORION_EVIDENCE_WORKSPACES";

/** Is the evidence context on for this workspace? (flag on, and in scope when a scope is set) */
export function orionEvidenceEnabledFor(workspaceId: string, read: (k: string) => string | undefined = (k) => {
  try { return (globalThis as { Deno?: { env: { get(k: string): string | undefined } } }).Deno?.env.get(k); } catch { return undefined; }
}): boolean {
  if (read(ORION_EVIDENCE_FLAG) !== "true") return false;
  const scope = String(read(ORION_EVIDENCE_WORKSPACES) ?? "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
  return !scope.length || scope.includes(String(workspaceId).toLowerCase());
}

/**
 * The turn-level entry point pilot-chat calls: only a BUSINESS question
 * (not small talk), only with AGENTORY_ORION_EVIDENCE_CONTEXT=true, and — when
 * AGENTORY_ORION_EVIDENCE_WORKSPACES is set — only for the listed workspaces.
 */
export async function orionEvidenceForTurn(db: EvidenceDb, i: {
  task: string; workspaceId: string; userId: string; message: string; now?: Date; withWorkspaceFacts?: boolean;
}, read: (k: string) => string | undefined = (k) => {
  try { return (globalThis as { Deno?: { env: { get(k: string): string | undefined } } }).Deno?.env.get(k); } catch { return undefined; }
}): Promise<OrionEvidenceDigest | null> {
  if (i.task === "simple_chat" || !orionEvidenceEnabledFor(i.workspaceId, read)) return null;
  return await loadOrionEvidenceDigest(db, { ...i, executive: orionExecutiveEnabledFor(i.workspaceId, read) });
}

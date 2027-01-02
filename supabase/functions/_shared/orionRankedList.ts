// ORION RANKED-LIST INTEGRITY (2026-12-18).
//
// Hosted acceptance of 0b8a6d75, S2 paraphrase 5: ORION's ranking of the workspace's existing leads
// listed one company twice, placed 12-point leads above 34-point leads, and then corrected itself in
// prose. The answer was free text with nothing checking it.
//
// This module does NOT score anything (commercial assessment is M2). It takes the order the stored
// records support (see OPPORTUNITY DIMENSIONS below) and makes it a contract:
//
//   1. `buildLeadTable`  one row per ACCOUNT (duplicate lead records of one company collapse into one
//                        row that lists every record), in that order, ties explicit,
//                        each row with its [E#] when the evidence sample holds it.
//   2. `rankedListFact`  the table handed to ORION with the rules: every row once, this order, these
//                        positions; a different order only as an explained override after the list.
//   3. `checkRankedList` the reply checked against the table: unique accounts, full coverage when all
//                        were asked for, positions 1..n, order consistent with the table (swaps
//                        allowed only inside a tie), [E#] references that exist and are about that
//                        account, no company that is not held, no "verified"/"qualified" claim a record
//                        does not support.
//   4. `renderLeadTable` the deterministic fallback when a regenerated answer still fails.
// PURE: no I/O, no model.
//
// D1 (2026-12-19) · REAL DISCOVERY RESULTS. The order was the stored fit alone, so a company ATLAS
// REJECTED on verification (fit 40) was contracted to rank above one it verified eligible (fit 22),
// and an answer that put the verified company first was "corrected" back. Now:
//   * the order is ATLAS's stored verification FIRST — eligible, then not (yet) verified or pending,
//     then rejected — and the stored fit only within a tier. Still nothing is scored here;
//   * a rejected company is never recommended; a stale verification is not treated as current;
//   * "verified" needs a stored, current ATLAS verification; "qualified" may also come from the status;
//   * a requested count ("the three best") is a maximum: at most N, and zero is a valid answer;
//     a tie across the cut is said, not silently resolved;
//   * each row names the LISA event behind a hand-off lead ([E#] of that signal) and its date basis;
//   * product fit is "not assessed": no commercial assessment exists on this deployment (M2).
//
// OPPORTUNITY DIMENSIONS (2026-12-26) · THE STORED "FIT" WAS NOT FIT. `fit_score` is the discovery outreach
// order: a founder title and a phone flag outweighed everything known about the company. The order is
// now the verification tier, then `opportunityDimensions` (decision, company fit, buying intent,
// evidence confidence). Equal keys are a tie. The stored score is not read here at all, and a company
// proven to fail a required rule sits with the rejected ones, so no reply may recommend it.
//
// A PERSON'S "GOOD FIT" (2027-01-02) · A company that nothing settled may be offered when a person on the team said
// "Good fit" and that decision stands (`withApprovals`). It is always called approved by a person and not verified, and
// what is open stays on its row. It opens no gate: an exclusion, even a possible one, an ATLAS rejection, a closed lead or
// a proven failure still keep the company out, and a later "Not a fit" or a later ATLAS "rejected" ends it.
import type { EvidenceItem } from "./evidence/model.ts";
import { VERIFICATION_LABEL } from "./evidence/model.ts";
import { workspaceFact, type GroundedFact } from "./groundedFacts.ts";
import { compareKeys, levelText, type OpportunityDimensions } from "./opportunityDimensions.ts";

export const ORION_RANKED_LIST_VERSION = "orion-ranked-list-v3" as const;

export interface LeadRow {
  position: number;
  /** Rows the stored evidence does not separate share a tie group (and may be listed in either order). */
  tie: boolean;
  name: string;
  domain: string | null;
  lead_ids: string[];
  /** The five answers and the decision (orionRecommendations.ts rankTable); null until they are set. */
  dimensions: OpportunityDimensions | null;
  status: string;
  /** "verified" only with a stored, current ATLAS verification whose verdict is qualified. */
  supports_verified: boolean;
  /** "qualified" when the stored status says so, or the verification does. */
  supports_qualified: boolean;
  /** ATLAS's stored company verification for this account (best record), or not_verified. */
  verdict: "qualified" | "pending" | "rejected" | "not_verified";
  verified_at: string | null;
  verification_stale: boolean;
  /** 0 verified eligible · 1 not (yet) verified, pending or stale · 2 rejected by verification, or excluded by the Company Brain. */
  tier: 0 | 1 | 2;
  /** The Company Brain exclusion this company matches (withExclusions); it is listed but never recommended. */
  excluded_by?: string | null;
  /** The exclusion a stored label or text points to without proof: never tier 0, never called verified, until ATLAS checks it. */
  possible_exclusion?: string | null;
  /** Rejected or closed by the team, or proven to fail a required rule on its stored checks: also tier 2. */
  ineligible_because?: string | null;
  /** A person's standing "Good fit" on a company that is still open (withApprovals). Their judgement, never a verification. */
  user_approved?: { at: string } | null;
  /** [E#] of the LISA event(s) behind this lead (hand-off `signal_id`), within `refs`. */
  trigger_refs: number[];
  verification_label: string;
  /** [E#] refs in the evidence sample that are about this account. */
  refs: number[];
}
export interface LeadTable { rows: LeadRow[]; duplicates: number; unnamed: number }

const norm = (s: string | null | undefined) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const keyOf = (name: string | null, domain: string | null) => (domain ? `d:${domain.toLowerCase().replace(/^www\./, "")}` : `n:${norm(name)}`);
const VERIFIED_STATUS = /^(verified|qualified|approved)$/i;

/** The stored lead records → one row per account, by verification tier and name until rankTable sets the dimensions. */
const TIER_OF = (verdict: LeadRow["verdict"], stale: boolean): LeadRow["tier"] =>
  verdict === "rejected" && !stale ? 2 : verdict === "qualified" && !stale ? 0 : 1;
/** The verification a group of records supports: the most recent current one, else the most recent. */
function verificationOf(items: readonly EvidenceItem[]) {
  const v = items.filter((e) => e.atlas?.verdict).sort((a, b) =>
    Number(!!a.atlas!.stale) - Number(!!b.atlas!.stale) || String(b.atlas!.verified_at ?? "").localeCompare(String(a.atlas!.verified_at ?? "")))[0]?.atlas;
  return v ? { verdict: v.verdict!, verified_at: v.verified_at, stale: v.stale } : { verdict: "not_verified" as const, verified_at: null, stale: false };
}

/** Below zero: `a` ranks above `b`. Zero: the stored evidence does not separate them. */
export function compareRows(a: LeadRow, b: LeadRow): number {
  return a.tier - b.tier || Number(!a.user_approved) - Number(!b.user_approved) || (a.dimensions && b.dimensions ? compareKeys(a.dimensions.order_key.slice(1), b.dimensions.order_key.slice(1)) : Number(!a.dimensions) - Number(!b.dimensions));
}
function ordered(rows: LeadRow[]): LeadRow[] {
  const out = rows.map((r) => ({ ...r })).sort((a, b) => compareRows(a, b) || a.name.localeCompare(b.name));
  out.forEach((r, i) => {
    r.position = i + 1;
    r.tie = out.some((o) => o !== r && compareRows(o, r) === 0);
  });
  return out;
}
/**
 * The Company Brain's exclusions on the list: an excluded company goes to the last tier beside the
 * rejected ones (still listed, labelled with the rule), so the order, the reply check and the
 * fallback text treat it as never recommendable. Every other company keeps its order.
 */
export function excludeRows(t: LeadTable, excludedBy: (r: LeadRow) => string | null): LeadTable {
  const rows = t.rows.map((r) => { const by = excludedBy(r); return by ? { ...r, excluded_by: by, tier: 2 as const } : r; });
  return rows.some((r) => r.excluded_by) ? { ...t, rows: ordered(rows) } : t;
}

/** The table with each company's dimensions on it, in their order. An "exclude" decision is always tier 2. */
export function withDimensions(t: LeadTable, of: (r: LeadRow) => OpportunityDimensions): LeadTable {
  return { ...t, rows: ordered(t.rows.map((r) => {
    const dimensions = of(r);
    const out = dimensions.decision.action === "exclude";
    return { ...r, dimensions, tier: out ? 2 as const : r.possible_exclusion && r.tier === 0 ? 1 as const : r.tier,
      ...(r.possible_exclusion ? { supports_verified: false, supports_qualified: false } : {}),
      ...(out && !r.excluded_by && !(r.verdict === "rejected" && !r.verification_stale) ? { ineligible_because: dimensions.decision.why } : {}) };
  })) };
}

/** Marks the open companies that a person approved. Last, when every gate has had its say: only tier 1 can be marked. */
export function withApprovals(t: LeadTable, approved: (r: LeadRow) => { at: string } | null): LeadTable {
  const rows = t.rows.map((r) => {
    if (r.tier !== 1 || r.possible_exclusion) return r;
    const a = approved(r);
    // ATLAS said no after that, and its check has gone stale since: the person has not seen it yet.
    if (!a || (r.verdict === "rejected" && (!r.verified_at || Date.parse(r.verified_at) >= Date.parse(a.at)))) return r;
    return { ...r, user_approved: a };
  });
  return rows.some((r) => r.user_approved) ? { ...t, rows: ordered(rows) } : t;
}
export const approvedText = (a: { at: string }) => `approved by a person on your team on ${a.at.slice(0, 10)} ("Good fit"), not verified by ATLAS`;

export function buildLeadTable(all: readonly EvidenceItem[], sample: readonly EvidenceItem[]): LeadTable {
  const leads = all.filter((e) => e.source_type === "lead");
  const groups = new Map<string, { name: string; domain: string | null; items: EvidenceItem[] }>();
  let unnamed = 0;
  for (const e of leads) {
    if (!e.subject.name && !e.subject.domain) { unnamed++; continue; }
    const k = keyOf(e.subject.name, e.subject.domain);
    const g = groups.get(k) ?? { name: e.subject.name ?? e.subject.domain!, domain: e.subject.domain, items: [] };
    g.items.push(e);
    groups.set(k, g);
  }
  const rows = [...groups.values()].map((g) => {
    // The newest record speaks for the company's status.
    const best = g.items.slice().sort((a, b) => b.retrieved_at.localeCompare(a.retrieved_at))[0];
    // The LISA events behind these leads (hand-off `signal_id`), matched by record — not by name.
    const signalIds = new Set(g.items.map((e) => e.atlas?.signal_id).filter((x): x is string => !!x));
    const isTrigger = (s: EvidenceItem) => s.source_type === "lisa_signal" && signalIds.has(s.provenance.record_id);
    const refs = sample.map((s, n) => ({ s, n: n + 1 }))
      .filter(({ s }) => isTrigger(s) || keyOf(s.subject.name, s.subject.domain) === keyOf(g.name, g.domain) || (s.subject.name && norm(s.subject.name) === norm(g.name)))
      .map(({ n }) => n);
    const trigger_refs = sample.map((s, n) => ({ s, n: n + 1 })).filter(({ s }) => isTrigger(s)).map(({ n }) => n);
    const status = /^Lead (\S+)/.exec(best.content)?.[1] ?? "unknown";
    const v = verificationOf(g.items);
    const current = v.verdict === "qualified" && !v.stale;
    return {
      position: 0, tie: false, name: g.name, domain: g.domain, lead_ids: g.items.map((e) => e.provenance.record_id),
      dimensions: null, status,
      supports_verified: current || g.items.some((e) => e.verification === "verified"),
      supports_qualified: current || g.items.some((e) => e.verification === "verified" || VERIFIED_STATUS.test(/^Lead (\S+)/.exec(e.content)?.[1] ?? "")),
      verdict: v.verdict, verified_at: v.verified_at, verification_stale: v.stale, tier: TIER_OF(v.verdict, v.stale),
      verification_label: VERIFICATION_LABEL[best.verification], refs, trigger_refs,
    } as LeadRow;
  });
  return { rows: ordered(rows), duplicates: leads.length - unnamed - rows.length, unnamed };
}

/** Who a row is tied with: the stored evidence does not separate them. */
const tiedWith = (t: LeadTable, r: LeadRow) => (r.tie ? t.rows.filter((o) => o !== r && compareRows(o, r) === 0).map((o) => o.name) : []);
/** A long tie is said by its size: ten names on each of ten rows say nothing more. */
const tieText = (t: LeadTable, r: LeadRow) => { const w = tiedWith(t, r); return !w.length ? "" : ` (tied with ${w.length > 3 ? `${w.length} others` : w.join(", ")})`; };
/** The one sentence for a match that is not proof. */
export const maybeText = (label: string) => /^company /.test(label)
  ? `its name is close to your Company Brain exclusion "${label}", but it may be a different company`
  : `it may match your Company Brain exclusion "${label}", but only a stored label or text says so`;
/** What settles it. ATLAS can check an industry, a keyword or a place; only a person knows which company a name means. */
export const settleText = (label: string) => /^company /.test(label)
  ? "check whether it is the same company, and put the excluded company's website in your Company Brain"
  : "verify it with ATLAS first";
const VERDICT_TEXT = (r: LeadRow) => {
  if (r.excluded_by) return `EXCLUDED by the Company Brain (${r.excluded_by}) — never recommend`;
  if (r.ineligible_because) return `NOT ELIGIBLE (${r.ineligible_because}) — never recommend`;
  const on = r.verified_at ? ` on ${r.verified_at.slice(0, 10)}` : "";
  if (r.possible_exclusion && r.tier !== 2) return `NOT CONFIRMED: ${maybeText(r.possible_exclusion)} — ${settleText(r.possible_exclusion)}; say so, and call it neither excluded nor eligible`;
  if (r.user_approved) return `${approvedText(r.user_approved)}${r.verdict === "not_verified" ? "" : `: ${checkText(r, on)}`}`;
  return checkText(r, on);
};
const checkText = (r: LeadRow, on: string) => {
  if (r.verdict === "not_verified") return "not verified by ATLAS";
  if (r.verification_stale) return `ATLAS verification STALE (${r.verdict}${on}; older than its freshness window) — not current`;
  if (r.verdict === "qualified") return `ATLAS verified eligible${on}`;
  if (r.verdict === "pending") return `ATLAS verification pending${on} (not every criterion confirmed)`;
  return `REJECTED by ATLAS verification${on} — never recommend`;
};
const APPROVAL_SAID = /\bapproved\b|\bgood fit\b|\byour team\b|\byou (?:said|marked|chose)\b/i;
/**
 * Rows a RECOMMENDATION ("the three best") may hold. When ATLAS has verified any company eligible,
 * only those and the ones a person approved ("Good fit", each called so): an older record nobody verified does not take a slot from a verified one, and the
 * slots are not filled with unverified companies to reach the count. When none is verified (a
 * workspace before verification), any company not rejected — each called "not verified". Never a
 * rejected one, and never one the Company Brain excludes.
 */
export function recommendable(t: LeadTable): LeadRow[] {
  const verified = t.rows.filter((r) => r.tier === 0);
  return verified.length ? t.rows.filter((r) => r.tier === 0 || !!r.user_approved) : t.rows.filter((r) => r.tier !== 2);
}
/** A tie that the requested count cuts through: the last row inside it and the ones left out. */
function tieAtCut(t: LeadTable, count: number | null | undefined): { inside: LeadRow; outside: LeadRow[] } | null {
  const rows = recommendable(t);
  if (!count || rows.length <= count) return null;
  const inside = rows[count - 1];
  const outside = rows.slice(count).filter((o) => compareRows(o, inside) === 0);
  return outside.length ? { inside, outside } : null;
}

/** The parts of the order, in its order: what a violation has to explain. */
const standing = (r: LeadRow) => (r.dimensions ? `${levelText(r.dimensions.decision.action)}; company fit ${levelText(r.dimensions.company_fit.level)}; buying intent ${levelText(r.dimensions.buying_intent.level)}; evidence ${levelText(r.dimensions.evidence_confidence.level)}` : "nothing assessed yet");
/** One row of the list. The reasons behind each answer are on the recommendation cards. */
const dimsText = (r: LeadRow) => (r.dimensions ? `${standing(r)}; because ${r.dimensions.decision.why}; buyer ${levelText(r.dimensions.buyer_suitability.level)}; contact ${levelText(r.dimensions.contact_readiness.level)}` : standing(r));

/** The contract ORION answers against. */
export function rankedListFact(t: LeadTable, opts: { all: boolean; total?: number | null; count?: number | null }): GroundedFact {
  const lines = t.rows.map((r) =>
    `${r.position}. ${r.name}${tieText(t, r)} — ${VERDICT_TEXT(r)}; ${dimsText(r)}; status ${r.status}; ${r.verification_label}` +
    `${r.refs.length ? `; evidence ${r.refs.map((n) => `[E${n}]`).join(" ")}` : "; no [E#] item in the sample"}` +
    `${r.trigger_refs.length ? `; buying trigger ${r.trigger_refs.map((n) => `[E${n}]`).join(" ")} (the LISA event this lead came from — give its event date, or say it has none)` : ""}` +
    `${r.lead_ids.length > 1 ? `; ${r.lead_ids.length} lead records of ONE company — list it once` : ""}`);
  const missing = opts.total != null && opts.total > t.rows.length + t.duplicates + t.unnamed
    ? ` The workspace holds ${opts.total} lead records; ${opts.total - t.rows.length - t.duplicates - t.unnamed} were not retrieved here — say so instead of ranking them.` : "";
  const verifiedRows = t.rows.filter((r) => r.tier === 0).length, approvedRows = t.rows.filter((r) => r.user_approved);
  const rejected = t.rows.filter((r) => r.tier === 2 && !r.excluded_by && !r.ineligible_because).length;
  const ineligible = t.rows.filter((r) => r.ineligible_because && !r.excluded_by).length;
  const excluded = t.rows.filter((r) => r.excluded_by).length;
  const cut = tieAtCut(t, opts.count);
  const count = opts.count && opts.count > 0 ? opts.count : null;
  return workspaceFact([
    `HELD LEADS — RANKED LIST CONTRACT (${t.rows.length} companies; ${verifiedRows} verified eligible by ATLAS${approvedRows.length ? `, ${approvedRows.length} approved by a person but not verified` : ""}, ${rejected} rejected by ATLAS verification${ineligible ? `, ${ineligible} not eligible on stored checks` : ""}${excluded ? `, ${excluded} excluded by the Company Brain` : ""}). ` +
      `Ordered by ATLAS's stored verification first (verified eligible, then not verified or pending, then rejected), then ${approvedRows.length ? "companies a person on the team approved, then " : ""}by the decision, company fit, buying intent and evidence confidence on each row. The person on file and their phone never change the order. Ties are named on their rows: the stored evidence does not separate those companies.${missing}`,
    ...lines,
    "RULES for any ranked or numbered list of these leads:",
    "- List each company AT MOST ONCE, under the name shown, with the position shown (1, 2, 3 … with no gaps). Companies shown as tied may be listed in either order; write the tie in words (\"tied with …\"), never as \"3=\".",
    opts.all ? `- The user asked about ALL of them: list all ${t.rows.length}.` : "- You may list fewer, but keep the order and the positions shown.",
    ...(count ? [`- The user asked for ${count}: list AT MOST ${count}. It is a maximum, not a target — fewer (even none) is the right answer when fewer qualify; never fill the list with weaker companies to reach ${count}.`] : []),
    ...(count && verifiedRows > 0 ? [`- ${verifiedRows} ${verifiedRows === 1 ? "company is" : "companies are"} verified eligible by ATLAS: recommend ONLY ${verifiedRows === 1 ? "it" : "those"}${approvedRows.length ? ` and, after ${verifiedRows === 1 ? "it" : "them"}, what a person approved (${approvedRows.map((r) => r.name).join(", ")})` : ""} (at most ${count}). ${approvedRows.length ? "Other companies" : "Companies"} not verified or pending are NOT recommendations — name them after the list as needing verification before anyone approaches them.`] : []),
    ...(count && verifiedRows === 0 ? [`- No company is verified eligible by ATLAS. Any company you list must be called "not verified" (or "pending"), with what is missing — or say none can be recommended yet.`] : []),
    ...(cut ? [`- Position ${cut.inside.position} (${cut.inside.name}) is tied with ${cut.outside.map((o) => o.name).join(", ")}, which ${cut.outside.length === 1 ? "falls" : "fall"} outside the ${count} asked for: say so in words — the stored record does not separate them.`] : []),
    ...(approvedRows.length ? [`- ${approvedRows.map((r) => r.name).join(", ")}: a person on the team said "Good fit". Say that it is approved by them and NOT verified, and name what is still open on its row. Their approval is not evidence: never use it as a reason the company fits.`] : []),
    "- Never place a company above one in a higher verification tier, and within a tier keep the order shown. If the evidence argues for a different order, keep the list as shown and explain the override AFTER the list, citing the [E#] that supports it.",
    `- Never recommend a company REJECTED by ATLAS verification${excluded ? " or EXCLUDED by the Company Brain" : ""}${ineligible ? " or marked NOT ELIGIBLE" : ""}. A STALE verification is not current: say it needs re-verifying.`,
    "- Company fit, evidence, buying intent, buyer and contact are separate answers: never merge them into a score, and never use a job title or a phone number as a reason a COMPANY fits. \"Not known\" is not a negative: say what is not known.",
    "- Cite an [E#] only for that company's own record or its buying trigger. Call a company \"verified\" only when its row says ATLAS verified it eligible; \"qualified\" only when that, or its status, says so. Otherwise say what evidence is missing.",
    "- Keep four things apart for each company: eligibility (the ATLAS verification above), the buying trigger (its LISA event and that event's date — an event with no recorded date is not proof of a current trigger), buyer fit (only what the row's Buyer part says), and product fit (NOT ASSESSED: no commercial assessment exists on this deployment — never call a company a strong commercial fit).",
    "- Never add a company that is not in this list.",
  ].join("\n"), "orion_ranked_list.contract");
}

export interface RankedListCheck { checked: boolean; listed: number; violations: string[] }

const LIST_LINE = /^\s*(?:\|\s*)?(?:#\s*)?(\d{1,3})(=)?\s*(?:[.)\]:|-]|\s\|)\s*(.+)$/;
const NEGATED_VERIFIED = /\b(?:un(?:verified|qualified)|not\s+(?:yet\s+)?(?:been\s+)?(?:independently\s+)?(?:verified|qualified)|no\s+(?:verified|qualified)|needs?\s+(?:to\s+be\s+)?(?:verified|qualified)|to\s+be\s+(?:verified|qualified)|before\s+(?:it\s+is\s+)?(?:verified|qualified)|isn't\s+(?:verified|qualified)|is\s+not\s+(?:verified|qualified))\b/gi;

/** Which held company a list line is about: the longest held name it contains (whole words). */
function rowFor(line: string, t: LeadTable): LeadRow | null {
  const text = ` ${norm(line)} `;
  // The row's company is the one named FIRST on the line (R3: a row may name others, e.g. "tied with
  // Borealis Plastics"); at the same place the longer name wins ("Acme Fabrication" over "Acme").
  let best: LeadRow | null = null, bestAt = Infinity, bestLen = 0;
  for (const r of t.rows) {
    const n = norm(r.name);
    const d = r.domain ? norm(r.domain.replace(/^www\./, "")) : "";
    const at = Math.min(n.length >= 2 && text.includes(` ${n} `) ? text.indexOf(` ${n} `) : Infinity,
      d && text.includes(` ${d} `) ? text.indexOf(` ${d} `) : Infinity);
    if (at === Infinity) continue;
    if (at < bestAt || (at === bestAt && n.length > bestLen)) { best = r; bestAt = at; bestLen = n.length; }
  }
  return best;
}

/**
 * Check a reply's ranked list against the contract. `sampleSize` is the number of [E#] items given.
 * Only the FIRST numbered list in the reply is the ranking; numbered lists after it (next steps) are
 * not checked as a ranking.
 */
export function checkRankedList(reply: string, t: LeadTable, opts: { all: boolean; sampleSize: number; count?: number | null }): RankedListCheck {
  const v: string[] = [];
  const lines = String(reply ?? "").split(/\r?\n/);
  // The first run of numbered lines (a blank line or prose between items is allowed; a heading ends it).
  const items: Array<{ pos: number; tie: boolean; text: string }> = [];
  let started = false, gap = 0;
  for (const raw of lines) {
    const m = LIST_LINE.exec(raw);
    if (m && !/^\s*\|\s*-/.test(raw)) {
      // A list that restarts its numbering is a NEW list (e.g. next steps), not more of the ranking.
      if (started && (gap > 3 || Number(m[1]) <= items[items.length - 1].pos && Number(m[1]) === 1)) break;
      items.push({ pos: Number(m[1]), tie: !!m[2], text: m[3] }); started = true; gap = 0; continue;
    }
    // A heading or a "Label:" line ends the ranking.
    if (started && raw.trim()) { if (/^\s*#{1,6}\s|^\s*\*\*[^*]+\*\*\s*:?\s*$|^\s*[A-Z][^.!?]{0,60}:\s*$/.test(raw)) break; gap++; }
  }
  // Keep only list lines that are about a company (held or not): a line naming no company at all is
  // not part of a company ranking (e.g. "1. Verify the top three").
  const ranked = items.map((it) => ({ ...it, row: rowFor(it.text, t) }));
  const companyLines = ranked.filter((r) => r.row);
  // A recommendation with a count is checked from one company line (D1: "up to three" may be one).
  if (companyLines.length < (opts.count && opts.count > 0 ? 1 : 2)) return { checked: false, listed: companyLines.length, violations: [] };

  // Unique accounts.
  const seen = new Map<LeadRow, number>();
  for (const r of companyLines) {
    if (seen.has(r.row!)) v.push(`${r.row!.name} is listed twice (positions ${seen.get(r.row!)} and ${r.pos})`);
    else seen.set(r.row!, r.pos);
  }
  // Positions 1..n with no gaps or repeats.
  const positions = companyLines.map((r) => r.pos);
  if (positions.some((p, i) => p !== i + 1)) v.push(`positions are not 1..${positions.length} in order (${positions.join(", ")})`);
  // Order consistent with the table: a later row may not rank above an earlier one (ties may swap).
  const tierName = (r: LeadRow) => (r.tier === 0 ? "verified eligible" : r.excluded_by ? "excluded by the Company Brain" : r.ineligible_because ? "not eligible" : r.tier === 2 ? "rejected by ATLAS" : "not verified");
  for (let i = 0; i < companyLines.length; i++) {
    for (let j = i + 1; j < companyLines.length; j++) {
      const a = companyLines[i].row!, b = companyLines[j].row!;
      if (a === b) continue;
      if (b.tier < a.tier) { v.push(`${b.name} (${tierName(b)}) is ranked below ${a.name} (${tierName(a)})`); continue; }
      if (b.tier > a.tier) continue;
      if (compareRows(b, a) < 0) v.push(`${b.name} (${standing(b)}) is ranked below ${a.name} (${standing(a)})`);
    }
  }
  // D1: a rejected company is never recommended; a requested count is a maximum.
  // ("List all our leads" lists a rejected company too — at the bottom, labelled; only a recommendation may not hold one.)
  if (!opts.all) for (const r of companyLines) if (r.row!.tier === 2) v.push(`${r.row!.name} ${r.row!.excluded_by ? `is excluded by the Company Brain (${r.row!.excluded_by})` : r.row!.ineligible_because ? `is not eligible (${r.row!.ineligible_because})` : "was rejected by ATLAS verification"} and must not be recommended`);
  if (opts.count && opts.count > 0 && seen.size > opts.count) v.push(`${seen.size} companies are listed; at most ${opts.count} were asked for`);
  // Whose word it is has to be said wherever such a company is offered.
  if (!opts.all) for (const r of companyLines) if (r.row!.user_approved && !APPROVAL_SAID.test(t.rows.reduce((x, o) => x.replaceAll(o.name, " "), r.text))) v.push(`${r.row!.name} is offered without saying that it is ${approvedText(r.row!.user_approved)}`);
  if (opts.count && opts.count > 0 && t.rows.some((r) => r.tier === 0)) {
    for (const r of companyLines) if (r.row!.tier === 1 && !r.row!.user_approved) v.push(`${r.row!.name} is recommended, but ${VERDICT_TEXT(r.row!)}; with verified companies held, recommend only those and name the others after the list`);
  }
  // Coverage.
  if (opts.all) {
    const missing = t.rows.filter((r) => !seen.has(r));
    if (missing.length) v.push(`all held leads were asked for; missing: ${missing.map((r) => r.name).join(", ")}`);
  }
  // Evidence references, and claims the record does not support.
  for (const r of companyLines) {
    for (const m of r.text.matchAll(/\[E(\d+)\]/g)) {
      const n = Number(m[1]);
      if (n < 1 || n > opts.sampleSize) v.push(`${r.row!.name} cites [E${n}], which does not exist`);
      else if (!r.row!.refs.includes(n) && t.rows.some((o) => o !== r.row && o.refs.includes(n))) v.push(`${r.row!.name} cites [E${n}], which is about another company`);
    }
    // A held company may be CALLED "Qualified Plastics": names are not claims.
    const claims = t.rows.reduce((x, o) => x.replaceAll(o.name, " "), r.text).replace(NEGATED_VERIFIED, " ");
    if (!r.row!.supports_verified && /\bverified\b/i.test(claims)) {
      v.push(`${r.row!.name} is called verified, but ${VERDICT_TEXT(r.row!)} (status ${r.row!.status})`);
    } else if (!r.row!.supports_qualified && /\bqualified\b/i.test(claims)) {
      v.push(`${r.row!.name} is called qualified, but its stored status is ${r.row!.status} (${r.row!.verification_label})`);
    }
  }
  // Numbered company lines that name no held company are invented entries — but only when the list is
  // otherwise a ranking of held leads (most of its lines matched).
  const unmatched = ranked.filter((r) => !r.row && /[A-Z][\w&.-]+(?:\s+[A-Z][\w&.-]+)*/.test(r.text.split(/[—:–-]/)[0] ?? ""));
  if (unmatched.length && companyLines.length >= ranked.length / 2) {
    for (const u of unmatched) {
      const head = (u.text.split(/[—:–(-]/)[0] ?? "").replace(/[*_`]/g, "").trim();
      if (head && !/^(verify|check|research|ask|run|monitor|contact|review|next|then|confirm|use|add|update)\b/i.test(head)) v.push(`position ${u.pos} ("${head.slice(0, 40)}") is not a held lead`);
    }
  }
  return { checked: true, listed: seen.size, violations: [...new Set(v)] };
}

/** The deterministic list used when a regenerated answer still fails the check. */
export function renderLeadTable(t: LeadTable, opts: { all: boolean; total?: number | null; count?: number | null }): string {
  // TIES (R3): "3=." is not a list marker — Markdown renders it as text and the numbering breaks. Each row
  // keeps its position (1..n, the order shown) and a tie is said in words, naming who it is tied with.
  // D1: with a requested count, only that many recommendable rows (never a rejected one); renumbered 1..n.
  const count = opts.count && opts.count > 0 ? opts.count : null;
  const shown = count ? recommendable(t).slice(0, count) : opts.all ? t.rows : t.rows.filter((r) => r.tier !== 2);
  const rows = shown.map((r, i) =>
    `${i + 1}. **${r.name}**${tieText(t, r)} — ${VERDICT_TEXT(r)}; ${dimsText(r)}; status ${r.status}; evidence: ${r.verification_label}` +
    `${r.refs.length ? ` ${r.refs.map((n) => `[E${n}]`).join(" ")}` : ""}` +
    `${r.supports_verified || r.tier === 2 ? "" : ". Missing: ATLAS verification of eligibility"}` +
    `${r.lead_ids.length > 1 ? `. Note: ${r.lead_ids.length} lead records exist for this company` : ""}.`);
  const cut = tieAtCut(t, count);
  const rejected = t.rows.filter((r) => r.tier === 2 && !r.excluded_by && !r.ineligible_because);
  const ineligible = t.rows.filter((r) => r.ineligible_because && !r.excluded_by);
  const excluded = t.rows.filter((r) => r.excluded_by);
  const unverified = count ? t.rows.filter((r) => r.tier === 1 && !r.user_approved && !shown.includes(r)) : [], approvedToo = count ? t.rows.filter((r) => r.user_approved && !shown.includes(r)) : [];
  const notes = [
    `Ordered by ATLAS's stored verification (verified eligible first, then not verified or pending, then rejected), then ${t.rows.some((r) => r.user_approved) ? "companies a person on your team approved, then " : ""}by the decision, company fit, buying intent and evidence on each row. The person on file and their phone never change the order; tied companies are listed by name or by your goals.`,
    "Product fit is not assessed: no commercial assessment exists yet.",
    ...(count && !shown.length ? [`None of the held companies can be recommended: ${excluded.length || ineligible.length ? "each one is excluded, not eligible or was rejected by ATLAS verification" : rejected.length ? "every one was rejected by ATLAS verification" : "none is held"}.`] : []),
    ...(count && shown.length < count && shown.length ? [`Only ${shown.length} ${shown.length === 1 ? "company can" : "companies can"} be recommended of the ${count} asked for.`] : []),
    ...(cut ? [`${cut.inside.name} is tied with ${cut.outside.map((o) => o.name).join(", ")}, which ${cut.outside.length === 1 ? "is" : "are"} not shown: the stored record does not separate them.`] : []),
    ...(unverified.length ? [`Not recommended until ATLAS verifies them: ${unverified.map((r) => `${r.name}${r.possible_exclusion ? ` (may match your exclusion "${r.possible_exclusion}")` : r.verdict === "pending" ? " (pending)" : r.verification_stale ? " (verification stale)" : ""}`).join(", ")}.`] : []),
    ...(approvedToo.length ? [`Also approved by your team, not verified by ATLAS: ${approvedToo.map((r) => r.name).join(", ")}.`] : []),
    ...(!opts.all && rejected.length ? [`Not recommended (rejected by ATLAS verification): ${rejected.map((r) => r.name).join(", ")}.`] : []),
    ...(!opts.all && ineligible.length ? [`Not recommended (not eligible): ${ineligible.map((r) => `${r.name} (${r.ineligible_because})`).join(", ")}.`] : []),
    ...(!opts.all && excluded.length ? [`Not recommended (excluded by your Company Brain): ${excluded.map((r) => `${r.name} (${r.excluded_by})`).join(", ")}.`] : []),
    ...(t.duplicates ? [`${t.duplicates} duplicate lead record${t.duplicates === 1 ? "" : "s"} of the same compan${t.duplicates === 1 ? "y" : "ies"} ${t.duplicates === 1 ? "is" : "are"} shown once.`] : []),
    ...(opts.total != null && opts.total > t.rows.length + t.duplicates + t.unnamed ? [`The workspace holds ${opts.total} lead records; only ${t.rows.length + t.duplicates + t.unnamed} were read here.`] : []),
  ];
  return [count ? `Up to ${count} of your held leads, in ranked order:` : `Your held leads, in ranked order:`, "", ...rows, "", ...notes].join("\n");
}

// ORION RANKED-LIST INTEGRITY (2026-12-18).
//
// Hosted acceptance of 0b8a6d75, S2 paraphrase 5: ORION's ranking of the workspace's existing leads
// listed one company twice, placed 12-point leads above 34-point leads, and then corrected itself in
// prose. The answer was free text with nothing checking it.
//
// This module does NOT score anything (commercial assessment is M2). It takes the order the workspace
// ALREADY stores — the lead's fit score, as ATLAS saved it — and makes it a contract:
//
//   1. `buildLeadTable`  one row per ACCOUNT (duplicate lead records of one company collapse into one
//                        row that lists every record), in stored-fit order, unscored last, ties explicit,
//                        each row with its [E#] when the evidence sample holds it.
//   2. `rankedListFact`  the table handed to ORION with the rules: every row once, this order, these
//                        positions; a different order only as an explained override after the list.
//   3. `checkRankedList` the reply checked against the table: unique accounts, full coverage when all
//                        were asked for, positions 1..n, order consistent with the stored scores (swaps
//                        allowed only inside a tie), [E#] references that exist and are about that
//                        account, no company that is not held, no "verified"/"qualified" claim a record
//                        does not support.
//   4. `renderLeadTable` the deterministic fallback when a regenerated answer still fails.
// PURE: no I/O, no model.
import type { EvidenceItem } from "./evidence/model.ts";
import { VERIFICATION_LABEL } from "./evidence/model.ts";
import { workspaceFact, type GroundedFact } from "./groundedFacts.ts";

export const ORION_RANKED_LIST_VERSION = "orion-ranked-list-v1" as const;

export interface LeadRow {
  position: number;
  /** Rows with the same stored fit share a tie group (and may be listed in either order). */
  tie: boolean;
  name: string;
  domain: string | null;
  lead_ids: string[];
  /** Stored fit score of the strongest record; null when no record of this account is scored. */
  fit: number | null;
  /** Every stored fit when the account has several records (duplicates are reported, not hidden). */
  fits: Array<number | null>;
  status: string;
  /** What the stored record supports: "verified"/"qualified" only when ATLAS's status says so. */
  supports_verified: boolean;
  verification_label: string;
  /** [E#] refs in the evidence sample that are about this account. */
  refs: number[];
}
export interface LeadTable { rows: LeadRow[]; duplicates: number; unnamed: number }

const norm = (s: string | null | undefined) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const keyOf = (name: string | null, domain: string | null) => (domain ? `d:${domain.toLowerCase().replace(/^www\./, "")}` : `n:${norm(name)}`);
const VERIFIED_STATUS = /^(verified|qualified|approved)$/i;

/** The stored lead records → one row per account, in stored-fit order. Not a score: an order already held. */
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
  const fitOf = (e: EvidenceItem) => (typeof e.score === "number" ? e.score : null);
  const rows = [...groups.values()].map((g) => {
    const fits = g.items.map(fitOf);
    const scored = fits.filter((f): f is number => f != null);
    const best = g.items.slice().sort((a, b) => (fitOf(b) ?? -Infinity) - (fitOf(a) ?? -Infinity))[0];
    const refs = sample.map((s, n) => ({ s, n: n + 1 }))
      .filter(({ s }) => keyOf(s.subject.name, s.subject.domain) === keyOf(g.name, g.domain) || (s.subject.name && norm(s.subject.name) === norm(g.name)))
      .map(({ n }) => n);
    const status = /^Lead (\S+)/.exec(best.content)?.[1] ?? "unknown";
    return {
      position: 0, tie: false, name: g.name, domain: g.domain, lead_ids: g.items.map((e) => e.provenance.record_id),
      fit: scored.length ? Math.max(...scored) : null, fits, status,
      supports_verified: g.items.some((e) => e.verification === "verified" || VERIFIED_STATUS.test(/^Lead (\S+)/.exec(e.content)?.[1] ?? "")),
      verification_label: VERIFICATION_LABEL[best.verification], refs,
    } as LeadRow;
  });
  rows.sort((a, b) => (b.fit ?? -Infinity) - (a.fit ?? -Infinity) || a.name.localeCompare(b.name));
  rows.forEach((r, i) => {
    r.position = i + 1;
    r.tie = rows.some((o) => o !== r && o.fit === r.fit);
  });
  return { rows, duplicates: leads.length - unnamed - rows.length, unnamed };
}

const fitText = (r: LeadRow) => (r.fit == null ? "no fit score stored" : `fit ${r.fit}${r.fits.length > 1 ? ` (records: ${r.fits.map((f) => f ?? "unscored").join(", ")})` : ""}`);

/** The contract ORION answers against. */
export function rankedListFact(t: LeadTable, opts: { all: boolean; total?: number | null }): GroundedFact {
  const lines = t.rows.map((r) =>
    `${r.position}. ${r.name} — ${fitText(r)}${r.tie && r.fit != null ? ` (tied with ${t.rows.filter((o) => o !== r && o.fit === r.fit).map((o) => o.name).join(", ")})` : ""}; status ${r.status}; ${r.verification_label}` +
    `${r.refs.length ? `; evidence ${r.refs.map((n) => `[E${n}]`).join(" ")}` : "; no [E#] item in the sample"}` +
    `${r.lead_ids.length > 1 ? `; ${r.lead_ids.length} lead records of ONE company — list it once` : ""}`);
  const missing = opts.total != null && opts.total > t.rows.length + t.duplicates + t.unnamed
    ? ` The workspace holds ${opts.total} lead records; ${opts.total - t.rows.length - t.duplicates - t.unnamed} were not retrieved here — say so instead of ranking them.` : "";
  return workspaceFact([
    `HELD LEADS — RANKED LIST CONTRACT (${t.rows.length} companies, ordered by the fit score ATLAS stored; ties are named on their rows). This is the order already stored, not a new assessment.${missing}`,
    ...lines,
    "RULES for any ranked or numbered list of these leads:",
    "- List each company AT MOST ONCE, under the name shown, with the position shown (1, 2, 3 … with no gaps). Companies shown as tied may be listed in either order; write the tie in words (\"tied with …\"), never as \"3=\".",
    opts.all ? `- The user asked about ALL of them: list all ${t.rows.length}.` : "- You may list fewer, but keep the order and the positions shown.",
    "- Never place a lower stored fit above a higher one. If the evidence argues for a different order, keep the list as shown and explain the override AFTER the list, citing the [E#] that supports it.",
    "- A company with no fit score stored is listed after the scored ones and called unscored — never given a score.",
    "- Cite an [E#] only for that company's own record. Call a company verified or qualified only when its status above says so; otherwise say what evidence is missing.",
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
export function checkRankedList(reply: string, t: LeadTable, opts: { all: boolean; sampleSize: number }): RankedListCheck {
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
  if (companyLines.length < 2) return { checked: false, listed: companyLines.length, violations: [] };

  // Unique accounts.
  const seen = new Map<LeadRow, number>();
  for (const r of companyLines) {
    if (seen.has(r.row!)) v.push(`${r.row!.name} is listed twice (positions ${seen.get(r.row!)} and ${r.pos})`);
    else seen.set(r.row!, r.pos);
  }
  // Positions 1..n with no gaps or repeats.
  const positions = companyLines.map((r) => r.pos);
  if (positions.some((p, i) => p !== i + 1)) v.push(`positions are not 1..${positions.length} in order (${positions.join(", ")})`);
  // Order consistent with the stored scores: a later row may not have a higher stored fit than an
  // earlier one (equal fits are a tie and may swap). Unscored rows come after scored ones.
  for (let i = 0; i < companyLines.length; i++) {
    for (let j = i + 1; j < companyLines.length; j++) {
      const a = companyLines[i].row!, b = companyLines[j].row!;
      if (a === b) continue;
      const fa = a.fit ?? -Infinity, fb = b.fit ?? -Infinity;
      if (fb > fa) v.push(`${b.name} (${b.fit == null ? "unscored" : `fit ${b.fit}`}) is ranked below ${a.name} (${a.fit == null ? "unscored" : `fit ${a.fit}`})`);
    }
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
    const claims = r.text.replace(NEGATED_VERIFIED, " ");
    if (!r.row!.supports_verified && /\b(?:verified|qualified)\b/i.test(claims)) {
      v.push(`${r.row!.name} is called verified/qualified, but its stored status is ${r.row!.status} (${r.row!.verification_label})`);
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
export function renderLeadTable(t: LeadTable, opts: { all: boolean; total?: number | null }): string {
  // TIES (R3): "3=." is not a list marker — Markdown renders it as text and the numbering breaks. Each row
  // keeps its position (1..n, the order shown) and a tie is said in words, naming who it is tied with.
  const tiedWith = (r: LeadRow) => r.tie && r.fit != null
    ? t.rows.filter((o) => o !== r && o.fit === r.fit).map((o) => o.name) : [];
  const rows = t.rows.map((r) =>
    `${r.position}. **${r.name}** — ${fitText(r)}${tiedWith(r).length ? ` (tied with ${tiedWith(r).join(", ")})` : ""}; status ${r.status}; evidence: ${r.verification_label}` +
    `${r.refs.length ? ` ${r.refs.map((n) => `[E${n}]`).join(" ")}` : ""}` +
    `${r.supports_verified ? "" : ". Missing: independent verification of fit (ATLAS has not verified it)"}` +
    `${r.lead_ids.length > 1 ? `. Note: ${r.lead_ids.length} lead records exist for this company` : ""}.`);
  const notes = [
    "Ordered by the fit score ATLAS stored when it saved each lead — not a new assessment; tied scores are named on their rows and keep the stored order (then name).",
    ...(t.rows.some((r) => r.fit == null) ? ["Unscored companies are listed last, without a score."] : []),
    ...(t.duplicates ? [`${t.duplicates} duplicate lead record${t.duplicates === 1 ? "" : "s"} of the same compan${t.duplicates === 1 ? "y" : "ies"} ${t.duplicates === 1 ? "is" : "are"} shown once.`] : []),
    ...(opts.total != null && opts.total > t.rows.length + t.duplicates + t.unnamed ? [`The workspace holds ${opts.total} lead records; only ${t.rows.length + t.duplicates + t.unnamed} were read here.`] : []),
  ];
  return [`Your held leads, in stored-fit order:`, "", ...rows, "", ...notes].join("\n");
}

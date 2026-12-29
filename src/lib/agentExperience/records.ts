// WHAT THE WORKSPACE'S OWN RECORDS SAY, FOR THE SPECIALIST PAGES AND CARDS.
//
// One reading of rows the app already loads. `null` always means not known (still loading, could not be read, or
// never written), never zero. Pure: no React, no network, no `@/` value imports.
import { BRIEF_CURRENT_HOURS, signalDays, type SignalLike } from '../dashboard/premiumDashboardModel.ts';

export interface AgentRecords {
  found: number | null;
  qualified: number | null;
  /** companies with a buyer whose role a source confirms */
  buyerReady: number | null;
  approvals: number | null;
  brief: { current: boolean; /** each priority's confidence, in ORION's order, as a share */ ranks: number[]; top: string | null } | null;
  signals: { total: number; capped: boolean; verified: number; latest: string | null; week: { count: number; verified: number; known: boolean; partial: boolean }[] } | null;
  drafts: { /** each draft's length as a share of the longest shown */ lines: number[]; latest: string | null } | null;
}

export const NO_RECORDS: Readonly<AgentRecords> = Object.freeze({ found: null, qualified: null, buyerReady: null, approvals: null, brief: null, signals: null, drafts: null });

interface PriorityLike { title?: string | null; confidence?: string | null }
export type SignalRow = SignalLike & { title?: string | null };
export interface DraftLike { status?: string | null; title?: string | null; body?: string | null }

const CONFIDENCE: Readonly<Record<string, number>> = { high: 1, medium: 0.68, low: 0.4 };

export function briefRecord(brief: { generated_at?: string | null; priorities?: readonly PriorityLike[] | null } | null | undefined, now: number): AgentRecords['brief'] {
  const ps = brief?.priorities ?? [];
  if (!ps.length) return null;
  const at = Date.parse(brief?.generated_at ?? '');
  return {
    current: Number.isFinite(at) && now - at < BRIEF_CURRENT_HOURS * 3_600_000,
    ranks: ps.slice(0, 4).map((p) => CONFIDENCE[p.confidence ?? ''] ?? CONFIDENCE.low),
    top: ps[0].title?.trim() || null,
  };
}

/** `rows` newest first, as the feed returns them; `cap` is the read's limit. */
export function signalRecord(rows: readonly SignalRow[] | null, now: number, cap: number): AgentRecords['signals'] {
  if (!rows) return null;
  const capped = rows.length >= cap;
  const sure = rows.filter((r) => r.verified);
  return {
    total: rows.length, capped, verified: sure.length, latest: sure.find((r) => r.title?.trim())?.title?.trim() ?? null,
    week: signalDays(rows, now, 7, capped).map((d) => ({ count: d.count, verified: d.verified, known: d.coverage !== 'none', partial: d.coverage === 'partial' })),
  };
}

/** Unapproved posts and comments that have text, newest first. A row whose generation never finished is not a draft to review. */
export function draftRecord(rows: readonly DraftLike[] | null | undefined): AgentRecords['drafts'] {
  if (!rows) return null;
  const open = rows.filter((r) => r.status === 'draft' && r.body?.trim());
  const shown = open.map((r) => r.body!.trim().length);
  const longest = Math.max(1, ...shown.slice(0, 5));
  // "write it again" acts on the newest item, so it is offered only while that one is still a draft
  const newest = open[0] && open[0] === rows[0] ? open[0] : null;
  return { lines: shown.map((n) => Math.min(1, n / longest)), latest: newest ? newest.title?.trim() || newest.body!.trim().split('\n')[0] : null };
}

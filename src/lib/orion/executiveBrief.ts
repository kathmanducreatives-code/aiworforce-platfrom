// ORION — Executive Intelligence: the browser side of the executive brief.
//
// The brief is built server-side by `daily-brief` and stored in
// `saved_outputs` (type `executive_brief`, structured brief in `raw`). This
// module reads that history (RLS: members read their workspace's rows), asks
// for a new brief, and turns a stored row into something safe to render.
//
// Nothing here trusts the stored JSON's shape: `parseExecutiveBrief` rebuilds
// every field it uses and drops evidence whose route is not an in-app path, so
// a malformed or tampered row renders as less, never as a broken page or an
// off-site link.

import type {
  BriefEntry, Confidence, EvidenceRef, ExecutiveBrief, Priority, Recommendation,
} from '../../../supabase/functions/_shared/executiveBrief.ts';

export type { BriefEntry, Confidence, EvidenceRef, ExecutiveBrief, Priority, Recommendation };

export const EXECUTIVE_BRIEF_TYPE = 'executive_brief';
export const BRIEF_HISTORY_LIMIT = 10;
/** A brief older than this is shown as history, not as today's picture. */
export const CURRENT_BRIEF_MAX_AGE_HOURS = 20;

export interface StoredBrief {
  id: string;
  created_at: string;
  brief: ExecutiveBrief;
}

type Row = Record<string, unknown>;

const obj = (v: unknown): Row => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Row) : {});
const str = (v: unknown, max = 600): string | null =>
  typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null;
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const conf = (v: unknown): Confidence => (v === 'high' || v === 'low' ? v : 'medium');

const KINDS = new Set(['signal', 'lead', 'content', 'approval', 'plan', 'task', 'brain']);

/** In-app path only: "/x…", never "//host" or a scheme. */
export function safeRoute(v: unknown, fallback = '/dashboard'): string {
  const r = str(v, 300);
  if (!r || !r.startsWith('/') || r.startsWith('//') || r.includes('\\')) return fallback;
  return r;
}

/** The public page a record cites, only as a plain http(s) address. */
export function safeSourceUrl(v: unknown): string | null {
  const u = str(v, 1000);
  return u && /^https?:\/\/[^\s/]+/i.test(u) ? u : null;
}

function parseEvidence(v: unknown): EvidenceRef[] {
  const out: EvidenceRef[] = [];
  for (const x of arr(v)) {
    const e = obj(x);
    const id = str(e.id, 120);
    const kind = str(e.kind, 20);
    if (!id || !kind || !KINDS.has(kind)) continue;
    out.push({
      kind: kind as EvidenceRef['kind'],
      table: str(e.table, 60) ?? kind,
      id,
      title: str(e.title, 160) ?? 'Source',
      occurred_at: str(e.occurred_at, 40),
      route: safeRoute(e.route),
      ...(safeSourceUrl(e.source_url) ? { source_url: safeSourceUrl(e.source_url) } : {}),
    });
  }
  return out;
}

function parseEntries(v: unknown): BriefEntry[] {
  return arr(v).map((x) => {
    const e = obj(x);
    return {
      id: str(e.id, 160) ?? '',
      title: str(e.title, 200) ?? '',
      detail: str(e.detail, 300),
      confidence: conf(e.confidence),
      evidence: parseEvidence(e.evidence),
    };
  }).filter((e) => e.id && e.title && e.evidence.length > 0);
}

/** Rebuild a brief from stored JSON. Returns null when it is not an Orion brief. */
export function parseExecutiveBrief(raw: unknown): ExecutiveBrief | null {
  const b = obj(raw);
  if (b.version !== 'orion-brief-v1') return null;
  const generated = str(b.generated_at, 40);
  if (!generated || Number.isNaN(Date.parse(generated))) return null;

  const priorities: Priority[] = arr(b.priorities).map((x, i) => {
    const p = obj(x);
    const action = obj(p.action);
    return {
      id: str(p.id, 10) ?? `P${i + 1}`,
      rank: i + 1,
      category: (str(p.category, 20) ?? 'decision') as Priority['category'],
      title: str(p.title, 200) ?? '',
      why: str(p.why, 400) ?? '',
      action: { label: str(action.label, 60) ?? 'Open', route: safeRoute(action.route) },
      confidence: conf(p.confidence),
      evidence: parseEvidence(p.evidence),
    };
  }).filter((p) => p.title && p.evidence.length > 0).slice(0, 3);

  const recommended_actions: Recommendation[] = arr(b.recommended_actions).map((x) => {
    const r = obj(x);
    return {
      id: str(r.id, 160) ?? '',
      action: str(r.action, 200) ?? '',
      why: str(r.why, 400) ?? '',
      route: safeRoute(r.route),
      confidence: conf(r.confidence),
      evidence: parseEvidence(r.evidence),
    };
  }).filter((r) => r.id && r.action && r.evidence.length > 0).slice(0, 5);

  const counts = obj(b.counts);
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);
  const confidence = obj(b.confidence);
  const brain = obj(b.brain);
  const synthesis = obj(b.synthesis);

  return {
    version: 'orion-brief-v1',
    agent: 'orion',
    workspace_id: str(b.workspace_id, 60) ?? '',
    generated_at: generated,
    window_days: num(b.window_days) || 7,
    summary: str(b.summary, 600) ?? '',
    priorities,
    opportunities: parseEntries(b.opportunities).slice(0, 5),
    market_changes: parseEntries(b.market_changes).slice(0, 5),
    pending_decisions: parseEntries(b.pending_decisions).slice(0, 10),
    recommended_actions,
    sources: parseEvidence(b.sources),
    counts: {
      signals: num(counts.signals), leads: num(counts.leads), content: num(counts.content),
      approvals: num(counts.approvals), plans_in_flight: num(counts.plans_in_flight), failed_work: num(counts.failed_work),
    },
    confidence: {
      overall: conf(confidence.overall),
      notes: arr(confidence.notes).map((n) => str(n, 300)).filter((n): n is string => !!n).slice(0, 5),
    },
    brain: {
      // `daily-brief` stores the version stamp of the Brain it ranked against in place of these fields
      // (brain_status: ready | incomplete | missing | unavailable), so either shape says whether it was used.
      used: brain.used === true || brain.brain_status === 'ready',
      company: str(brain.company, 120),
      missing: arr(brain.missing).map((m) => str(m, 60)).filter((m): m is string => !!m),
    },
    synthesis: {
      mode: synthesis.mode === 'model' ? 'model' : 'deterministic',
      model: str(synthesis.model, 80),
      rejected_reason: str(synthesis.rejected_reason, 80),
    },
  };
}

/** Stored rows → briefs, newest first, foreign or malformed rows dropped. */
export function parseBriefHistory(rows: unknown, workspaceId: string): StoredBrief[] {
  const out: StoredBrief[] = [];
  for (const x of arr(rows)) {
    const r = obj(x);
    const id = str(r.id, 60);
    if (!id || r.type !== EXECUTIVE_BRIEF_TYPE) continue;
    if (r.workspace_id !== undefined && r.workspace_id !== workspaceId) continue;
    const brief = parseExecutiveBrief(r.raw);
    if (!brief) continue;
    if (brief.workspace_id && brief.workspace_id !== workspaceId) continue;
    out.push({ id, created_at: str(r.created_at, 40) ?? brief.generated_at, brief });
  }
  return out.sort((a, b) => (a.brief.generated_at < b.brief.generated_at ? 1 : -1));
}

export type Freshness = { current: boolean; label: string };

/** Is this today's picture, or history? */
export function briefFreshness(generatedAt: string, now: Date = new Date()): Freshness {
  const t = Date.parse(generatedAt);
  if (Number.isNaN(t)) return { current: false, label: 'Unknown time' };
  const hours = (now.getTime() - t) / 3_600_000;
  const when = new Date(t);
  const time = when.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (hours < 1) return { current: true, label: `Generated ${Math.max(1, Math.round(hours * 60))} min ago` };
  if (hours < CURRENT_BRIEF_MAX_AGE_HOURS) return { current: true, label: `Generated today, ${time}` };
  const day = when.toLocaleDateString([], { month: 'short', day: 'numeric' });
  return { current: false, label: `From ${day}, ${time} — may be out of date` };
}

export const CONFIDENCE_LABEL: Record<Confidence, string> = {
  high: 'High confidence', medium: 'Medium confidence', low: 'Low confidence',
};

// ── data access (thin; the panel's hooks call these) ────────────────────────

interface HistoryQuery {
  select(columns: string): HistoryQuery;
  eq(column: string, value: string): HistoryQuery;
  order(column: string, opts: { ascending: boolean }): HistoryQuery;
  limit(n: number): PromiseLike<{ data: unknown; error: unknown }>;
}
type SupabaseLike = { from(table: string): HistoryQuery };
type Invoke = (name: string, body: unknown) => Promise<{ data: unknown; error: unknown }>;

export async function fetchBriefHistory(db: SupabaseLike, workspaceId: string): Promise<StoredBrief[]> {
  const { data, error } = await db.from('saved_outputs')
    .select('id, workspace_id, type, created_at, raw')
    .eq('workspace_id', workspaceId)
    .eq('type', EXECUTIVE_BRIEF_TYPE)
    .order('created_at', { ascending: false })
    .limit(BRIEF_HISTORY_LIMIT);
  if (error) throw new Error((error as { message?: string }).message ?? 'Could not load briefs');
  return parseBriefHistory(data, workspaceId);
}

export async function requestExecutiveBrief(invoke: Invoke, workspaceId: string): Promise<ExecutiveBrief> {
  const { data, error } = await invoke('daily-brief', { workspace_id: workspaceId, surface: 'dashboard' });
  if (error) throw await briefRequestError(error);
  const brief = parseExecutiveBrief(obj(data).brief);
  if (!brief) throw new BriefRequestError('failed', 'Orion returned an unreadable brief');
  return brief;
}

// ── why a brief was not made ────────────────────────────────────────────────

/** `access` and `limit` are existing controls saying no; `failed` is everything else. */
export type BriefFailure = 'access' | 'limit' | 'failed';
export class BriefRequestError extends Error {
  constructor(readonly kind: BriefFailure, message: string) { super(message); this.name = 'BriefRequestError'; }
}

async function briefRequestError(error: unknown): Promise<BriefRequestError> {
  const message = (error as { message?: string }).message ?? 'Orion could not build the brief';
  const ctx = (error as { context?: unknown }).context;
  const status = ctx instanceof Response ? ctx.status : null;
  let detail = message;
  if (ctx instanceof Response) { try { detail = str(obj(await ctx.clone().json()).error) ?? message; } catch { /* no readable body */ } }
  return new BriefRequestError(status === 401 || status === 403 ? 'access' : status === 402 || status === 429 ? 'limit' : 'failed', detail);
}

export const BRIEF_FAILURE_TEXT: Record<BriefFailure, { title: string; body: string }> = {
  access: { title: 'You cannot generate a brief here', body: 'Your sign-in does not allow it for this workspace. Sign in again, or ask a workspace owner.' },
  limit: { title: 'The workspace spending limit stopped this brief', body: 'Nothing was generated. The limit is unchanged; try again when it resets, or ask a workspace owner.' },
  failed: { title: 'Orion could not generate the brief', body: 'Nothing in your workspace changed. You can try again.' },
};

// ── what a stored brief says about itself ───────────────────────────────────

/** Nothing recorded to brief on. That is a lack of records, never a finding that nothing matters. */
export function isThinBrief(b: ExecutiveBrief): boolean {
  const c = b.counts;
  return c.signals + c.leads + c.content + c.approvals + c.failed_work === 0;
}

/**
 * How the words were written. Ranking is always rule-based. `daily-brief` skips the AI wording of a brief that
 * has priorities only when the workspace's model spending is not authorised; a failed or refused wording
 * carries a `rejected_reason`.
 */
export function wordingNote(b: ExecutiveBrief): string {
  if (b.synthesis.mode === 'model') return 'Ranked by rules from your records; the wording was refined by AI and checked against them.';
  if (b.synthesis.rejected_reason) return 'Written directly from your records. The AI wording was not usable, so it was left out.';
  if (b.priorities.length) return 'Written directly from your records. AI wording was skipped because workspace model spending was not available.';
  return 'Written directly from your records.';
}

const SOURCE_NAME: Record<string, string> = {
  signal_events: 'signals', lead_candidates: 'leads', content_item: 'drafts', approvals: 'approvals', task_plans: 'workflows', tasks: 'workflow steps', company_brain: 'Company Brain',
};
/** What this brief could not read, in the app's words. Null when it read everything. */
export function unreadNote(b: ExecutiveBrief): string | null {
  const names = b.confidence.notes.flatMap((n) => /^Could not read:?\s*([^.]+)/.exec(n)?.[1].split(/,\s*/) ?? []).map((n) => SOURCE_NAME[n.trim()] ?? n.trim().replace(/_/g, ' '));
  return names.length ? `Orion could not read ${[...new Set(names)].join(', ')} for this brief, so those parts may be incomplete.` : null;
}

export interface BriefLine { id: string; title: string; detail: string | null; evidence: EvidenceRef[] }
export interface BriefSections { developments: BriefLine[]; opportunities: BriefLine[]; risks: BriefLine[]; decisions: BriefLine[] }

/** The brief's own entries under the headings the page uses. Nothing is re-ranked or added. */
export function briefSections(b: ExecutiveBrief): BriefSections {
  const line = (e: BriefEntry): BriefLine => ({ id: e.id, title: e.title, detail: e.detail, evidence: e.evidence });
  return {
    developments: b.market_changes.map(line),
    opportunities: b.opportunities.map(line),
    risks: b.priorities.filter((p) => p.category === 'risk' || p.category === 'setup').map((p) => ({ id: p.id, title: p.title, detail: p.why, evidence: p.evidence })),
    decisions: b.pending_decisions.map(line),
  };
}

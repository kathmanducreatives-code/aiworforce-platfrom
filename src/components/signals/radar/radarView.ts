// Pure presentation helpers for the Signals page (Midnight Emerald redesign). Display only: nothing
// here changes what is stored, counted or filtered.

import type { MonitoringPlanRow } from '@/hooks/useMonitoringPlans';

export type Tone = 'positive' | 'attention' | 'negative' | 'info' | 'neutral' | 'muted';
export const toneClass = (t: Tone) => (t === 'positive' ? 'pos' : t === 'attention' ? 'attn' : t === 'negative' ? 'neg' : t === 'info' ? 'info' : '');

/** "Kestrel Fabrication opens a plant" with company "Kestrel Fabrication" → "Opens a plant".
 *  Only when the title starts with the exact company name followed by a space or ':' — otherwise the
 *  saved title is shown as it is. */
export function headlineWithoutCompany(title: string, company: string | null): string {
  if (!company) return title;
  const t = title.trim();
  const c = company.trim();
  if (c.length < 2 || t.length <= c.length + 3) return title;
  if (t.slice(0, c.length).toLowerCase() !== c.toLowerCase()) return title;
  const rest = t.slice(c.length).replace(/^\s*[:\-–—]\s*/, ' ').trimStart();
  if (!/^[\p{L}\p{N}$]/u.test(rest)) return title;
  return rest.charAt(0).toUpperCase() + rest.slice(1);
}

/** One letter for the neutral company mark — never a logo we do not have. */
export const companyInitial = (company: string | null) => (company?.trim().match(/[\p{L}\p{N}]/u)?.[0] ?? '·').toUpperCase();

export function fmtDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric', timeZone: iso.length === 10 ? 'UTC' : undefined });
}
export function fmtDateTime(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}

/** How the event date was established, in words (signal_events.occurred_at_basis). */
export function dateBasisText(basis: string | null | undefined): string | null {
  if (!basis) return null;
  const m: Record<string, string> = {
    source_reported: 'reported by the source', published: 'publication date', announced: 'announcement date',
    inferred: 'inferred, not stated', unknown: 'not stated in the source',
  };
  return m[basis] ?? basis.replace(/_/g, ' ');
}

export const usd = (n: number) => `$${n > 0 && n < 0.01 ? n.toFixed(4) : n.toFixed(2)}`;

// ── scan runs ─────────────────────────────────────────────
export function runStatus(status: string): { label: string; tone: Tone } {
  switch (status) {
    case 'ok': case 'completed': case 'succeeded': return { label: 'Completed', tone: 'positive' };
    case 'partial': return { label: 'Partial results', tone: 'attention' };
    case 'empty': return { label: 'No results', tone: 'muted' };
    case 'failed': case 'error': return { label: 'Failed', tone: 'negative' };
    case 'budget_exhausted': return { label: 'Stopped at cost limit', tone: 'attention' };
    case 'degraded': return { label: 'Stopped after failures', tone: 'negative' };
    case 'cancelled': return { label: 'Cancelled', tone: 'muted' };
    case 'running': case 'started': return { label: 'Running', tone: 'info' };
    default: return { label: status.replace(/_/g, ' '), tone: 'neutral' };
  }
}
export function runSubject(subjectKey: string): string {
  return subjectKey.replace(/^market:/, 'ICP · ').replace(/^plan:/, '').replace(/^company:/, '');
}
export const runTrigger = (t: string) => (t === 'schedule' ? 'Scheduled' : t === 'run_once' || t === 'manual' ? 'Run once' : t.replace(/_/g, ' '));

// ── monitoring plans ──────────────────────────────────────
export const PLAN_GROUPS: Array<{ id: string; title: string; statuses: MonitoringPlanRow['status'][]; tone: Tone }> = [
  { id: 'awaiting', title: 'Awaiting approval', statuses: ['draft'], tone: 'attention' },
  { id: 'attention', title: 'Stopped after failures', statuses: ['degraded'], tone: 'negative' },
  { id: 'active', title: 'Active', statuses: ['active'], tone: 'positive' },
  { id: 'approved', title: 'Approved', statuses: ['approved'], tone: 'info' },
  { id: 'paused', title: 'Paused', statuses: ['paused'], tone: 'muted' },
  { id: 'cancelled', title: 'Cancelled', statuses: ['cancelled'], tone: 'muted' },
];
export function planStatus(s: MonitoringPlanRow['status']): { label: string; tone: Tone } {
  const m: Record<string, { label: string; tone: Tone }> = {
    draft: { label: 'Awaiting approval', tone: 'attention' }, approved: { label: 'Approved', tone: 'info' }, active: { label: 'Active', tone: 'positive' },
    paused: { label: 'Paused', tone: 'muted' }, degraded: { label: 'Stopped after failures', tone: 'negative' }, cancelled: { label: 'Cancelled', tone: 'muted' },
    rejected: { label: 'Rejected', tone: 'muted' },
  };
  return m[s] ?? { label: s, tone: 'neutral' };
}
export const frequencyText = (f: MonitoringPlanRow['frequency']) => (f === 'once' ? 'One-time scan' : f === 'daily' ? 'Daily' : 'Weekly');

export interface PlanUsage {
  max_credits_per_scan?: number; max_credits_per_week?: number; max_searches_per_scan?: number; max_source_reads_per_scan?: number;
  max_provider_usd_per_scan?: number; max_model_usd_per_scan?: number; scans_per_week?: number; fixture_mode?: boolean;
}
export const planUsage = (p: MonitoringPlanRow) => (p.estimated_usage ?? {}) as PlanUsage;
export function planIsFixture(p: MonitoringPlanRow): boolean {
  return planUsage(p).fixture_mode === true || (p.sources ?? []).some((x) => /fixture/i.test(String(x)));
}
/** "Up to 6 credits per scan" (+ ", 6 per week" when recurring) — as stored, never computed. */
export function planCostText(p: MonitoringPlanRow): string | null {
  const u = planUsage(p);
  if (planIsFixture(p)) return '0 credits · fixture';
  if (u.max_credits_per_scan == null) return null;
  return p.frequency !== 'once' ? `≤ ${u.max_credits_per_scan}/scan · ${u.max_credits_per_week ?? '?'}/wk` : `≤ ${u.max_credits_per_scan} credits`;
}
export function planScope(p: MonitoringPlanRow): { label: string; industries: string[]; locations: string[]; size: string | null; identifier: string | null } {
  const t = (p.target ?? {}) as { label?: string; industries?: string[]; locations?: string[]; company_size?: { min?: number | null; max?: number | null }; identifier?: string };
  const s = t.company_size;
  const size = s && (s.min != null || s.max != null) ? `${s.min ?? '?'}–${s.max ?? '?'} employees` : null;
  return { label: t.label ?? p.title, industries: t.industries ?? [], locations: t.locations ?? [], size, identifier: t.identifier ?? null };
}
/** Plans that share a title with another plan (never merged; just said, so each stays reviewable). */
export function sameTitleCounts(plans: readonly MonitoringPlanRow[]): Record<string, number> {
  const n: Record<string, number> = {};
  for (const p of plans) n[p.title] = (n[p.title] ?? 0) + 1;
  return n;
}

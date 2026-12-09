// LISA · REAL-WORLD ENGINE · VIEW MODEL (2026-12-01). PURE: every string the Signals page shows about
// sources, verification, qualification, cost, schedule and provider readiness. No fetches here.
//
//   * Confidence (is the event true?), market relevance (does the event matter to your market?) and
//     prospect fit (is the company a prospect? — pending until qualified) are different questions and
//     are labelled as such; qualification gaps (size unknown…) are stated, not hidden.
//   * Every source is shown with its CLASS: official announcement, independent reporting, syndicated
//     copy (never counted as independent), structured provider data, synthetic fixture.
//   * A feed made only of fixture rows says so: "Test fixture — no verified real market events".
//   * Cost keeps provider credits and USD apart; an unknown USD figure is "unknown", never $0.
import type { FeedSignal } from '@/lib/signalFeedModel';
import { SOURCE_CLASS_LABEL, sourceClass, type SourceClass } from '../../supabase/functions/_shared/lisa/sourceQuality';

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
const rawOf = (s: FeedSignal) => ((s as unknown as { raw?: Record<string, unknown> }).raw ?? {}) as Record<string, unknown>;
const lisaOf = (s: FeedSignal) => ((rawOf(s).lisa ?? null) as Record<string, unknown> | null);

export function isFixtureSignal(s: FeedSignal): boolean {
  return (s.source ?? '').toLowerCase() === 'fixture' || /\.example\.test\b/.test(s.source_url ?? '');
}

export interface SourceRow { url: string | null; host: string; cls: SourceClass; label: string; independent: boolean }

const RANK: Record<string, number> = {
  official_announcement: 0, independent_reporting: 1, provider_structured_data: 2, job_board_posting: 3,
  syndicated_copy: 4, other: 5, synthetic_fixture: 6,
};

/** Every source of one event, with its class. Order: official first, then independent, then the rest. */
export function evidenceSources(s: FeedSignal): SourceRow[] {
  const fixture = isFixtureSignal(s);
  const lisa = lisaOf(s);
  const ev = Array.isArray(lisa?.evidence) ? (lisa!.evidence as Array<Record<string, unknown>>) : [];
  const rows = ev.map((e) => {
    const url = str(e.url);
    let host = str(e.domain) ?? '';
    if (!host && url) { try { host = new URL(url).hostname.replace(/^www\./, ''); } catch { host = url; } }
    const cls = sourceClass(String(e.source_type ?? 'other'), fixture);
    return { url, host: host || 'source', cls, label: SOURCE_CLASS_LABEL[cls], independent: cls === 'independent_reporting' };
  });
  return rows.sort((a, b) => (RANK[a.cls] ?? 9) - (RANK[b.cls] ?? 9));
}

/** Why the event has the verification level it has, in one sentence. */
export function verificationExplanation(s: FeedSignal): string | null {
  const v = (lisaOf(s)?.verification ?? null) as { level?: string; independent_sources?: number; contradictions?: string[] } | null;
  if (!v?.level) return null;
  if (isFixtureSignal(s)) return 'Synthetic test fixture: no real source was checked.';
  const n = Number(v.independent_sources ?? 0);
  const synd = evidenceSources(s).filter((x) => x.cls === 'syndicated_copy').length;
  const tail = synd ? ` ${synd} syndicated cop${synd === 1 ? 'y was' : 'ies were'} not counted.` : '';
  switch (v.level) {
    case 'corroborated': return `Confirmed by ${n} independent publishers.${tail}`;
    case 'self_reported': return `Stated by the company itself (its site or a wire release)${n ? ` and ${n} independent publisher${n === 1 ? '' : 's'}` : ''}; no further independent confirmation.${tail}`;
    case 'provider_structured': return 'A live job posting returned by a structured data provider; nothing beyond the vacancy is claimed.';
    case 'single_source': return `Only one independent source so far — treat as unconfirmed.${tail}`;
    case 'contradicted': return `Sources disagree: ${(v.contradictions ?? []).join('; ') || 'see evidence'}.`;
    default: return null;
  }
}

// ── V2.2 · prospect fit and timing, kept apart from market relevance ─────────────────────────
type Assessment = { prospect_status?: string; icp_fit?: { status?: string; mismatches?: string[]; gaps?: string[] }; timing?: { status?: string; explanation?: string } };
const assessmentOf = (s: FeedSignal) => ((lisaOf(s) ?? {}).assessment ?? null) as Assessment | null;

/** The prospect chip. Pending is NEVER shown as a fit: LISA does not know the buyer. */
export function prospectView(s: FeedSignal): { label: string; tone: 'mismatch' | 'pending' | 'qualified'; detail: string | null } | null {
  const a = assessmentOf(s);
  if (!a?.prospect_status) return null;
  if (a.prospect_status === 'not_a_prospect') return { label: 'Not a prospect', tone: 'mismatch', detail: (a.icp_fit?.mismatches ?? []).join('; ') || null };
  if (a.prospect_status === 'qualified') return { label: 'Qualified prospect', tone: 'qualified', detail: null };
  return { label: 'Prospect fit: pending', tone: 'pending', detail: (a.icp_fit?.gaps ?? []).slice(0, 3).join('; ') || null };
}

const TIMING_LABEL: Record<string, string> = {
  in_window: 'In requested window', before_window: 'Older announcement (outside window)',
  date_unconfirmed: 'Date not confirmed', date_unknown: 'Date unknown',
};
/** The timing chip against the scan's requested window; null when no window was requested. */
export function timingView(s: FeedSignal): { label: string; inWindow: boolean; detail: string | null } | null {
  const t = assessmentOf(s)?.timing;
  if (!t?.status || t.status === 'no_window') return null;
  return { label: TIMING_LABEL[t.status] ?? t.status.replace(/_/g, ' '), inWindow: t.status === 'in_window', detail: str(t.explanation) };
}

/** Qualification gaps: relevant signals are kept even when these are unknown. */
export function qualificationGaps(s: FeedSignal): string[] {
  const a = assessmentOf(s);
  // V2.2: the assessment's own gaps (grounded in the read source) replace the generic list.
  if (a?.icp_fit?.gaps?.length) return a.icp_fit.gaps.slice(0, 6);
  const raw = rawOf(s);
  const lisa = lisaOf(s) ?? {};
  const company = (lisa.company ?? {}) as Record<string, unknown>;
  const gaps: string[] = [];
  if (company.employee_count == null && raw.employee_count == null) gaps.push('employee count unknown');
  if (!str(company.industry) && !str(raw.industry)) gaps.push('industry not confirmed');
  if (!str(lisa.company_domain) && !str(company.domain) && !str(raw.company_domain)) gaps.push('company website not confirmed');
  return gaps;
}

export interface FeedSummary { fixtureOnly: boolean; fixtures: number; real: number; text: string | null }
export function feedSummary(signals: readonly FeedSignal[]): FeedSummary {
  const fixtures = signals.filter(isFixtureSignal).length;
  const real = signals.length - fixtures;
  const fixtureOnly = signals.length > 0 && real === 0;
  return {
    fixtureOnly, fixtures, real,
    text: fixtureOnly ? 'Test fixture — no verified real market events. Every signal below is synthetic data for testing.'
      : fixtures ? `${fixtures} of ${signals.length} signals are test fixtures (marked), not market evidence.` : null,
  };
}

export interface PlanScheduleRow {
  status: string; frequency: string; next_run_at?: string | null; last_run_at?: string | null;
  last_success_at?: string | null; last_failure_at?: string | null; consecutive_failures?: number | null; last_error?: string | null;
}
const when = (iso: string | null | undefined) => {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
};

/** One line on where a recurring plan stands. Null for a one-time plan. */
export function planScheduleLine(p: PlanScheduleRow, scheduleEnabled: boolean | null): string | null {
  if (p.status === 'cancelled') return 'Cancelled — this plan will not run again.';
  if (p.status === 'degraded') {
    return `Stopped after ${p.consecutive_failures ?? 3} failed runs in a row${p.last_error ? ` (last: ${p.last_error})` : ''}. Nothing runs until someone resumes it.`;
  }
  if (p.frequency === 'once') return null;
  const parts: string[] = [];
  if (p.status === 'active') {
    parts.push(scheduleEnabled ? `Next run: ${when(p.next_run_at) ?? 'not scheduled'}` : 'Scheduled runs are switched off on this project — nothing runs automatically');
  }
  if (p.status === 'paused') parts.push('Paused — no runs until resumed');
  if (p.last_success_at) parts.push(`Last success: ${when(p.last_success_at)}`);
  const f = p.consecutive_failures ?? 0;
  if (f > 0) parts.push(`${f} failed run${f === 1 ? '' : 's'} in a row (stops after 3)`);
  return parts.length ? parts.join(' · ') : null;
}

export interface RunCost { provider_requests?: number; firecrawl_credits?: number; job_results?: number; provider_usd?: number | null; model_usd?: number | null; pages_read?: number; scrape_credits?: number }
const usd = (n: number) => `$${n > 0 && n < 0.01 ? n.toFixed(4) : n.toFixed(2)}`;

/** Scan-history cost: requests, credits, job results, provider USD, model USD, cost per verified signal. */
export function scanCostLine(counts: Record<string, unknown> | null | undefined, credits: number, fixture: boolean): string {
  if (fixture) return '0 credits · synthetic fixture (no provider called)';
  const c = (counts?.cost ?? null) as RunCost | null;
  const verified = Number(counts?.verified ?? 0);
  if (!c) return `${credits} credits`;
  const parts = [`${c.provider_requests ?? 0} provider requests`, `${c.firecrawl_credits ?? 0} ${(c.scrape_credits ?? 0) > 0 ? 'Firecrawl' : 'search'} credits`];
  if ((c.pages_read ?? 0) > 0) parts.push(`${c.pages_read} source page${c.pages_read === 1 ? '' : 's'} read`);
  if ((c.job_results ?? 0) > 0) parts.push(`${c.job_results} job results`);
  parts.push(c.provider_usd == null ? 'provider cost unknown' : `${usd(c.provider_usd)} provider`);
  parts.push(`${usd(c.model_usd ?? 0)} model`);
  if (c.provider_usd != null && verified > 0) parts.push(`${usd(c.provider_usd / verified)} per verified signal`);
  return parts.join(' · ');
}

export interface ProviderStatus {
  mode?: string; emergency_stop?: boolean; schedule_enabled?: boolean;
  providers?: { search?: { state?: string; detail?: string }; jobs?: { state?: string; detail?: string } };
  caps?: { max_requests?: number; max_usd?: number | null };
}

/** Provider availability, stated truthfully (names only; never a key). */
export function providerLine(st: ProviderStatus | null): string {
  if (!st) return 'Provider status unavailable (the signal engine is not reachable or not enabled).';
  if (st.emergency_stop) return 'Emergency stop is on: no scan starts and nothing is charged.';
  if (st.mode === 'fixture') return 'Fixture mode: synthetic test data only — no provider is called and nothing is charged.';
  const word = (x: string) => (x === 'available' ? 'available' : x === 'missing_credentials' ? 'not configured' : x === 'disabled' ? 'off' : x);
  const s = word(st.providers?.search?.state ?? 'unknown');
  const j = word(st.providers?.jobs?.state ?? 'unknown');
  const caps = st.caps ? ` · per-run cap: ${st.caps.max_requests ?? '?'} requests${st.caps.max_usd != null ? `, ${usd(st.caps.max_usd)}` : ''}` : '';
  return `News & web search: ${s} · Job postings: ${j}${caps} · scheduled runs ${st.schedule_enabled ? 'ON' : 'off'}`;
}

/** "1 new signal · 1 already known (merged)" — new events kept apart from merged duplicates. */
export function runOutcomeText(c: Record<string, number> | undefined): string {
  const n = (k: string) => Number(c?.[k] ?? 0);
  const fresh = n('new'), merged = n('duplicate') + n('updated');
  if (!c || (c.new === undefined && c.duplicate === undefined && c.updated === undefined)) {
    const events = n('stored') || n('events');
    return `${events} signal${events === 1 ? '' : 's'} processed`;
  }
  if (fresh === 0 && merged === 0) return 'No signals found';
  return [fresh ? `${fresh} new signal${fresh === 1 ? '' : 's'}` : 'No new signals',
    merged ? `${merged} already known (merged, no duplicate created)` : null].filter(Boolean).join(' · ');
}

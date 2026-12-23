// Scan history: what each recorded run did, as a table. Success, partial results, no results and
// failure stay distinct, errors stay visible, and only values the run recorded are shown ("—" when
// it did not record one). Expanding a row shows the full cost breakdown.

import { Fragment, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { scanCostLine, type RunCost } from '@/lib/lisaRealView';
import { isFixtureRun, type ScanRun } from './useRadarOps';
import { fmtDateTime, runStatus, runSubject, runTrigger, toneClass, usd } from './radarView';

interface Props { runs: ScanRun[] | null; fixtureMode: boolean }

const num = (x: unknown) => (typeof x === 'number' ? x : null);

export default function ScanHistoryView({ runs, fixtureMode }: Props) {
  const [open, setOpen] = useState<string | null>(null);
  if (runs === null) {
    return <div className="rd-surface rd-empty rd-section"><h3>Scan history is unavailable</h3><p>The scan record could not be read on this project.</p></div>;
  }
  if (!runs.length) {
    return <div className="rd-surface rd-empty rd-section" data-testid="scan-history"><h3>No scans recorded yet</h3><p>Runs appear here after an approved plan is run once, a recurring plan runs on schedule, or a radar scan finishes.</p></div>;
  }
  return (
    <div className="rd-section rd-surface rd-table-wrap" data-testid="scan-history">
      <table className="rd-table">
        <thead><tr>
          <th>Started</th><th>Plan / ICP</th><th>Status</th><th className="rd-num">Events</th><th className="rd-num">Verified</th>
          <th className="rd-num">Credits</th><th className="rd-num rd-hide-sm">Provider cost</th><th aria-label="Details" />
        </tr></thead>
        <tbody>
          {runs.map((r) => {
            const st = runStatus(r.status);
            const c = (r.counts?.cost ?? null) as RunCost | null;
            const fixture = isFixtureRun(r, fixtureMode);
            const events = num(r.counts?.events) ?? num(r.counts?.stored);
            const verified = num(r.counts?.verified);
            const isOpen = open === r.run_key;
            return (
              <Fragment key={r.run_key}>
                <tr data-clickable="true" data-selected={isOpen || undefined} onClick={() => setOpen(isOpen ? null : r.run_key)}>
                  <td className="whitespace-nowrap"><span className="rd-strong">{fmtDateTime(r.started_at)}</span><span className="rd-sub">{runTrigger(r.trigger)}</span></td>
                  <td className="min-w-[200px]">{runSubject(r.subject_key)}{r.error && <span className="rd-sub rd-sub--neg">{r.error.replace(/_/g, ' ')}</span>}</td>
                  <td className="whitespace-nowrap"><span className={`rd-status rd-status--${toneClass(st.tone)}`}><span className={`rd-dot rd-dot--${toneClass(st.tone)}`} />{st.label}</span></td>
                  <td className="rd-num">{events ?? '—'}</td>
                  <td className="rd-num">{verified ?? '—'}</td>
                  <td className="rd-num" data-testid="scan-cost">{fixture ? '0 · fixture' : r.credits}</td>
                  <td className="rd-num rd-hide-sm">{fixture ? '—' : c ? (c.provider_usd == null ? 'unknown' : usd(c.provider_usd)) : '—'}</td>
                  <td className="w-[1%]">
                    <button type="button" className="rd-iconbtn" aria-expanded={isOpen} aria-label={`${isOpen ? 'Hide' : 'Show'} details for the run started ${fmtDateTime(r.started_at)}`}
                      onClick={(e) => { e.stopPropagation(); setOpen(isOpen ? null : r.run_key); }}>
                      <ChevronDown className={isOpen ? 'rotate-180 transition-transform' : 'transition-transform'} />
                    </button>
                  </td>
                </tr>
                {isOpen && (
                  <tr className="rd-expand"><td colSpan={8}>
                    <dl className="rd-kv">
                      <div><dt>New signals</dt><dd>{num(r.counts?.new) ?? '—'}</dd></div>
                      <div><dt>Duplicates merged</dt><dd>{num(r.counts?.duplicate) ?? '—'}</dd></div>
                      <div><dt>Stored</dt><dd>{num(r.counts?.stored) ?? '—'}</dd></div>
                      <div><dt>Provider requests</dt><dd>{c?.provider_requests ?? '—'}</dd></div>
                      <div><dt>Search credits</dt><dd>{c?.firecrawl_credits ?? '—'}</dd></div>
                      <div><dt>Source pages read</dt><dd>{c?.pages_read ?? '—'}</dd></div>
                      {c?.job_results != null && <div><dt>Job results</dt><dd>{c.job_results}</dd></div>}
                      <div><dt>Provider cost</dt><dd>{c ? (c.provider_usd == null ? 'Unknown' : usd(c.provider_usd)) : '—'}</dd></div>
                      <div><dt>Model cost</dt><dd>{c ? usd(c.model_usd ?? 0) : '—'}</dd></div>
                      <div><dt>Cost per verified signal</dt><dd>{c?.provider_usd != null && (verified ?? 0) > 0 ? usd(c.provider_usd / (verified as number)) : '—'}</dd></div>
                      <div><dt>Finished</dt><dd>{fmtDateTime(r.finished_at) ?? 'Not recorded'}</dd></div>
                      {r.error && <div><dt>Error</dt><dd className="text-[rgb(232_158_148)]">{r.error}</dd></div>}
                    </dl>
                    <p className="mt-2 text-[12px] text-[var(--ag-fg-3)]">{scanCostLine(r.counts, r.credits, fixture)}</p>
                  </td></tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

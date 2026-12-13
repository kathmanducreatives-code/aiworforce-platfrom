// TodaysSignalBrief — single featured card summarising today's radar output.
// Empty state shows one Run-radar-scan CTA; populated state shows one Review CTA.

import { Radar, ChevronRight, Loader2 } from 'lucide-react';
import type { RadarBrief } from '@/lib/radarBrief';

interface Props {
  brief: RadarBrief;
  scanning: boolean;
  onRunScan: () => void;
  onReview: () => void;
  accentHex: string;
  /** The Signals agent's display name (LISA). */
  agentName: string;
  /** Active monitoring plans; null when plans are not enabled on this project. */
  activeMonitoring: number | null;
  /** Synthetic fixture rows on the page — excluded from the brief, said so. */
  fixtureCount?: number;
}

export default function TodaysSignalBrief({ brief, scanning, onRunScan, onReview, accentHex, agentName, activeMonitoring, fixtureCount = 0 }: Props) {
  // Never claim monitoring that is not happening: only an ACTIVE plan is monitoring.
  const monitoringLine = activeMonitoring && activeMonitoring > 0
    ? `${agentName} is monitoring ${activeMonitoring} active ${activeMonitoring === 1 ? 'plan' : 'plans'}.`
    : 'Monitoring is not active — results appear when an approved plan is run once, or a recurring plan is activated.';
  return (
    <section
      aria-label="Today's signal brief"
      className="mb-5 overflow-hidden rounded-xl border bg-card/30 p-4"
      style={{ borderColor: `${accentHex}26` }}
    >
      <header className="mb-2 flex items-center justify-between">
        <p
          className="text-[10.5px] font-semibold uppercase tracking-[0.22em]"
          style={{ color: `${accentHex}CC` }}
        >
          Today's signal brief
        </p>
        <Radar className="h-3.5 w-3.5" style={{ color: `${accentHex}99` }} />
      </header>

      {brief.isEmpty ? (
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-[16px] font-semibold text-foreground">No verified signals yet</h3>
            <p className="mt-1 max-w-[64ch] text-[13.5px] text-muted-foreground">
              {agentName} has no verified signals recorded for your ICP yet. Run a radar scan, or ask {agentName} which signals to watch.
            </p>
            {fixtureCount > 0 && (
              <p className="mt-1 text-[12.5px] text-fuchsia-200/85" data-testid="brief-fixture-note">
                {fixtureCount} test fixture{fixtureCount === 1 ? ' is' : 's are'} listed below — synthetic data, not market evidence, so not part of this brief.
              </p>
            )}
            <p className="mt-1 text-[12px] text-[var(--ag-fg-3)]" data-testid="monitoring-status">{monitoringLine}</p>
            {brief.missingSources.length > 0 && (
              <p className="mt-2 text-[12px] text-amber-300/80">
                Missing sources: {brief.missingSources.join(', ')}
              </p>
            )}
          </div>
          <button
            onClick={onRunScan}
            disabled={scanning}
            className="ag-btn ag-btn-secondary inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-3.5 text-[13px] font-medium disabled:opacity-45 [&>svg]:text-[var(--ag-fg)]"
          >
            {scanning ? <Loader2 className="h-4 w-4 animate-spin" /> : <Radar className="h-4 w-4" />}
            {scanning ? 'Scanning…' : 'Run radar scan'}
          </button>
        </div>
      ) : (
        <div className="flex flex-wrap items-start justify-between gap-3">
          {/* basis: on a phone the button wraps below instead of squeezing the headline into a column */}
          <div className="min-w-0 flex-1 basis-[240px]">
            <h3 className="text-[16px] font-semibold text-foreground">
              {brief.strongestType
                ? `${brief.strongestType.count} ${brief.strongestType.label.toLowerCase()} ${brief.strongestType.count === 1 ? 'signal' : 'signals'} lead the day`
                : `${brief.usefulCount} verified ${brief.usefulCount === 1 ? 'signal' : 'signals'} available`}
            </h3>
            {brief.topAction && (
              <p className="mt-1 text-[13.5px] text-muted-foreground">
                <span className="text-foreground/90">{brief.topAction.company ?? 'Top opportunity'}:</span>{' '}
                {brief.topAction.action}
              </p>
            )}
            <p className="mt-1 text-[12.5px] text-[var(--ag-fg-3)]">
              {brief.usefulCount} verified · {monitoringLine}
            </p>
          </div>
          <button
            onClick={onReview}
            className="ag-btn ag-btn-secondary inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-3.5 text-[13px] font-medium"
          >
            Review signals
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      )}
    </section>
  );
}

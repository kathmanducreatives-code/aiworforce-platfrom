// THE BRIEFING, in reading order: what happened (the sources' own sentences), the figures and who states them,
// why it may matter (LISA's reading, marked as hers, with the Company Brain entries it rests on), what is
// uncertain, and one next step. A part with nothing stored is left out, so different signals do not read like one template.
import { ArrowRight } from 'lucide-react';
import type { Report } from '@/lib/signalDossier';
import type { SignalView } from '@/lib/signalCardView';
import Section from './ReportSection';

interface Props {
  v: SignalView; report: Report; sourceCount: number; /** Some source text was kept. */ hasPassage: boolean; agentName: string;
  /** Opens the qualification; absent when ATLAS cannot be offered here. */
  onQualify?: () => void; qualifyLabel?: string; onShowEvidence?: () => void; onShowActions?: () => void;
}

export default function IntelligenceBrief({ v, report: r, sourceCount, hasPassage, agentName, onQualify, qualifyLabel, onShowEvidence, onShowActions }: Props) {
  const hosts = [...new Set(r.figures.map((f) => f.host).filter(Boolean))];
  const verified = v.verification.tone === 'verified';
  return (
    <div className="sd-report">
      <Section title={r.heading} by={sourceCount === 1 ? 'From the source' : sourceCount > 1 ? 'From the sources' : undefined} label="What happened">
        {r.summary ? <p className="sd-lead">{r.summary}</p>
          : <p className="sd-quiet">{hasPassage ? 'No complete summary was stored with this signal. The recorded passage is under Evidence.' : sourceCount > 0 ? 'Only the headline and the link were stored. The source text was not kept with this signal.' : 'Only the headline was stored. No source was kept with this signal.'}</p>}
        {onShowEvidence && sourceCount > 0 && <button type="button" className="sd-textlink" onClick={onShowEvidence}>{!hasPassage ? 'See the source' : r.shortened ? 'Read the recorded passages' : 'Read the evidence'} <ArrowRight aria-hidden /></button>}
      </Section>

      {r.figures.length > 0 && (
        <Section title="Key figures" by={hosts.length === 1 ? <>Stated by <span className="sd-host">{hosts[0]}</span></> : undefined}>
          <dl className="sd-figures">{r.figures.map((f) => <div key={`${f.label}-${f.value}`}><dt>{f.label}</dt><dd>{f.value}{hosts.length > 1 && f.host && <small>{f.host}</small>}</dd></div>)}</dl>
        </Section>
      )}

      <Section title="Why it may matter" by={`${agentName}’s interpretation`} kind="interpretation">
        {r.interpretation.map((x) => <p key={x}>{x}</p>)}
        {r.interpretation.length === 0 && r.alignment.length === 0 && <p className="sd-quiet">{agentName} stored no interpretation for this signal.</p>}
        <div className="sd-align" data-testid="relevance-breakdown">
          {r.alignment.length > 0 && <>
            <h4>What it touches in your Company Brain</h4>
            <dl className="sd-rows">{r.alignment.map((x) => <div key={`${x.label}-${x.value}`}><dt>{x.label}</dt><dd>{x.value}</dd></div>)}</dl>
          </>}
          {v.relevance.reasons.length > 0 && <ul className="sd-list">{v.relevance.reasons.map((x) => <li key={x}>{x}</li>)}</ul>}
          {v.relevance.contributions.length > 0 && (
            <details className="sd-more">
              <summary>How the relevance score adds up</summary>
              <ul className="sd-points">
                {v.relevance.contributions.map((c) => <li key={c.label}><span>{c.label.replace(/^(Relates to your goal): .*/i, '$1')}</span><span className="rd-mono">{c.points >= 0 ? '+' : '−'}{Math.abs(c.points)}</span></li>)}
                <li className="sd-points__total"><span>Total of these points</span><span className="rd-mono">{v.relevance.total}</span></li>
              </ul>
              {v.relevance.score != null && v.relevance.score !== v.relevance.total && <p className="sd-quiet">The stored score is {v.relevance.score}. LISA keeps scores between 0 and 100.</p>}
            </details>
          )}
        </div>
      </Section>

      {r.limits.length > 0 && <Section title="What is not certain" label="Limitations"><ul className="sd-list">{r.limits.map((x) => <li key={x}>{x}</li>)}</ul></Section>}

      <Section title="Next step" kind="action" label="Recommended next step">
        <p>{r.nextAction ?? (verified ? 'No next step was recorded for this signal.' : 'Confirm the source before acting on this signal.')}</p>
        {onQualify ? <button type="button" className="ag-btn ag-btn-secondary" onClick={onQualify} data-testid="qualify-with-atlas">{qualifyLabel ?? 'Qualify this company'}</button>
          : !verified && onShowEvidence && sourceCount > 0 ? <button type="button" className="ag-btn ag-btn-secondary" onClick={onShowEvidence}>Review the evidence</button>
            : onShowActions ? <button type="button" className="ag-btn ag-btn-secondary" onClick={onShowActions}>See actions</button> : null}
      </Section>
    </div>
  );
}

// OVERVIEW: what happened (from the sources), why it matters (LISA's reading, labelled as such), the
// Company Brain criteria it touched, what is not established, and the recommended next step.
import { ArrowRight, CircleAlert } from 'lucide-react';
import type { Brief, DossierFact } from '@/lib/signalDossier';
import type { SignalView } from '@/lib/signalCardView';

interface Props {
  v: SignalView; brief: Brief; facts: DossierFact[]; sourceCount: number; agentName: string;
  /** Opens the qualification panel; absent when ATLAS cannot be offered here. */
  onQualify?: () => void; qualifyLabel?: string; onShowEvidence?: () => void; onShowActions?: () => void;
}

export default function IntelligenceBrief({ v, brief, facts, sourceCount, agentName, onQualify, qualifyLabel, onShowEvidence, onShowActions }: Props) {
  return (
    <div className="sd-cols">
      <div className="sd-main">
      <section className="sd-brief rt-glass" aria-label={`${agentName}’s intelligence summary`}>
        <div className="sd-brief__part">
          <h3>What happened <span className="sd-origin">From the {sourceCount === 1 ? 'source' : 'sources'}</span></h3>
          <p className="sd-lead">{brief.happened ?? 'Only the headline was stored. The source text was not kept with this signal.'}</p>
          {onShowEvidence && sourceCount > 0 && <button type="button" className="sd-textlink" onClick={onShowEvidence}>Read the evidence <ArrowRight aria-hidden /></button>}
        </div>
        <div className="sd-brief__part" data-kind="interpretation">
          <h3>Why it matters <span className="sd-origin" data-kind="interpretation">{agentName}’s interpretation</span></h3>
          {brief.whyItMatters || brief.whyNow
            ? <>{brief.whyItMatters && <p>{brief.whyItMatters}</p>}{brief.whyNow && <p>{brief.whyNow}</p>}</>
            : <p className="sd-quiet">{agentName} stored no interpretation for this signal.</p>}
        </div>
      </section>

      <section className="sd-next" aria-label="Recommended next step">
        <div>
          <h3>Recommended next step</h3>
          <p>{brief.nextAction ?? (v.verification.tone === 'verified' ? 'No next step was recorded for this signal.' : 'Confirm the source before acting on this signal.')}</p>
        </div>
        {onQualify ? <button type="button" className="ag-btn ag-btn-secondary" onClick={onQualify} data-testid="qualify-with-atlas">{qualifyLabel ?? 'Qualify this company'}</button>
          : v.verification.tone !== 'verified' && onShowEvidence && sourceCount > 0 ? <button type="button" className="ag-btn ag-btn-secondary" onClick={onShowEvidence}>Review the evidence</button>
            : onShowActions ? <button type="button" className="ag-btn ag-btn-secondary" onClick={onShowActions}>See actions</button> : null}
      </section>

      <section className="sd-sec" aria-label="Commercial relevance" data-testid="relevance-breakdown">
        <h3>What it touches in your Company Brain</h3>
        {brief.brainLinks.length > 0
          ? <ul className="sd-list">{brief.brainLinks.map((x) => <li key={x}>{x}</li>)}</ul>
          : <p className="sd-quiet">No link to your target customer, goals or competitors was recorded.</p>}
        {v.relevance.contributions.length > 0 && (
          <details className="sd-more">
            <summary>How the relevance score adds up</summary>
            <ul className="sd-points">
              {v.relevance.contributions.map((c) => <li key={c.label}><span>{c.label}</span><span className="rd-mono">{c.points >= 0 ? '+' : '−'}{Math.abs(c.points)}</span></li>)}
              <li className="sd-points__total"><span>Total of these points</span><span className="rd-mono">{v.relevance.total}</span></li>
            </ul>
            {v.relevance.score != null && v.relevance.score !== v.relevance.total && <p className="sd-quiet">The stored score is {v.relevance.score}. LISA keeps scores between 0 and 100.</p>}
          </details>
        )}
        {v.relevance.reasons.length > 0 && <ul className="sd-list mt-2">{v.relevance.reasons.map((r) => <li key={r}>{r}</li>)}</ul>}
      </section>

      </div>
      <div className="sd-side">
      {brief.limits.length > 0 && (
        <section className="sd-sec sd-limits" aria-label="Limitations">
          <h3><CircleAlert aria-hidden /> What is not certain</h3>
          <ul className="sd-list">{brief.limits.map((x) => <li key={x}>{x}</li>)}</ul>
        </section>
      )}

      {facts.length > 0 && (
        <section className="sd-sec" aria-label="Quoted facts">
          <h3>Facts in the source</h3>
          <dl className="sd-props">{facts.map((f) => <div key={`${f.field}-${f.value}`}><dt>{f.label}</dt><dd>{f.value}</dd></div>)}</dl>
        </section>
      )}
      </div>
    </div>
  );
}

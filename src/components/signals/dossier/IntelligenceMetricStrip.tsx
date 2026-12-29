// Three separate questions on one line, never combined: does the event matter to your market, is the evidence
// good, and is the company a suitable prospect. What each one means is one disclosure away, not in the way.
import type { ReactNode } from 'react';
import type { DossierTone, EventConfidence, MarketRelevance, ProspectFit } from '@/lib/signalDossier';

const Metric = ({ id, name, value, tone, note }: { id: string; name: string; value: ReactNode; tone: DossierTone; note?: ReactNode }) => (
  <div className="sd-metric" data-tone={tone} data-testid={id}><dt>{name}</dt><dd><b>{value}</b>{note && <span>{note}</span>}</dd></div>
);

interface Props { relevance: MarketRelevance; confidence: EventConfidence; fit: ProspectFit; fixture: boolean; fitState?: 'loading' | 'ready' | 'unavailable' }

export default function IntelligenceMetricStrip({ relevance: r, confidence: c, fit, fixture, fitState = 'ready' }: Props) {
  const fitDetail = fitState === 'unavailable' ? 'ATLAS’s record could not be loaded, so its verdict is not shown.' : fitState === 'loading' ? 'Reading ATLAS’s record.' : fit.detail;
  return (
    <div className="sd-strip">
      <dl className="sd-metrics" aria-label="Signal indicators">
        <Metric id="metric-relevance" name="Market relevance" tone={r.tone} value={r.score != null ? <span className="rd-mono">{r.score}{r.max != null && <small>/{r.max}</small>}</span> : r.label} note={r.score != null ? r.label : null} />
        <Metric id="metric-confidence" name={fixture ? 'Fixture confidence' : 'Evidence confidence'} tone={c.tone} value={c.label} note={c.sourceText} />
        <Metric id="prospect-chip" name="Prospect fit" tone={fitState === 'ready' ? fit.tone : 'muted'}
          value={fitState === 'loading' ? 'Checking…' : fitState === 'unavailable' ? 'Unavailable' : fit.label}
          note={fitState === 'ready' && fit.by ? (fit.by === 'atlas' ? 'by ATLAS' : fit.tone === 'negative' ? 'LISA’s screening' : 'not qualified by ATLAS yet') : null} />
      </dl>
      <details className="sd-more sd-about">
        <summary>What these mean</summary>
        <dl className="sd-rows">
          <div><dt>Market relevance</dt><dd>How much this event matters to your market, scored by LISA. It says nothing about whether the company is a good prospect. {r.score == null || r.label === 'Excluded' ? r.detail : ''}</dd></div>
          <div><dt>{fixture ? 'Fixture confidence' : 'Evidence confidence'}</dt><dd>{fixture ? 'Fixture confidence (synthetic, not real-world)' : 'Confidence the event is real'}. {c.basis}</dd></div>
          <div><dt>Prospect fit</dt><dd>Whether the company meets your criteria. Only ATLAS qualifies a company. {fitDetail}{/[.!?]$/.test(fitDetail) ? '' : '.'}</dd></div>
        </dl>
      </details>
    </div>
  );
}

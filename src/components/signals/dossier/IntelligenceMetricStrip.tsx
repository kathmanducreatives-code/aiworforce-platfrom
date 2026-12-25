// Three separate questions, side by side and never combined: does the event matter to your market, is the
// event real, and is the company a suitable prospect. Each says who answered it.
import type { ReactNode } from 'react';
import type { DossierTone, EventConfidence, MarketRelevance, ProspectFit } from '@/lib/signalDossier';

const Metric = ({ id, name, title, value, tone, detail, children }: { id: string; name: string; title?: string; value: ReactNode; tone: DossierTone; detail: ReactNode; children?: ReactNode }) => (
  <div className="sd-metric" data-tone={tone} data-testid={id}>
    <dt title={title}>{name}</dt>
    <dd><span className="sd-metric__v">{value}</span>{children}<span className="sd-metric__d">{detail}</span></dd>
  </div>
);

interface Props { relevance: MarketRelevance; confidence: EventConfidence; fit: ProspectFit; fixture: boolean; fitState?: 'loading' | 'ready' | 'unavailable' }

export default function IntelligenceMetricStrip({ relevance: r, confidence: c, fit, fixture, fitState = 'ready' }: Props) {
  return (
    <dl className="sd-metrics rt-glass" aria-label="Signal indicators">
      <Metric id="metric-relevance" name="Market relevance" tone={r.tone} detail={r.detail}
        value={<>{r.label}{r.score != null && <span className="sd-metric__n">{r.score}{r.max != null && <small> / {r.max}</small>}</span>}</>}>
        {r.score != null && r.max != null && <span className="sd-meter" aria-hidden><i style={{ width: `${Math.max(0, Math.min(100, (r.score / r.max) * 100))}%` }} /></span>}
      </Metric>
      <Metric id="metric-confidence" name={fixture ? 'Fixture confidence' : 'Event confidence'} title={fixture ? 'Fixture confidence (synthetic, not real-world)' : 'Confidence the event is real'} tone={c.tone} value={c.label}
        detail={<><b>{c.sourceText}</b><br />{c.basis.split(/(?<=\.) /)[0]}</>} />
      <Metric id="prospect-chip" name="Prospect fit" tone={fitState === 'ready' ? fit.tone : 'muted'}
        value={fitState === 'loading' ? 'Checking…' : fitState === 'unavailable' ? 'Unavailable' : fit.label}
        detail={fitState === 'unavailable' ? 'ATLAS’s record could not be loaded, so its verdict is not shown.' : fitState === 'loading' ? 'Reading ATLAS’s record' : fit.detail} />
    </dl>
  );
}

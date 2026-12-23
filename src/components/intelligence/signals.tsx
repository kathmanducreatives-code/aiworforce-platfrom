// LISA signal card (Component 5) and the event timeline (Component 6).
import { Fragment, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { Signal, TimelineEvent } from './contract';
import { useIntelligence } from './context';
import { EntityRef, EvidenceRefs, FactValue, Section, Status, VerificationMark, day } from './primitives';

const TYPE: Record<Signal['type'], string> = {
  expansion: 'Expansion', hiring: 'Hiring', funding: 'Funding', leadership_change: 'Leadership change',
  acquisition: 'Acquisition', product_launch: 'Product launch',
};

export function SignalCard({ signal, compact }: { signal: Signal; compact?: boolean }) {
  const s = signal;
  const dateKind = s.event_date?.kind;
  return (
    <article className={cn('ix-signal', compact && 'ix-signal--compact')} aria-label={`${TYPE[s.type]}: ${s.title}`}>
      <header className="ix-signal__head">
        <span className="ix-signal__type">{TYPE[s.type]}</span>
        {!compact && <span className="ix-signal__co"><EntityRef account_id={s.account_id} /></span>}
        <VerificationMark status={s.verification} className="ml-auto" />
      </header>
      <p className="ix-signal__title">{s.title}</p>
      <dl className="ix-signal__data">
        <div><dt>Announced</dt><dd className="ix-mono">{day(s.announced)}</dd></div>
        <div>
          <dt>Event date</dt>
          <dd>{s.event_date ? <><span className="ix-mono">{day(s.event_date.value)}</span> <span className="ix-datekind" data-kind={dateKind}>{dateKind === 'planned' ? 'planned' : dateKind === 'uncertain' ? 'uncertain' : 'confirmed'}</span></> : <span className="ix-unknown">Not stated</span>}</dd>
        </div>
        {(s.investment_usd || ['expansion', 'funding', 'acquisition'].includes(s.type)) && <div><dt>Investment</dt><dd>{s.investment_usd ? <FactValue fact={{ ...s.investment_usd, value: `$${(s.investment_usd.value / 1e6).toFixed(0)}M` }} /> : <span className="ix-unknown">Not disclosed</span>}</dd></div>}
        {(s.planned_jobs || ['expansion', 'hiring'].includes(s.type)) && <div><dt>Planned jobs</dt><dd>{s.planned_jobs ? <FactValue fact={s.planned_jobs} /> : <span className="ix-unknown">Not disclosed</span>}</dd></div>}
        {s.confidence && <div><dt>Confidence</dt><dd>{s.confidence[0].toUpperCase() + s.confidence.slice(1)} <span className="ix-foot-meta">(LISA)</span></dd></div>}
      </dl>
      {s.implication && <p className="ix-signal__impl"><span className="ix-interp">Implication</span>{s.implication}</p>}
      {s.evidence.length > 0 && <p className="ix-foot-meta">Sources <EvidenceRefs refs={s.evidence} /></p>}
    </article>
  );
}

export function SignalList({ signal_ids }: { signal_ids: string[] }) {
  const { data } = useIntelligence();
  const list = signal_ids.map((id) => data.signals[id]).filter(Boolean);
  return <div className="ix-signal-grid">{list.map((s) => <SignalCard key={s.id} signal={s} />)}</div>;
}

const KIND_LABEL = { confirmed: 'Confirmed', planned: 'Planned', uncertain: 'Date uncertain' } as const;

export function EventTimeline({ title, events, initial = 4 }: { title: string; events: TimelineEvent[]; initial?: number }) {
  const [all, setAll] = useState(false);
  const today = '2026-12-19';
  const sorted = [...events].sort((a, b) => a.date.localeCompare(b.date));
  const list = all ? sorted : sorted.slice(0, initial);
  const nowIndex = list.findIndex((e) => e.date > today);
  return (
    <Section title={title} aside={<span className="ix-legend"><Status tone="positive">Confirmed</Status><span className="ix-legend__planned">Planned</span><span className="ix-legend__uncertain">Uncertain</span></span>}>
      <ol className="ix-timeline">
        {list.map((e, i) => (
          <Fragment key={e.id}>
          {i === nowIndex && <li className="ix-tl-now"><span>Today · {day(today)}</span></li>}
          <li className="ix-tl" data-kind={e.kind}>
            <span className="ix-tl__node" aria-hidden />
            <time className="ix-tl__date ix-mono">{day(e.date)}</time>
            <p className="ix-tl__label">{e.label}</p>
            <p className="ix-tl__kind">{KIND_LABEL[e.kind]}{e.evidence && e.evidence.length > 0 && <> · <EvidenceRefs refs={e.evidence} /></>}</p>
          </li>
          </Fragment>
        ))}
      </ol>
      {sorted.length > initial && (
        <button type="button" className="ix-link mt-2" aria-expanded={all} onClick={() => setAll((v) => !v)}>
          {all ? 'Show fewer' : `Show all ${sorted.length} events`} <ChevronDown aria-hidden className={cn('h-3.5 w-3.5 transition-transform', all && 'rotate-180')} />
        </button>
      )}
    </Section>
  );
}

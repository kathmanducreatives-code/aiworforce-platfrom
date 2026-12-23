// Evidence (Component 7): a compact source list with expandable detail, and the full source view used
// in the contextual panel. Nothing here invents a citation: a missing source says so.
import { useState } from 'react';
import { ChevronRight, ExternalLink } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { EvidenceItem } from './contract';
import { useIntelligence } from './context';
import { Section, VerificationMark, day, Empty } from './primitives';

const TYPE: Record<EvidenceItem['sourceType'], string> = {
  company_site: 'Company site', press: 'Press release', government: 'Government', registry: 'Registry',
  lead_record: 'ATLAS lead record', company_brain: 'Company Brain', news: 'News',
};

export function EvidenceRow({ item, defaultOpen = false }: { item: EvidenceItem; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const id = `ix-ev-${item.ref}`;
  return (
    <div className={cn('ix-ev', open && 'is-open')}>
      <button type="button" className="ix-ev__row" aria-expanded={open} aria-controls={id} onClick={() => setOpen((v) => !v)}>
        <span className="ix-ev__ref ix-mono">{item.ref.replace('E', '')}</span>
        <span className="ix-ev__main">
          <span className="ix-ev__title">{item.title}</span>
          <span className="ix-ev__meta">{item.organization} · {TYPE[item.sourceType]} · {day(item.published)}</span>
        </span>
        <VerificationMark status={item.verification} />
        <ChevronRight aria-hidden className="ix-ev__chev" />
      </button>
      {open && (
        <div className="ix-ev__detail" id={id}>
          <p className="ix-label">Supports</p>
          <ul className="ix-plainlist">{item.facts.map((f) => <li key={f}>{f}</li>)}</ul>
          {item.limitation && (<><p className="ix-label">Does not establish</p><p className="ix-limit">{item.limitation}</p></>)}
          {item.url
            ? <a className="ix-link" href={item.url} target="_blank" rel="noopener noreferrer">{item.host} <ExternalLink aria-hidden className="h-3 w-3" /></a>
            : <p className="ix-unknown">No public address for this source.</p>}
        </div>
      )}
    </div>
  );
}

export function EvidenceList({ refs, title = 'Sources' }: { refs: string[]; title?: string }) {
  const { data } = useIntelligence();
  const items = refs.map((r) => data.evidence[r]);
  const missing = items.filter((i) => !i).length;
  return (
    <Section title={title} aside={<span className="ix-foot-meta">{items.length - missing} source{items.length - missing === 1 ? '' : 's'}</span>}>
      <div className="ix-evlist">
        {items.map((i, n) => i ? <EvidenceRow key={i.ref} item={i} /> : <p key={refs[n]} className="ix-unknown">Source {refs[n]} is not available.</p>)}
      </div>
    </Section>
  );
}

/** The full view of one source, for the contextual panel. */
export function EvidenceDetail({ refId }: { refId: string }) {
  const { data, open } = useIntelligence();
  const e = data.evidence[refId];
  if (!e) return <Empty>This source is not available.</Empty>;
  const about = Object.values(data.companies).filter((c) => c.evidence.includes(refId));
  return (
    <div className="ix-cpanel">
      <header className="ix-cpanel__head">
        <p className="ix-cpanel__eyebrow">Source {e.ref.replace('E', '')} · {TYPE[e.sourceType]}</p>
        <h2 className="ix-cpanel__name ix-cpanel__name--sm">{e.title}</h2>
        <p className="ix-cpanel__meta">{e.organization} · <span className="ix-mono">{day(e.published)}</span> <VerificationMark status={e.verification} /></p>
      </header>
      <div className="ix-cpanel__body ix-stack">
        <div><p className="ix-label">Facts this source supports</p><ul className="ix-plainlist">{e.facts.map((f) => <li key={f}>{f}</li>)}</ul></div>
        <div><p className="ix-label">Limitations</p>{e.limitation ? <p className="ix-limit">{e.limitation}</p> : <p className="ix-quiet">None noted.</p>}</div>
        <div><p className="ix-label">Address</p>{e.url ? <a className="ix-link ix-mono" href={e.url} target="_blank" rel="noopener noreferrer">{e.url} <ExternalLink aria-hidden className="h-3 w-3" /></a> : <p className="ix-unknown">No public address.</p>}</div>
        {about.length > 0 && (
          <div><p className="ix-label">About</p>
            <ul className="ix-plainlist">{about.map((c) => <li key={c.account_id}><button type="button" className="ix-link" onClick={(ev) => open({ kind: 'company', account_id: c.account_id, tab: 'evidence' }, ev.currentTarget)}>{c.name}</button></li>)}</ul>
          </div>
        )}
      </div>
    </div>
  );
}

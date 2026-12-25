// One stored source as a document: who published it, what kind of source it is, its dates, the stored
// excerpt, what it can and cannot prove, and the exact address.
import { useState } from 'react';
import { ArrowUpRight, BookOpenCheck } from 'lucide-react';
import type { DossierSource } from '@/lib/signalDossier';
import { fmtDate } from '../radar/radarView';

const LONG = 240;
export default function SignalEvidenceCard({ source: s, eventDate, eventDateBasis }: { source: DossierSource; eventDate: string | null; eventDateBasis: string | null }) {
  const [open, setOpen] = useState(false);
  const long = (s.excerpt?.length ?? 0) > LONG;
  return (
    <article className="sd-source" data-standing={s.standing}>
      <header>
        <div className="min-w-0">
          <h4>{s.host}</h4>
          <p className="sd-source__type">{s.typeLabel}{s.read && <span title="LISA opened this page and quoted facts from it"><BookOpenCheck aria-hidden /> Page read by LISA</span>}</p>
        </div>
        {s.url && <a className="ag-btn ag-btn-secondary sd-open" href={s.url} target="_blank" rel="noopener noreferrer" aria-label={`Open the source at ${s.host} (new tab)`}>Open source <ArrowUpRight aria-hidden /></a>}
      </header>
      {s.title && <p className="sd-source__title">{s.title}</p>}
      {s.excerpt ? (
        <>
          <blockquote className={long && !open ? 'sd-clamp' : undefined}>“{s.excerpt}”</blockquote>
          {long && <button type="button" className="sd-textlink" aria-expanded={open} onClick={() => setOpen((o) => !o)}>{open ? 'Show less' : 'Show the full excerpt'}</button>}
        </>
      ) : <p className="sd-quiet">No excerpt was stored for this source.</p>}
      <dl className="sd-source__meta">
        <div><dt>Published</dt><dd>{fmtDate(s.publishedAt) ?? 'Not stored'}</dd></div>
        <div><dt>Event date</dt><dd>{fmtDate(eventDate) ?? 'Not stated'}{eventDate && eventDateBasis ? ` · ${eventDateBasis}` : ''}</dd></div>
        <div className="sd-wide"><dt>What it supports</dt><dd>{s.basis}</dd></div>
        <div className="sd-wide"><dt>Address</dt><dd>{s.url ? <a href={s.url} target="_blank" rel="noopener noreferrer">{s.url}</a> : 'No link was stored'}</dd></div>
      </dl>
    </article>
  );
}

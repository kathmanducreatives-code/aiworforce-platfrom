// One stored source: who is speaking, the passage as readable text, and the exact address. The passage is
// cleaned for reading only; the stored original is one click away, unchanged.
import { useId, useMemo, useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import type { DossierSource } from '@/lib/signalDossier';
import { cleanPassage, plainInline } from '@/lib/editorialText';
import { fmtDate } from '../radar/radarView';

export default function SignalEvidenceCard({ source: s }: { source: DossierSource }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const c = useMemo(() => cleanPassage(s.excerpt), [s.excerpt]);
  const published = fmtDate(s.publishedAt);
  return (
    <article className="sd-source" data-standing={s.standing}>
      <header>
        <h4>{s.host}</h4>
        <p>{[s.typeLabel, published && `Published ${published}`, s.read && 'Page read by LISA'].filter(Boolean).join(' · ')}</p>
      </header>
      {s.title && <p className="sd-source__title">{plainInline(s.title)}</p>}
      {c.blocks.length > 0 ? (
        <blockquote cite={s.url ?? undefined}>{c.blocks.map((b, i) => <p key={i} data-kind={b.kind}>{b.text}</p>)}</blockquote>
      ) : <p className="sd-quiet">{s.excerpt ? 'The stored passage holds only links and page navigation.' : 'No passage was stored for this source.'}</p>}
      {c.cut && c.blocks.length > 0 && <p className="sd-quiet">The stored passage ends here. The rest is at the source.</p>}
      <p className="sd-source__links">
        {s.url ? <a href={s.url} target="_blank" rel="noopener noreferrer">{s.url}<ArrowUpRight aria-hidden /><span className="sr-only"> (opens in a new tab)</span></a> : <span className="sd-quiet">No link was stored</span>}
        {s.excerpt && c.changed && <button type="button" className="sd-textlink" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)}>{open ? 'Hide the original' : 'Show the original text'}</button>}
      </p>
      {open && <pre id={id} className="sd-original" tabIndex={0} aria-label={`Stored text from ${s.host}, unchanged`}>{s.excerpt}</pre>}
    </article>
  );
}

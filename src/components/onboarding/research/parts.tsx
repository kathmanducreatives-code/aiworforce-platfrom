// The pieces of the research-led setup screens.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, ArrowRight, Check, ChevronDown, Globe, Linkedin, Pencil, Plus } from 'lucide-react';
import { shortUrl, type Evidence, type ResearchSource } from '@/lib/researchOnboarding';

const SOURCE_NAME: Record<ResearchSource, string> = { website: 'Website', linkedin: 'LinkedIn' };
export const SourceIcon = ({ s }: { s: ResearchSource }) => (s === 'website' ? <Globe aria-hidden /> : <Linkedin aria-hidden />);

export function Panel({ title, helper, children, footer, wide }: { title: string; helper?: ReactNode; children?: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const h = useRef<HTMLHeadingElement>(null);
  useEffect(() => { h.current?.focus({ preventScroll: true }); window.scrollTo({ top: 0 }); }, [title]);
  return <section className={`ob-panel ag-smoked--card${wide ? ' ob-panel--wide' : ''}`}>
    <div className="ob-body"><h1 ref={h} tabIndex={-1}>{title}</h1>{helper && <p className="ob-helper">{helper}</p>}{children}</div>
    {footer && <footer className="ob-foot">{footer}</footer>}
  </section>;
}
type Btn = React.ButtonHTMLAttributes<HTMLButtonElement>;
export const Primary = ({ children, ...p }: Btn) => <button type="button" className="ob-primary" {...p}>{children}<ArrowRight aria-hidden /></button>;
export const Quiet = ({ children, ...p }: Btn) => <button type="button" className="ob-quiet" {...p}>{children}</button>;
export const Back = (p: { onClick: () => void }) => <Quiet onClick={p.onClick}><ArrowLeft aria-hidden />Back</Quiet>;

function EvidenceList({ items }: { items: Evidence[] }) {
  return <ul className="ob-evidence">{items.map((e) => <li key={e.source + e.url}><SourceIcon s={e.source} /><div><q>{e.quote}</q><span>{shortUrl(e.url)}</span></div></li>)}</ul>;
}

export function FactRow({ id, label, value, evidence, edited, onSave }: { id: string; label: string; value: string; evidence: Evidence[]; edited: boolean; onSave: (v: string) => void }) {
  const [open, setOpen] = useState(false); const [draft, setDraft] = useState<string | null>(null);
  const save = () => { if (draft?.trim()) onSave(draft.trim()); setDraft(null); };
  return <li className="ob-fact" data-open={open || undefined}>
    <button type="button" className="ob-fact__row" aria-expanded={open} aria-controls={`ev-${id}`} onClick={() => setOpen(!open)}>
      <span className="ob-fact__label">{label}</span><span className="ob-fact__value">{value}</span>
      <span className="ob-origin">{edited ? <><Pencil aria-hidden />Edited by you</> : <>{evidence.map((e) => <SourceIcon key={e.source} s={e.source} />)}{evidence.length > 1 ? 'Both' : SOURCE_NAME[evidence[0].source]}</>}</span>
      <ChevronDown className="ob-chev" aria-hidden />
    </button>
    {open && <div id={`ev-${id}`} className="ob-fact__more">
      {draft === null ? <><EvidenceList items={evidence} /><Quiet onClick={() => setDraft(value)}><Pencil aria-hidden />Edit</Quiet></>
        : <form onSubmit={(e) => { e.preventDefault(); save(); }}><input className="ob-input" aria-label={label} autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} /><div className="ob-inline"><button className="ob-small" type="submit">Save</button><Quiet onClick={() => setDraft(null)}>Cancel</Quiet></div></form>}
    </div>}
  </li>;
}

export function Chips({ label, items, picked, onToggle, onAdd, single }: { label: string; items: { value: string }[]; picked: string[]; onToggle: (v: string) => void; onAdd: (v: string) => void; single?: boolean }) {
  const [adding, setAdding] = useState(false); const [text, setText] = useState('');
  const all = [...items.map((i) => i.value), ...picked.filter((p) => !items.some((i) => i.value === p))];
  const add = () => { if (text.trim()) onAdd(text.trim()); setText(''); setAdding(false); };
  return <div className="ob-group" role="group" aria-label={label}><h2>{label}</h2><div className="ob-chips">
    {all.map((v) => { const isOn = picked.includes(v); return <button type="button" key={v} className="ob-chip" aria-pressed={isOn} onClick={() => onToggle(v)}>{isOn ? <Check aria-hidden /> : <Plus aria-hidden />}{v}</button>; })}
    {adding ? <input className="ob-chip-input" autoFocus aria-label={`Add to ${label}`} value={text} onChange={(e) => setText(e.target.value)} onBlur={add} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } if (e.key === 'Escape') { setText(''); setAdding(false); } }} />
      : !single && <button type="button" className="ob-chip ob-chip--add" onClick={() => setAdding(true)}><Plus aria-hidden />Add your own</button>}
  </div></div>;
}

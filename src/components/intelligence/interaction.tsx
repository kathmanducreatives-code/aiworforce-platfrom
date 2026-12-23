// LYRA draft preview (15), clarification (16) and activity / progress (17).
import { useState } from 'react';
import { ArrowRight, Check, Linkedin, Mail, Megaphone, PenLine, FileText } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { Draft, ExecutionStage } from './contract';
import { useIntelligence } from './context';
import { AgentMark, EntityRef, EvidenceRefs, Status, Surface, type Tone } from './primitives';

const CH = { email: { label: 'Email', Icon: Mail }, linkedin: { label: 'LinkedIn message', Icon: Linkedin }, content: { label: 'Content draft', Icon: FileText }, campaign: { label: 'Campaign copy', Icon: Megaphone } } as const;

export function DraftPreview({ draft }: { draft: Draft }) {
  const { data, simulate } = useIntelligence();
  const [mode, setMode] = useState<'review' | 'edit'>('review');
  const [body, setBody] = useState(draft.body);
  const [state, setState] = useState(draft.state);
  const contact = draft.contact_id ? data.contacts[draft.contact_id] : null;
  const { label, Icon } = CH[draft.channel];
  return (
    <Surface className="ix-draft" label={`${label} draft`}>
      <header className="ix-draft__head">
        <AgentMark agent="lyra" size="xs" />
        <Icon aria-hidden className="h-3.5 w-3.5 text-[var(--ag-fg-3)]" />
        <span className="ix-plan__kind">{label}</span>
        <Status tone={state === 'approved' ? 'positive' : 'neutral'} className="ml-auto">{state === 'approved' ? 'Approved · not sent' : state === 'edited' ? 'Edited draft' : 'Draft'}</Status>
      </header>
      <dl className="ix-draft__meta">
        <div><dt>To</dt><dd>{contact ? <>{contact.name ?? contact.role}{contact.email ? <span className="ix-mono"> · {contact.email.value}</span> : <span className="ix-unknown"> · no email on record</span>}</> : <span className="ix-unknown">No recipient chosen</span>}</dd></div>
        {draft.account_id && <div><dt>Company</dt><dd><EntityRef account_id={draft.account_id} /></dd></div>}
        {draft.subject && <div><dt>Subject</dt><dd>{draft.subject}</dd></div>}
      </dl>
      {mode === 'review'
        ? <div className="ix-draft__body">{body.split('\n\n').map((p, i) => <p key={i}>{p}</p>)}</div>
        : <textarea className="ix-draft__edit" value={body} onChange={(e) => setBody(e.target.value)} aria-label="Edit draft" rows={10} />}
      {draft.evidence.length > 0 && <p className="ix-foot-meta">Grounded in <EvidenceRefs refs={draft.evidence} /></p>}
      {draft.notes.length > 0 && <ul className="ix-dashlist ix-draft__notes">{draft.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
      <div className="ix-approve">
        <p className="ix-approve__state"><span className="ix-foot-meta">Editing, approving and sending are separate steps. Nothing is sent from here.</span></p>
        <div className="ix-approve__actions">
          {mode === 'review'
            ? <button type="button" className="ix-btn ix-btn--quiet" onClick={() => setMode('edit')}><PenLine aria-hidden /> Edit</button>
            : <button type="button" className="ix-btn ix-btn--quiet" onClick={() => { setMode('review'); if (body !== draft.body) setState('edited'); }}><Check aria-hidden /> Done editing</button>}
          <button type="button" className="ix-btn ix-btn--primary" disabled={state === 'approved' || mode === 'edit'} onClick={() => { setState('approved'); simulate('Draft approved — prototype only. Sending would be a separate, explicit step.'); }}>
            {state === 'approved' ? 'Approved' : 'Approve draft'}
          </button>
        </div>
      </div>
    </Surface>
  );
}

export function Clarification({ question, options, freeText }: { question: string; options: { id: string; label: string; detail: string }[]; freeText: boolean }) {
  const { simulate } = useIntelligence();
  const [picked, setPicked] = useState<string | null>(null);
  const [text, setText] = useState('');
  return (
    <div className="ix-clarify" role="group" aria-label={question}>
      <p className="ix-clarify__q">{question}</p>
      <div className="ix-clarify__opts">
        {options.map((o) => (
          <button key={o.id} type="button" className={cn('ix-opt', picked === o.id && 'is-picked')} aria-pressed={picked === o.id}
            onClick={() => { setPicked(o.id); simulate(`Chose "${o.label}" — prototype only, not sent.`); }}>
            <span className="ix-opt__label">{o.label}</span>
            <span className="ix-opt__detail">{o.detail}</span>
          </button>
        ))}
      </div>
      {freeText && (
        <form className="ix-clarify__free" onSubmit={(e) => { e.preventDefault(); if (text.trim()) simulate('Reply drafted — prototype only, not sent.'); }}>
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Or describe what you need" aria-label="Answer in your own words" />
          <button type="submit" className="ix-iconbtn" aria-label="Use this answer" disabled={!text.trim()}><ArrowRight aria-hidden /></button>
        </form>
      )}
    </div>
  );
}

const STAGES: { id: ExecutionStage; label: string }[] = [
  { id: 'understanding', label: 'Understanding request' }, { id: 'planning', label: 'Preparing plan' },
  { id: 'awaiting_approval', label: 'Awaiting approval' }, { id: 'executing', label: 'Executing' },
  { id: 'reviewing', label: 'Reviewing evidence' }, { id: 'completed', label: 'Completed' },
];
const TERMINAL: Partial<Record<ExecutionStage, { label: string; tone: Tone }>> = { blocked: { label: 'Blocked', tone: 'negative' }, failed: { label: 'Failed', tone: 'negative' } };

/** The REAL state the server reports — one line, never invented steps or a fake percentage. */
export function ExecutionProgress({ stage, detail, since }: { stage: ExecutionStage; detail: string | null; since: string | null }) {
  const term = TERMINAL[stage];
  const idx = STAGES.findIndex((s) => s.id === stage);
  const live = stage === 'understanding' || stage === 'planning' || stage === 'executing' || stage === 'reviewing';
  return (
    <div className="ix-progress" role="status" aria-live="polite" data-stage={stage}>
      <span className={cn('ix-progress__dot', live && 'is-live')} data-tone={term?.tone ?? (stage === 'completed' ? 'positive' : stage === 'awaiting_approval' ? 'attention' : 'info')} aria-hidden />
      <span className="ix-progress__label">{term?.label ?? STAGES[idx]?.label}</span>
      {detail && <span className="ix-progress__detail">{detail}</span>}
      {since && <span className="ix-foot-meta ml-auto">{since}</span>}
    </div>
  );
}

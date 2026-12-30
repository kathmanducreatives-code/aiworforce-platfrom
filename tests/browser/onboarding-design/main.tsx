// ONBOARDING PROTOTYPE (development only). Research-led Company Brain setup on sample data: see the plan in
// docs/design/RESEARCH_LED_ONBOARDING_PLAN.md. Nothing is read, saved or sent. ?scenario=…&stage=… opens a state.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { AlertCircle, ArrowLeft, ArrowRight, Check, ChevronDown, Globe, Linkedin, Loader2, Minus, Pencil, Plus, PenLine } from 'lucide-react';
import '@/index.css';
import './prototype.css';
import { AmbientBackdrop } from '@/components/layout/AmbientBackdrop';
import atlas from '@/assets/agents/dashboard/atlas.webp';
import lisa from '@/assets/agents/dashboard/lisa.webp';
import lyra from '@/assets/agents/dashboard/lyra.webp';
import orion from '@/assets/agents/dashboard/orion.webp';
import { GAP_QUESTIONS, QUESTIONS, SCENARIOS, TOPICS, conflictsFor, factsFor, readable, type Evidence, type Question, type ScenarioId, type SourceKind, type Topic } from './fixtures';

type Stage = 'start' | 'authorize' | 'research' | 'draft' | 'confirm' | 'review' | 'done';
const STAGES: Stage[] = ['start', 'authorize', 'research', 'draft', 'confirm', 'review', 'done'];
const STEPS = ['Company', 'Research', 'Draft', 'Confirm', 'Activate'];
const STEP_OF: Record<Stage, number> = { start: 0, authorize: 0, research: 1, draft: 2, confirm: 3, review: 4, done: 5 };
const SOURCE_NAME: Record<SourceKind, string> = { website: 'Website', linkedin: 'LinkedIn' };
const SourceIcon = ({ s }: { s: SourceKind }) => s === 'website' ? <Globe aria-hidden /> : <Linkedin aria-hidden />;

const normalizeUrl = (v: string) => { const t = v.trim(); return t && !/^https?:\/\//i.test(t) ? `https://${t}` : t; };
const validSite = (v: string) => { try { const h = new URL(normalizeUrl(v)).hostname; return /\.[a-z]{2,}$/i.test(h) && !/(^|\.)linkedin\.com$/i.test(h); } catch { return false; } };
const validLinkedIn = (v: string) => { try { const u = new URL(normalizeUrl(v)); return /(^|\.)linkedin\.com$/i.test(u.hostname) && /^\/company\/[^/]+/i.test(u.pathname); } catch { return false; } };

function Panel({ title, helper, children, footer, wide }: { title: string; helper?: ReactNode; children?: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const h = useRef<HTMLHeadingElement>(null);
  useEffect(() => { h.current?.focus({ preventScroll: true }); window.scrollTo({ top: 0 }); }, [title]);
  return <section className={`ob-panel ag-smoked--card${wide ? ' ob-panel--wide' : ''}`}>
    <div className="ob-body"><h1 ref={h} tabIndex={-1}>{title}</h1>{helper && <p className="ob-helper">{helper}</p>}{children}</div>
    {footer && <footer className="ob-foot">{footer}</footer>}
  </section>;
}
const Primary = ({ children, ...p }: React.ButtonHTMLAttributes<HTMLButtonElement>) => <button type="button" className="ob-primary" {...p}>{children}<ArrowRight aria-hidden /></button>;
const Quiet = ({ children, ...p }: React.ButtonHTMLAttributes<HTMLButtonElement>) => <button type="button" className="ob-quiet" {...p}>{children}</button>;
const Back = (p: { onClick: () => void }) => <Quiet onClick={p.onClick}><ArrowLeft aria-hidden />Back</Quiet>;

function EvidenceList({ items }: { items: Evidence[] }) {
  return <ul className="ob-evidence">{items.map((e) => <li key={e.source + e.page}><SourceIcon s={e.source} /><div><q>{e.quote}</q><span>{e.page}</span></div></li>)}</ul>;
}

function FactRow({ id, label, value, evidence, edited, onSave }: { id: string; label: string; value: string; evidence: Evidence[]; edited: boolean; onSave: (v: string) => void }) {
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

function Chips({ label, items, picked, onToggle, onAdd, single }: { label: string; items: { value: string }[]; picked: string[]; onToggle: (v: string) => void; onAdd: (v: string) => void; single?: boolean }) {
  const [adding, setAdding] = useState(false); const [text, setText] = useState('');
  const all = [...items.map((i) => i.value), ...picked.filter((p) => !items.some((i) => i.value === p))];
  const add = () => { if (text.trim()) onAdd(text.trim()); setText(''); setAdding(false); };
  return <div className="ob-group" role="group" aria-label={label}><h2>{label}</h2><div className="ob-chips">
    {all.map((v) => { const isOn = picked.includes(v); return <button type="button" key={v} className="ob-chip" aria-pressed={isOn} onClick={() => onToggle(v)}>{isOn ? <Check aria-hidden /> : <Plus aria-hidden />}{v}</button>; })}
    {adding ? <input className="ob-chip-input" autoFocus aria-label={`Add to ${label}`} value={text} onChange={(e) => setText(e.target.value)} onBlur={add} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } if (e.key === 'Escape') { setText(''); setAdding(false); } }} />
      : !single && <button type="button" className="ob-chip ob-chip--add" onClick={() => setAdding(true)}><Plus aria-hidden />Add your own</button>}
  </div></div>;
}

type SourceState = 'waiting' | 'reading' | 'done' | 'failed';
function App() {
  const q = new URLSearchParams(location.search);
  const [scenario, setScenario] = useState<ScenarioId>((SCENARIOS.find((s) => s.id === q.get('scenario'))?.id) ?? 'full');
  const [stage, setStage] = useState<Stage>(STAGES.find((s) => s === q.get('stage')) ?? 'start');
  const [site, setSite] = useState(q.get('stage') ? 'fieldnote.example' : ''); const [link, setLink] = useState(q.get('stage') ? 'linkedin.com/company/fieldnote-example' : '');
  const [touched, setTouched] = useState(false);
  const [web, setWeb] = useState<SourceState>('waiting'); const [li, setLi] = useState<SourceState>('waiting'); const [writing, setWriting] = useState<SourceState>('waiting');
  const [dropLinkedIn, setDropLinkedIn] = useState(false);
  const [edits, setEdits] = useState<Record<string, string>>({}); const [settled, setSettled] = useState<Record<string, string>>({}); const [own, setOwn] = useState<Record<string, string>>({});
  const [picks, setPicks] = useState<Record<string, string[]>>(() => Object.fromEntries(TOPICS.flatMap((t) => t.groups.map((g) => [g.id, g.items.filter((i) => i.on).map((i) => i.value)]))));
  const [confirmed, setConfirmed] = useState<string[]>(q.get('stage') === 'review' || q.get('stage') === 'done' ? TOPICS.map((t) => t.id) : []);
  const [answers, setAnswers] = useState<Record<string, string>>({}); const [byHand, setByHand] = useState(''); const [manual, setManual] = useState(false);
  const [topic, setTopic] = useState(Number(q.get('topic') ?? 0));

  const hasLi = !!link.trim();
  const sources = useMemo(() => manual ? [] : readable(scenario, hasLi).filter((s) => !(s === 'linkedin' && dropLinkedIn)), [scenario, hasLi, dropLinkedIn, manual]);
  const facts = useMemo(() => factsFor(scenario, sources), [scenario, sources]);
  const conflicts = useMemo(() => scenario === 'wrong_company' ? [] : conflictsFor(scenario, sources), [scenario, sources]);
  const questions: Question[] = useMemo(() => [...GAP_QUESTIONS.filter((x) => !facts.some((f) => (x.id === 'product' ? 'features' : x.id) === f.id)).map((x) => scenario === 'thin' && x.id === 'product' ? { ...x, why: 'Only your homepage could be read, and it does not say.' } : x), ...QUESTIONS], [facts, scenario]);

  useEffect(() => {
    if (stage !== 'research') return;
    const t: number[] = []; const at = (ms: number, f: () => void) => t.push(window.setTimeout(f, ms));
    setWeb('reading'); setLi(hasLi ? 'reading' : 'waiting'); setWriting('waiting');
    const has = readable(scenario, hasLi);
    if (hasLi) at(1800, () => setLi(has.includes('linkedin') ? 'done' : 'failed'));
    at(3200, () => setWeb(has.includes('website') ? 'done' : 'failed'));
    // A failed source, or a page for another company, stops here: the person decides before anything is drafted.
    if (scenario === 'full' || scenario === 'thin' || (scenario === 'linkedin_failed' && !hasLi)) { at(3500, () => setWriting('reading')); at(5600, () => setWriting('done')); }
    return () => t.forEach(clearTimeout);
  }, [stage, scenario, hasLi]);

  const reset = (s: ScenarioId) => { setPicks(Object.fromEntries(TOPICS.flatMap((t) => t.groups.map((g) => [g.id, g.items.filter((i) => i.on).map((i) => i.value)])))); setOwn({}); setByHand(''); setScenario(s); setStage('start'); setTouched(false); setDropLinkedIn(false); setManual(false); setConfirmed([]); setSettled({}); setEdits({}); setAnswers({}); setTopic(0); };
  const toggle = (g: string, v: string, single?: boolean) => setPicks((p) => ({ ...p, [g]: single ? [v] : p[g].includes(v) ? p[g].filter((x) => x !== v) : [...p[g], v] }));
  const writeDraft = () => { setWriting('reading'); window.setTimeout(() => setWriting('done'), 1800); };
  const useHand = () => { setManual(true); setStage('draft'); };
  const settledValue = (id: string) => settled[id] === '__own' ? own[id]?.trim() : settled[id];
  // What the person settles changes what is suggested next: the customer picture follows their answer, not ours.
  const settle = (id: string, v: string) => {
    setSettled((x) => ({ ...x, [id]: v }));
    if (id !== 'serves' || v === '__own') return;
    const property = v !== 'Facilities teams in schools', schools = v !== 'Property managers';
    setPicks((p) => ({ ...p, industries: [...(property ? ['Property management', 'Housing associations'] : []), ...(schools ? ['Private schools'] : [])], buyers: [...(property ? ['Head of Property', 'Operations Director'] : []), ...(schools ? ['Facilities Manager'] : [])] }));
  };
  const unsettled = conflicts.filter((c) => !settledValue(c.id)).length;
  const known = facts.find((f) => f.id === 'name') ? 'Fieldnote' : 'your company';
  const suggested = TOPICS.reduce((n, t) => n + t.groups.reduce((m, g) => m + g.items.filter((i) => i.on).length, 0), 0);

  const siteOk = validSite(site); const linkOk = !link.trim() || validLinkedIn(link);
  const go = () => { setTouched(true); if (siteOk && linkOk) setStage('authorize'); };

  let view: ReactNode;
  if (stage === 'start') view = <Panel title="Let’s learn about your company" helper="Add your website and LinkedIn page. Agentory reads them and drafts your Company Brain, so you only check it."
    footer={<><Quiet onClick={useHand}>Set up by hand</Quiet><Primary onClick={go}>Continue</Primary></>}>
    <form className="ob-form" onSubmit={(e) => { e.preventDefault(); go(); }} noValidate>
      <label><span>Company website</span><div className="ob-field" data-bad={(touched && !siteOk) || undefined}><Globe aria-hidden /><input autoFocus inputMode="url" autoComplete="url" placeholder="yourcompany.com" value={site} onChange={(e) => setSite(e.target.value)} aria-invalid={touched && !siteOk} aria-describedby="site-help" />{siteOk && <Check className="ob-ok" aria-hidden />}</div>
        {touched && !siteOk && <em id="site-help">Enter your website address, such as yourcompany.com.</em>}</label>
      <label><span>LinkedIn company page <i>Optional</i></span><div className="ob-field" data-bad={(touched && !linkOk) || undefined}><Linkedin aria-hidden /><input inputMode="url" placeholder="linkedin.com/company/yourcompany" value={link} onChange={(e) => setLink(e.target.value)} aria-invalid={touched && !linkOk} aria-describedby="li-help" />{!!link.trim() && linkOk && <Check className="ob-ok" aria-hidden />}</div>
        <em id="li-help" data-quiet={!(touched && !linkOk) || undefined}>{touched && !linkOk ? 'Use the company page, not a personal profile. It contains /company/.' : 'Adds your size, headquarters and founding year.'}</em></label>
      <button type="submit" hidden />
    </form>
  </Panel>;
  else if (stage === 'authorize') { const none = scenario === 'no_credits'; view = <Panel title={none ? 'Research needs credits' : 'Here’s what we’ll read'} helper={none ? 'This workspace has no credits yet, so nothing has been read. You can request access, or set up by hand now.' : 'Public pages only. Nothing is posted, and nobody is contacted.'}
    footer={<><Back onClick={() => setStage('start')} />{none ? <Primary onClick={useHand}>Set up by hand</Primary> : <Primary onClick={() => setStage('research')}>Authorize research</Primary>}</>}>
    <ul className="ob-reads" data-off={none || undefined}>
      <li><Globe aria-hidden /><div><b>{site.replace(/^https?:\/\//, '').replace(/\/$/, '')}</b><span>Up to 8 pages: product, pricing, customers, about</span></div><small>Firecrawl</small></li>
      {hasLi && <li><Linkedin aria-hidden /><div><b>{link.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}</b><span>Your public company profile</span></div><small>Apify</small></li>}
      <li><PenLine aria-hidden /><div><b>Company Brain draft</b><span>Written only from what was read, plus suggestions you’ll check</span></div><small>AI model</small></li>
    </ul>
    {!none && <p className="ob-limit"><span>The most this can use</span><b>{hasLi ? 10 : 9} credits</b><span>One run. We ask again before any retry.</span></p>}
  </Panel>; }
  else if (stage === 'research') {
    const both = web === 'failed' && li === 'failed'; const wrong = scenario === 'wrong_company' && li === 'done' && web === 'done' && writing === 'waiting' && !dropLinkedIn;
    const failed = !both && web !== 'reading' && li !== 'reading' && writing === 'waiting' && (web === 'failed' || li === 'failed');
    const ready = writing === 'done';
    const row = (icon: ReactNode, name: string, state: SourceState, detail: string) => <li data-state={state}><span className="ob-src">{icon}</span><div><b>{name}</b><span>{detail}</span></div>{state === 'reading' ? <Loader2 className="ob-spin" aria-label="Reading" /> : state === 'done' ? <Check className="ob-ok" aria-label="Done" /> : state === 'failed' ? <AlertCircle className="ob-warn" aria-label="Could not read" /> : <Minus aria-label="Waiting" />}</li>;
    const found = facts.filter((f) => f.evidence.some((e) => (e.source === 'website' && web === 'done') || (e.source === 'linkedin' && li === 'done')) && scenario !== 'wrong_company').slice(0, 5);
    view = <Panel title={ready ? 'Your draft is ready' : both ? 'We couldn’t read either page' : wrong ? 'Is this your company?' : failed ? `${web === 'failed' ? 'Your website' : 'LinkedIn'} couldn’t be read` : 'Reading your company'}
      helper={ready ? 'Check what we found, then confirm the suggestions.' : both ? 'The addresses may be wrong, or the sites may block readers. You can fix them or describe your company yourself.' : wrong ? 'Your website and LinkedIn page seem to describe different companies.' : failed ? 'You can continue with what we have. Anything missing becomes a short question.' : 'Usually under a minute. You can leave this page and come back.'}
      footer={ready ? <><span /><Primary onClick={() => setStage('draft')}>Review the draft</Primary></> : both ? <><Quiet onClick={() => setStage('start')}>Fix the addresses</Quiet><Primary onClick={useHand}>Describe it myself</Primary></>
        : wrong ? <><Quiet onClick={() => setStage('start')}>Change the page</Quiet><Primary onClick={() => { setDropLinkedIn(true); writeDraft(); }}>Use the website only</Primary></>
        : failed ? <><Quiet onClick={() => setStage('authorize')}>Try again</Quiet><Primary onClick={writeDraft}>Continue without it</Primary></> : undefined}>
      {wrong ? <div className="ob-two"><div><Globe aria-hidden /><b>Fieldnote</b><span>fieldnote.example</span><p>Maintenance scheduling software</p></div><div><Linkedin aria-hidden /><b>Field Note Studio</b><span>Lists fieldnotestudio.example as its website</span><p>Photography studio</p></div></div>
        : <ul className="ob-progress" aria-live="polite">
          {row(<Globe aria-hidden />, 'Website', web, web === 'done' ? (scenario === 'thin' ? 'Only the homepage could be read' : '8 pages read') : web === 'failed' ? 'The site did not answer. No credits used for unread pages' : 'Reading public pages')}
          {hasLi && row(<Linkedin aria-hidden />, 'LinkedIn', dropLinkedIn ? 'waiting' : li, dropLinkedIn ? 'Not used' : li === 'done' ? 'Company profile read' : li === 'failed' ? 'No profile was returned for this address' : 'Reading your company page')}
          {row(<PenLine aria-hidden />, 'Company Brain draft', writing, writing === 'done' ? 'Facts and suggestions kept apart' : writing === 'reading' ? 'Comparing sources and drafting' : both || failed ? 'Waiting for you' : 'Starts when reading finishes')}
        </ul>}
      {!wrong && found.length > 0 && <dl className="ob-found">{found.map((f) => <div key={f.id}><dt>{f.label}</dt><dd>{f.value}</dd></div>)}</dl>}
    </Panel>;
  }
  else if (stage === 'draft' && facts.length === 0) view = <Panel title="Describe your company" helper="A sentence or two is enough. Agentory suggests the rest for you to check."
    footer={<><Back onClick={() => setStage('start')} /><Primary disabled={byHand.trim().length < 12} onClick={() => { setTopic(0); setStage('confirm'); }}>Continue</Primary></>}>
    <textarea className="ob-input ob-area" autoFocus aria-label="What your company does and who it is for" placeholder="We make maintenance scheduling software for property managers in the UK." value={byHand} onChange={(e) => setByHand(e.target.value)} />
  </Panel>;
  else if (stage === 'draft') view = <Panel wide title={`Here’s what we learned about ${known}`} helper={conflicts.length ? `Your sources disagree on ${conflicts.length === 1 ? 'one point' : `${conflicts.length} points`}. Settle that first, then skim the rest.` : 'Every value below came from a page we read. Open one to see where.'}
    footer={<><span className="ob-note">{unsettled ? `${unsettled} to settle` : `${suggested} suggestions to confirm next`}</span><Primary disabled={unsettled > 0} onClick={() => { setTopic(0); setStage('confirm'); }}>Looks right</Primary></>}>
    {conflicts.map((c) => <fieldset key={c.id} className="ob-conflict" data-settled={!!settledValue(c.id) || undefined}><legend>{c.label}</legend><p>{c.why}</p>
      <div className="ob-options">{c.options.map((o) => <label key={o.value}><input type="radio" name={c.id} checked={settled[c.id] === o.value} onChange={() => settle(c.id, o.value)} /><span><b>{o.value}</b><q>{o.evidence.quote}</q><small><SourceIcon s={o.evidence.source} />{o.evidence.page}</small></span></label>)}</div>
      <div className="ob-inline">{c.allowBoth && <button type="button" className="ob-chip" aria-pressed={settled[c.id] === 'Both'} onClick={() => settle(c.id, 'Both')}>{settled[c.id] === 'Both' && <Check aria-hidden />}Both</button>}
        <button type="button" className="ob-chip" aria-pressed={settled[c.id] === '__own'} onClick={() => settle(c.id, '__own')}>Something else</button>
        {settled[c.id] === '__own' && <input className="ob-input" autoFocus aria-label={`${c.label} Your answer`} placeholder="Your answer" value={own[c.id] ?? ''} onChange={(e) => setOwn({ ...own, [c.id]: e.target.value })} />}</div>
    </fieldset>)}
    {(['Company', 'Product', 'Presence'] as const).map((g) => { const rows = facts.filter((f) => f.group === g); return rows.length > 0 && <div key={g} className="ob-factgroup"><h2>{g === 'Presence' ? 'Background' : g}</h2><ul>{rows.map((f) => <FactRow key={f.id} id={f.id} label={f.label} value={edits[f.id] ?? f.value} evidence={f.evidence} edited={!!edits[f.id]} onSave={(v) => setEdits({ ...edits, [f.id]: v })} />)}</ul></div>; })}
  </Panel>;
  else if (stage === 'confirm') {
    const last = topic >= TOPICS.length; const t: Topic | undefined = TOPICS[topic];
    const back = () => topic === 0 ? setStage('draft') : setTopic(topic - 1);
    const tabs = <ol className="ob-tabs" aria-label="Things to confirm">{[...TOPICS.map((x) => x.nav), 'Questions'].map((n, i) => <li key={n} aria-current={i === topic ? 'step' : undefined} data-done={(i < TOPICS.length ? confirmed.includes(TOPICS[i].id) : false) || undefined}>{n}</li>)}</ol>;
    if (last) view = <Panel title={`${questions.length} things we couldn’t find`} helper="Answer what you can. Anything left blank stays marked as unknown."
      footer={<><Back onClick={back} /><Primary onClick={() => setStage('review')}>{questions.some((x) => answers[x.id]?.trim()) ? 'Continue' : 'Skip for now'}</Primary></>}>
      {tabs}<div className="ob-form">{questions.map((x) => <label key={x.id}><span>{x.label}</span><input className="ob-input" placeholder={x.placeholder} value={answers[x.id] ?? ''} onChange={(e) => setAnswers({ ...answers, [x.id]: e.target.value })} /><em data-quiet>{x.why}</em></label>)}</div>
    </Panel>;
    else { const empty = !t.groups.some((g) => picks[g.id].length); const basis = manual || facts.length === 0 ? 'Your description. Nothing was read, so check these closely.' : scenario === 'thin' ? 'Your homepage only. Check these closely.' : t.id === 'customers' && settledValue('serves') ? 'Your answer about who you serve, and your website.' : sources.includes('website') ? t.basis : 'Your LinkedIn profile only. Check these closely.';
      view = <Panel title={t.title} helper={t.helper} footer={<><Back onClick={back} /><Primary disabled={empty} onClick={() => { setConfirmed([...new Set([...confirmed, t.id])]); setTopic(topic + 1); }}>Confirm</Primary></>}>
        {tabs}<p className="ob-basis"><PenLine aria-hidden /><span><b>Suggested by Agentory.</b> Based on: {basis}</span></p>
        {t.groups.map((g) => <Chips key={g.id} label={g.label} items={g.items} picked={picks[g.id]} single={g.single} onToggle={(v) => toggle(g.id, v, g.single)} onAdd={(v) => !picks[g.id].includes(v) && toggle(g.id, v)} />)}
      </Panel>; }
  }
  else if (stage === 'review') {
    const unknown = questions.filter((x) => !answers[x.id]?.trim());
    view = <Panel wide title={`${known === 'your company' ? 'Your' : `${known}’s`} Company Brain`} helper="All four agents will work from this. You can change it any time."
      footer={<><Back onClick={() => { setTopic(TOPICS.length); setStage('confirm'); }} /><Primary onClick={() => setStage('done')}>Activate Company Brain</Primary></>}>
      <div className="ob-sum"><section><header><h2>Company</h2><Quiet onClick={() => setStage('draft')}>Edit</Quiet></header>
        <p>{edits.description ?? facts.find((f) => f.id === 'description')?.value ?? (byHand || 'Maintenance scheduling software for property managers.')}</p>
        {conflicts.length > 0 && <p>{conflicts.map((c) => settledValue(c.id) === 'Both' ? c.options.map((o) => o.value).join(' and ') : settledValue(c.id)).filter(Boolean).join(' · ')}</p>}
        <small>{facts.length ? <><Check aria-hidden />{facts.length} values from {sources.map((s) => s === 'website' ? 'your website' : 'LinkedIn').join(' and ')}{conflicts.length > 0 && `, ${conflicts.length} settled by you`}</> : <><Check aria-hidden />Written by you</>}</small></section>
        {TOPICS.map((t, i) => <section key={t.id}><header><h2>{t.nav}</h2><Quiet onClick={() => { setTopic(i); setStage('confirm'); }}>Edit</Quiet></header>
          {t.groups.map((g) => picks[g.id].length > 0 && <p key={g.id}>{picks[g.id].join(', ')}</p>)}<small><Check aria-hidden />Confirmed by you</small></section>)}
        <section><header><h2>Still unknown</h2>{unknown.length > 0 && <Quiet onClick={() => { setTopic(TOPICS.length); setStage('confirm'); }}>Add</Quiet>}</header>
          {unknown.length ? <><p>{unknown.map((x) => ({ best: 'Best customers', why: 'Why customers pick you', size: 'Company size', product: 'Main features' }[x.id])).join(', ')}</p><small><Minus aria-hidden />Agents won’t guess these</small></> : <><p>Nothing. Every question is answered.</p><small><Check aria-hidden />Complete</small></>}</section></div>
    </Panel>;
  }
  else view = <Panel title="Your team knows your business" helper="ATLAS, LISA, ORION and LYRA now work from the same Company Brain."
    footer={<><Quiet onClick={() => setStage('review')}>View Company Brain</Quiet><Primary onClick={() => reset(scenario)}>{picks.goal[0] ?? 'Open the dashboard'}</Primary></>}>
    <div className="ob-team">{([['ATLAS', 'Finds companies that fit', atlas], ['LISA', 'Watches your buying signals', lisa], ['ORION', 'Drafts outreach in context', orion], ['LYRA', 'Creates content for buyers', lyra]] as const).map(([n, d, src]) => <figure key={n}><img src={src} alt="" /><figcaption><b>{n}</b><span>{d}</span></figcaption></figure>)}</div>
    <p className="ob-note">Nothing has started. Each agent asks before paid work.</p>
  </Panel>;

  const step = STEP_OF[stage];
  return <><AmbientBackdrop />
    <div className="ob-page">
      <header className="ob-top"><b>Agentory</b>{stage !== 'done' && <ol aria-label="Setup progress">{STEPS.map((s, i) => <li key={s} data-state={i < step ? 'done' : i === step ? 'now' : 'next'} aria-current={i === step ? 'step' : undefined}><span>{s}</span></li>)}</ol>}</header>
      <main key={stage + topic}>{view}</main>
      <aside className="ob-proto"><b>Offline prototype</b><span>Always shows Fieldnote, a made-up company. Nothing is read, saved or sent.</span>
        <label>Situation<select value={scenario} onChange={(e) => reset(e.target.value as ScenarioId)}>{SCENARIOS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select></label>
        <button type="button" onClick={() => { setSite('fieldnote.example'); setLink('linkedin.com/company/fieldnote-example'); }}>Fill sample links</button></aside>
    </div></>;
}
createRoot(document.getElementById('root')!).render(<App />);

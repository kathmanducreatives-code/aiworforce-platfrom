// Company components: the intelligence card, the interactive comparison table, the contact card and the
// contextual Company Intelligence panel. All read the ONE shared company record by `account_id`.
import { Fragment, useId, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronRight, ExternalLink, Search, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { Company, Contact, Qualification } from './contract';
import { useIntelligence, type CompanyTab } from './context';
import {
  EntityRef, EvidenceRefs, FactValue, KV, Section, Status, VerificationMark, agentName, day, Empty, type Tone,
} from './primitives';
import { SignalCard } from './signals';
import { EvidenceRow } from './evidence';


const Q: Record<Qualification, { label: string; tone: Tone }> = {
  qualified: { label: 'Qualified', tone: 'positive' },
  pending: { label: 'Needs verification', tone: 'attention' },
  rejected: { label: 'Not a fit', tone: 'muted' },
  not_assessed: { label: 'Not assessed', tone: 'neutral' },
};
export const qualificationLabel = (q: Qualification) => Q[q].label;
export function QualificationMark({ q }: { q: Qualification }) {
  return <Status tone={Q[q].tone}>{Q[q].label}</Status>;
}

/** A stored score is preliminary and says so; only a verified score reads as an assessment. */
export function ScoreValue({ score, compact }: { score: Company['score']; compact?: boolean }) {
  if (!score) return <span className="ix-unknown">No score</span>;
  return (
    <span className="ix-score" data-basis={score.basis} title={score.basis === 'stored' ? 'Stored preliminary fit score — not verified' : 'Score after verification'}>
      <span className="ix-num">{score.value}</span>
      {!compact && <span className="ix-score__basis">{score.basis === 'stored' ? 'Preliminary' : 'Verified'}</span>}
      {compact && score.basis === 'stored' && <span className="ix-score__basis" aria-label="preliminary">prelim.</span>}
    </span>
  );
}

// ─── Component 1 · Company Intelligence Card ──────────────────────────────────────────────────────────
export function CompanyCard({ account_id }: { account_id: string }) {
  const { data, open } = useIntelligence();
  const c = data.companies[account_id];
  if (!c) return <Empty>This company is not in the workspace.</Empty>;
  const signals = c.signal_ids.map((id) => data.signals[id]).filter(Boolean);
  const contacts = c.contact_ids.map((id) => data.contacts[id]).filter(Boolean);
  const meta = [c.industry && c.industry.value, c.location && c.location.value, c.employees && `${c.employees.value} employees`].filter(Boolean);
  return (
    <article className="ix-company" aria-label={c.name}>
      <header className="ix-company__head">
        <div className="min-w-0">
          <h4 className="ix-company__name"><EntityRef account_id={c.account_id} /></h4>
          <p className="ix-company__meta">
            {meta.length ? meta.join(' · ') : <span className="ix-unknown">Industry, location and size unknown</span>}
            {c.domain && <span className="ix-mono"> · {c.domain}</span>}
          </p>
        </div>
        <div className="ix-company__score">
          <ScoreValue score={c.score} />
          <QualificationMark q={c.qualification} />
        </div>
      </header>
      {c.why && <p className="ix-company__why"><span className="ix-interp">Why it matters</span>{c.why}</p>}
      {(signals.length > 0 || contacts.length > 0 || c.missing.length > 0) && (
        <dl className="ix-company__facts">
          {signals.length > 0 && (
            <div><dt>Signals</dt><dd>{signals.slice(0, 2).map((s) => s.title).join('; ')}{signals.length > 2 && ` +${signals.length - 2}`}</dd></div>
          )}
          <div>
            <dt>Decision-makers</dt>
            <dd>{contacts.length ? contacts.map((p) => (p.name ? `${p.name}, ${p.role}` : `${p.role} (not identified)`)).join('; ') : <span className="ix-unknown">None identified</span>}</dd>
          </div>
          {c.missing.length > 0 && (<div><dt>Missing</dt><dd className="ix-missing">{c.missing.join(' · ')}</dd></div>)}
        </dl>
      )}
      <footer className="ix-company__foot">
        <button type="button" className="ix-link" onClick={(e) => open({ kind: 'company', account_id }, e.currentTarget)}>
          Open company intelligence <ChevronRight aria-hidden className="h-3.5 w-3.5" />
        </button>
        {c.evidence.length > 0 && <span className="ix-foot-meta">{c.evidence.length} source{c.evidence.length === 1 ? '' : 's'}</span>}
      </footer>
    </article>
  );
}

// ─── Component 2 · Interactive Company Comparison Table ──────────────────────────────────────────────
type SortKey = 'rank' | 'name' | 'score' | 'qualification' | 'evidence' | 'signals';
const Q_ORDER: Record<Qualification, number> = { qualified: 0, pending: 1, not_assessed: 2, rejected: 3 };

export function CompanyTable({ account_ids, ranked, title, basis }: { account_ids: string[]; ranked: boolean; title: string; basis: string }) {
  const { data, open, current } = useIntelligence();
  const rows = account_ids.map((id, i) => ({ rank: i + 1, c: data.companies[id] as Company | undefined, id }));
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'rank', dir: 1 });
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Qualification | 'all'>('all');
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const searchId = useId();

  const counts = useMemo(() => {
    const m: Partial<Record<Qualification, number>> = {};
    rows.forEach((r) => { if (r.c) m[r.c.qualification] = (m[r.c.qualification] ?? 0) + 1; });
    return m;
  }, [rows]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = rows.filter((r) => {
      if (!r.c) return true; // a missing record is shown as missing, never dropped
      if (filter !== 'all' && r.c.qualification !== filter) return false;
      if (q && !`${r.c.name} ${r.c.domain ?? ''} ${r.c.industry?.value ?? ''} ${r.c.location?.value ?? ''}`.toLowerCase().includes(q)) return false;
      return true;
    });
    const val = (r: (typeof rows)[number]): number | string => {
      const c = r.c;
      if (!c) return Number.POSITIVE_INFINITY;
      switch (sort.key) {
        case 'rank': return r.rank;
        case 'name': return c.name.toLowerCase();
        case 'score': return c.score ? -c.score.value : 1;
        case 'qualification': return Q_ORDER[c.qualification];
        case 'evidence': return -c.evidence.length;
        case 'signals': return -c.signal_ids.length;
      }
    };
    return [...list].sort((a, b) => {
      const x = val(a), y = val(b);
      const d = x < y ? -1 : x > y ? 1 : 0;
      return (d || a.rank - b.rank) * sort.dir;
    });
  }, [rows, query, filter, sort]);

  const hidden = rows.length - shown.length;
  const toggle = (id: string) => setExpanded((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const th = (key: SortKey, label: string, cls?: string, prio?: number) => {
    const active = sort.key === key;
    return (
      <th scope="col" className={cls} data-prio={prio} aria-sort={active ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
        <button type="button" className="ix-th" onClick={() => setSort((s) => ({ key, dir: s.key === key ? ((-s.dir) as 1 | -1) : 1 }))}>
          {label}
          {active ? (sort.dir === 1 ? <ArrowUp aria-hidden /> : <ArrowDown aria-hidden />) : <span className="ix-th__gap" aria-hidden />}
        </button>
      </th>
    );
  };

  return (
    <Section wide title={title} aside={<span className="ix-foot-meta">{basis}</span>}>
      <div className="ix-tabletools">
        <label className="ix-search" htmlFor={searchId}>
          <Search aria-hidden />
          <input id={searchId} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search companies" aria-label="Search companies in this result" />
          {query && <button type="button" onClick={() => setQuery('')} aria-label="Clear search"><X aria-hidden /></button>}
        </label>
        <div className="ix-segs" role="group" aria-label="Filter by qualification">
          {(['all', 'qualified', 'pending', 'not_assessed', 'rejected'] as const).filter((k) => k === 'all' || counts[k]).map((k) => (
            <button key={k} type="button" className="ix-seg" aria-pressed={filter === k} onClick={() => setFilter(k)}>
              {k === 'all' ? 'All' : Q[k].label}<span className="ix-num">{k === 'all' ? rows.length : counts[k]}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="ix-tablewrap">
        <table className="ix-table">
          <thead>
            <tr>
              <th scope="col" className="ix-col-x"><span className="sr-only">Expand</span></th>
              {ranked && th('rank', '#', 'ix-col-rank')}
              {th('name', 'Company', 'ix-col-name')}
              {th('score', 'Fit score', 'ix-col-num')}
              {th('qualification', 'Qualification', undefined, 1)}
              {th('signals', 'Signals', 'ix-col-num', 3)}
              {th('evidence', 'Evidence', undefined, 2)}
            </tr>
          </thead>
          <tbody>
            {shown.map(({ rank, c, id }) => {
              if (!c) {
                return (
                  <tr key={id} className="ix-row ix-row--missing">
                    <td />{ranked && <td className="ix-num">{rank}</td>}
                    <td colSpan={5}><span className="ix-unknown">Record {id} is not available in this workspace</span></td>
                  </tr>
                );
              }
              const open1 = expanded.has(id);
              const selected = current?.kind === 'company' && current.account_id === id;
              return (
                <Fragment key={id}>
                  <tr className={cn('ix-row', selected && 'is-selected', open1 && 'is-open')}>
                    <td className="ix-col-x">
                      <button type="button" className="ix-expand" aria-expanded={open1} aria-controls={`ix-row-${id}`} aria-label={`${open1 ? 'Collapse' : 'Expand'} ${c.name}`} onClick={() => toggle(id)}>
                        <ChevronRight aria-hidden />
                      </button>
                    </td>
                    {ranked && <td className="ix-col-rank ix-num">{rank}</td>}
                    <td className="ix-col-name">
                      <button type="button" className="ix-rowname" onClick={(e) => open({ kind: 'company', account_id: id }, e.currentTarget)} aria-label={`Open ${c.name} intelligence`}>
                        {c.name}
                      </button>
                      <span className="ix-rowsub">{[c.industry?.value, c.location?.value].filter(Boolean).join(' · ') || 'Industry and location unknown'}</span>
                    </td>
                    <td className="ix-col-num"><ScoreValue score={c.score} compact /></td>
                    <td data-prio={1}><QualificationMark q={c.qualification} /></td>
                    <td className="ix-col-num ix-num" data-prio={3}>{c.signal_ids.length || <span className="ix-unknown">0</span>}</td>
                    <td data-prio={2}>
                      <span className="ix-evbar" aria-label={`${c.evidence.length} sources, ${c.missing.length} gaps`}>
                        <span className="ix-num">{c.evidence.length}</span> src
                        {c.missing.length > 0 && <span className="ix-gap">· {c.missing.length} gap{c.missing.length === 1 ? '' : 's'}</span>}
                      </span>
                    </td>
                  </tr>
                  {open1 && (
                    <tr className="ix-row-detail" id={`ix-row-${id}`}>
                      <td />
                      <td colSpan={ranked ? 6 : 5}>
                        <div className="ix-rowdetail">
                          {c.why && <p><span className="ix-interp">Why it matters</span>{c.why}</p>}
                          <div className="ix-rowdetail__grid">
                            <KV items={[
                              { k: 'Employees', v: <FactValue fact={c.employees} /> },
                              { k: 'Location', v: <FactValue fact={c.location} /> },
                              { k: 'Industry', v: <FactValue fact={c.industry} /> },
                            ]} />
                            <div>
                              <p className="ix-label">Missing evidence</p>
                              {c.missing.length ? <ul className="ix-dashlist">{c.missing.map((m) => <li key={m}>{m}</li>)}</ul> : <p className="ix-quiet">Nothing outstanding</p>}
                            </div>
                          </div>
                          <button type="button" className="ix-link" onClick={(e) => open({ kind: 'company', account_id: id }, e.currentTarget)}>Open company intelligence <ChevronRight aria-hidden className="h-3.5 w-3.5" /></button>
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="ix-tablefoot" aria-live="polite">
        Showing <span className="ix-num">{shown.length}</span> of <span className="ix-num">{rows.length}</span>
        {hidden > 0 && <> · {hidden} hidden by {query ? 'search' : 'filter'} — <button type="button" className="ix-link" onClick={() => { setQuery(''); setFilter('all'); }}>show all</button></>}
        {ranked && sort.key !== 'rank' && <> · ranking order kept in the # column</>}
      </p>
    </Section>
  );
}

// ─── Component 4 · Contact and Decision-Maker Card ───────────────────────────────────────────────────
export function ContactCard({ contact, showCompany = true }: { contact: Contact; showCompany?: boolean }) {
  return (
    <article className="ix-contact" aria-label={contact.name ?? contact.role}>
      <div className="ix-contact__id">
        <span className="ix-contact__initial" aria-hidden>{contact.name ? contact.name.split(' ').map((p) => p[0]).slice(0, 2).join('') : '?'}</span>
        <div className="min-w-0">
          <p className="ix-contact__name">{contact.name ?? <span className="ix-unknown">Person not identified</span>}</p>
          <p className="ix-contact__role">{contact.role}{showCompany && <> · <EntityRef account_id={contact.account_id} /></>}</p>
        </div>
        <VerificationMark status={contact.verification} className="ml-auto" />
      </div>
      {contact.relevance && <p className="ix-contact__rel"><span className="ix-interp">Buyer relevance</span>{contact.relevance}</p>}
      <dl className="ix-contact__ch">
        <div><dt>Profile</dt><dd>{contact.profile_url ? <a className="ix-link" href={contact.profile_url} target="_blank" rel="noopener noreferrer">Professional profile <ExternalLink aria-hidden className="h-3 w-3" /></a> : <span className="ix-unknown">Not found</span>}</dd></div>
        <div><dt>Email</dt><dd>{contact.email ? <><span className="ix-mono">{contact.email.value}</span> <VerificationMark status={contact.email.status} /></> : <span className="ix-unknown">Not available</span>}</dd></div>
        <div><dt>Phone</dt><dd>{contact.phone ? <span className="ix-mono">{contact.phone.value}</span> : <span className="ix-unknown">Not available</span>}</dd></div>
      </dl>
      {contact.evidence.length > 0 && <p className="ix-foot-meta">Sources <EvidenceRefs refs={contact.evidence} /></p>}
    </article>
  );
}

// ─── Component 3 · Company Intelligence Panel ────────────────────────────────────────────────────────
const TABS: { id: CompanyTab; label: string }[] = [
  { id: 'overview', label: 'Overview' }, { id: 'people', label: 'People' }, { id: 'signals', label: 'Signals' },
  { id: 'evidence', label: 'Evidence' }, { id: 'activity', label: 'Activity' },
];

export function CompanyPanelBody({ account_id, tab, onTab }: { account_id: string; tab: CompanyTab; onTab: (t: CompanyTab) => void }) {
  const { data } = useIntelligence();
  const c = data.companies[account_id];
  const base = useId();
  if (!c) return <Empty>This company is not in the workspace.</Empty>;
  const signals = c.signal_ids.map((id) => data.signals[id]).filter(Boolean);
  const contacts = c.contact_ids.map((id) => data.contacts[id]).filter(Boolean);
  const known = [
    c.industry && { k: 'Industry', f: c.industry }, c.location && { k: 'Location', f: c.location }, c.employees && { k: 'Employees', f: c.employees },
  ].filter(Boolean) as { k: string; f: NonNullable<Company['industry']> }[];
  const unknown = [!c.industry && 'Industry', !c.location && 'Location', !c.employees && 'Company size'].filter(Boolean) as string[];
  const counts: Partial<Record<CompanyTab, number>> = { people: contacts.length, signals: signals.length, evidence: c.evidence.length, activity: c.activity.length };

  const onKey = (e: React.KeyboardEvent) => {
    const i = TABS.findIndex((t) => t.id === tab);
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      const n = TABS[(i + (e.key === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length].id;
      onTab(n);
      requestAnimationFrame(() => document.getElementById(`${base}-tab-${n}`)?.focus());
    }
  };

  return (
    <div className="ix-cpanel">
      <header className="ix-cpanel__head">
        <p className="ix-cpanel__eyebrow">Company intelligence</p>
        <h2 className="ix-cpanel__name">{c.name}</h2>
        <p className="ix-cpanel__meta">
          {c.domain && <span className="ix-mono">{c.domain}</span>}
          <QualificationMark q={c.qualification} />
          <ScoreValue score={c.score} />
        </p>
      </header>
      <div className="ix-tabs" role="tablist" aria-label={`${c.name} sections`} onKeyDown={onKey}>
        {TABS.map((t) => (
          <button key={t.id} id={`${base}-tab-${t.id}`} role="tab" type="button" aria-selected={tab === t.id} aria-controls={`${base}-panel`}
            tabIndex={tab === t.id ? 0 : -1} className="ix-tab" onClick={() => onTab(t.id)}>
            {t.label}{counts[t.id] ? <span className="ix-num">{counts[t.id]}</span> : null}
          </button>
        ))}
      </div>
      <div className="ix-cpanel__body" role="tabpanel" id={`${base}-panel`} aria-labelledby={`${base}-tab-${tab}`} tabIndex={0}>
        {tab === 'overview' && (
          <div className="ix-stack">
            <div>
              <p className="ix-label">What they do</p>
              {c.description ? <p className="ix-read"><FactValue fact={c.description} /></p> : <p className="ix-unknown">No description on record.</p>}
            </div>
            {c.why && (<div><p className="ix-label">Why it is commercially relevant <span className="ix-interp-tag">Interpretation</span></p><p className="ix-read">{c.why}</p></div>)}
            <div>
              <p className="ix-label">What we know</p>
              {known.length ? <KV items={known.map((k) => ({ k: k.k, v: <FactValue fact={k.f} /> }))} /> : <p className="ix-unknown">No firmographics verified yet.</p>}
            </div>
            <div>
              <p className="ix-label">What remains unverified</p>
              {unknown.length + c.missing.length > 0
                ? <ul className="ix-dashlist">{unknown.map((u) => <li key={u}>{u} — unknown</li>)}{c.missing.map((m) => <li key={m}>{m}</li>)}</ul>
                : <p className="ix-quiet">Nothing outstanding.</p>}
            </div>
            <div>
              <p className="ix-label">Buying signals</p>
              {signals.length ? <ul className="ix-plainlist">{signals.map((s) => <li key={s.id}>{s.title} <span className="ix-foot-meta">{day(s.announced)}</span></li>)}</ul> : <p className="ix-quiet">None recorded.</p>}
            </div>
            <div>
              <p className="ix-label">Known decision-makers</p>
              {contacts.length ? <ul className="ix-plainlist">{contacts.map((p) => <li key={p.id}>{p.name ?? <span className="ix-unknown">Not identified</span>} · {p.role}</li>)}</ul> : <p className="ix-quiet">None identified.</p>}
            </div>
            <div className="ix-next">
              <p className="ix-label">Suggested next step</p>
              <p className="ix-read">{c.qualification === 'qualified'
                ? contacts.some((p) => p.name) ? 'Ask LYRA to draft outreach to the identified decision-maker.' : 'Ask ATLAS to identify the decision-maker.'
                : c.missing.length ? `Ask ATLAS to verify: ${c.missing[0].toLowerCase()}.` : 'Ask ORION for a commercial assessment.'}</p>
            </div>
          </div>
        )}
        {tab === 'people' && (contacts.length ? <div className="ix-stack">{contacts.map((p) => <ContactCard key={p.id} contact={p} showCompany={false} />)}</div> : <Empty>No decision-makers identified. ATLAS can research them after approval.</Empty>)}
        {tab === 'signals' && (signals.length ? <div className="ix-stack">{signals.map((s) => <SignalCard key={s.id} signal={s} compact />)}</div> : <Empty>No buying signals recorded for this company.</Empty>)}
        {tab === 'evidence' && (c.evidence.length ? <div className="ix-stack ix-stack--tight">{c.evidence.map((r) => data.evidence[r] && <EvidenceRow key={r} item={data.evidence[r]} defaultOpen={false} />)}</div> : <Empty>No sources yet. Every fact above is unverified.</Empty>)}
        {tab === 'activity' && (c.activity.length ? (
          <ol className="ix-activity">{c.activity.map((a, i) => (<li key={i}><time className="ix-mono">{day(a.at)}</time><span>{a.text}</span><span className="ix-foot-meta">{agentName(a.agent)}</span></li>))}</ol>
        ) : <Empty>No activity yet.</Empty>)}
      </div>
    </div>
  );
}

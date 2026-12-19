// Commercial assessment (8), goal progress (9) and intelligence charts (10).
// Charts are plain HTML bars: every value is a focusable element with an exact label, so hover and keyboard
// show the same tooltip. Neutral silver for ordinary data; emerald only for verified / positive data.
import { useState, type ReactNode } from 'react';
import { Check, Minus, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { Block, ChartSpec } from './contract';
import { EntityRef, EvidenceRefs, Section, Empty } from './primitives';

type Assessment = Extract<Block, { type: 'commercial_assessment' }>;
type Goal = Extract<Block, { type: 'goal_progress' }>;

export function CommercialAssessment({ a }: { a: Assessment }) {
  return (
    <Section title={<>Commercial assessment · <EntityRef account_id={a.account_id} /></>}>
      <p className="ix-assess__lead">{a.relevance}</p>
      <div className="ix-assess">
        <div className="ix-assess__col">
          <p className="ix-label">Established facts</p>
          <ul className="ix-plainlist">{a.facts.map((f) => <li key={f.text}>{f.text} <EvidenceRefs refs={f.evidence} /></li>)}</ul>
          {a.trigger && (<><p className="ix-label">Buying trigger</p><p className="ix-read">{a.trigger.text} <EvidenceRefs refs={a.trigger.evidence} /></p></>)}
        </div>
        <div className="ix-assess__col">
          <p className="ix-label">ORION's interpretation <span className="ix-interp-tag">Not verified</span></p>
          <ul className="ix-plainlist ix-plainlist--interp">{a.interpretations.map((t) => <li key={t}>{t}</li>)}</ul>
        </div>
      </div>
      <p className="ix-label">ICP alignment</p>
      <ul className="ix-icp">
        {a.icp.map((c) => (
          <li key={c.criterion} data-met={c.met}>
            {c.met === 'yes' ? <Check aria-hidden /> : c.met === 'no' ? <X aria-hidden /> : <Minus aria-hidden />}
            <span>{c.criterion}</span>
            <span className="ix-icp__state">{c.met === 'yes' ? 'Meets' : c.met === 'no' ? 'Does not meet' : 'Unknown'}</span>
            {c.evidence && <EvidenceRefs refs={c.evidence} />}
          </li>
        ))}
      </ul>
      {a.uncertainties.length > 0 && (<><p className="ix-label">Key uncertainties</p><ul className="ix-dashlist">{a.uncertainties.map((u) => <li key={u}>{u}</li>)}</ul></>)}
      <div className="ix-next"><p className="ix-label">Recommended next step</p><p className="ix-read">{a.next}</p></div>
    </Section>
  );
}

export function GoalProgress({ g }: { g: Goal }) {
  const comparable = g.target && g.measured && g.target.unit === g.measured.unit;
  const pct = comparable ? Math.min(100, (g.measured!.value / g.target!.value) * 100) : null;
  return (
    <Section title="Goal progress">
      <p className="ix-goal__obj">{g.objective}</p>
      <div className="ix-goal">
        <div>
          <p className="ix-label">Target</p>
          {g.target ? <p className="ix-goal__num"><span className="ix-num">{g.target.value}</span> {g.target.unit} <span className="ix-foot-meta">by {g.target.by}</span></p> : <p className="ix-unknown">No target set in Company Brain</p>}
        </div>
        <div>
          <p className="ix-label">Measured</p>
          {g.measured ? <p className="ix-goal__num"><span className="ix-num">{g.measured.value}</span> {g.measured.unit} <span className="ix-foot-meta">{g.measured.source}</span></p> : <p className="ix-unknown">Not measured — no closed-won data connected</p>}
        </div>
        <div>
          <p className="ix-label">Remaining</p>
          {comparable ? <p className="ix-goal__num"><span className="ix-num">{Math.max(0, g.target!.value - g.measured!.value)}</span> {g.target!.unit}</p> : <p className="ix-unknown">Cannot be calculated</p>}
        </div>
      </div>
      {pct !== null && (
        <div className="ix-meter" role="meter" aria-valuemin={0} aria-valuemax={g.target!.value} aria-valuenow={g.measured!.value} aria-label="Progress toward target">
          <span style={{ width: `${pct}%` }} />
        </div>
      )}
      <p className="ix-label">Leading indicators <span className="ix-interp-tag">Not customers</span></p>
      <dl className="ix-leading">
        {g.leading.map((l) => (
          <div key={l.label}><dt>{l.label}</dt><dd>{l.value === null ? <span className="ix-unknown">Unknown</span> : <><span className="ix-num">{l.value}</span> {l.unit}</>}{l.note && <span className="ix-foot-meta"> · {l.note}</span>}</dd></div>
        ))}
      </dl>
      {g.bottleneck && <div className="ix-next"><p className="ix-label">Main bottleneck</p><p className="ix-read">{g.bottleneck}</p></div>}
    </Section>
  );
}

// ─── Charts ──────────────────────────────────────────────────────────────────────────────────────────
function Bar({ label, value, max, tone, unit, suffix }: { label: string; value: number; max: number; tone: 'data' | 'positive' | 'attention' | 'muted'; unit: string; suffix?: ReactNode }) {
  const [tip, setTip] = useState(false);
  const w = max > 0 ? (value / max) * 100 : 0;
  return (
    <div className="ix-hbar">
      <span className="ix-hbar__label">{label}</span>
      <span className="ix-hbar__track">
        <button type="button" className="ix-hbar__fill" data-tone={tone} style={{ width: `${Math.max(w, value > 0 ? 1.5 : 0)}%` }}
          aria-label={`${label}: ${value} ${unit}`} onMouseEnter={() => setTip(true)} onMouseLeave={() => setTip(false)} onFocus={() => setTip(true)} onBlur={() => setTip(false)}>
          {tip && <span className="ix-tip" role="tooltip">{label} · <b>{value}</b> {unit}</span>}
        </button>
      </span>
      <span className="ix-hbar__val ix-num">{value}{suffix}</span>
    </div>
  );
}

export function Chart({ spec }: { spec: ChartSpec }) {
  if (spec.kind === 'distribution') {
    const total = spec.bins.reduce((s, b) => s + b.count, 0);
    const max = Math.max(...spec.bins.map((b) => b.count));
    return (
      <Section title={spec.title} aside={<span className="ix-foot-meta">{total} {spec.unit}</span>}>
        {total === 0 ? <Empty>No scored companies yet.</Empty> : (
          <div className="ix-cols" role="list">
            {spec.bins.map((b) => (
              <ColBar key={b.label} label={b.label} value={b.count} max={max} unit={spec.unit} />
            ))}
          </div>
        )}
        {spec.note && <p className="ix-chartnote">{spec.note}</p>}
      </Section>
    );
  }
  if (spec.kind === 'states') {
    const total = spec.states.reduce((s, b) => s + b.count, 0);
    return (
      <Section title={spec.title} aside={<span className="ix-foot-meta">{total} companies</span>}>
        {total === 0 ? <Empty>No companies in the workspace yet.</Empty> : (<>
          <div className="ix-stack-bar" role="img" aria-label={spec.states.map((s) => `${s.label} ${s.count}`).join(', ')}>
            {spec.states.filter((s) => s.count > 0).map((s) => <span key={s.label} data-tone={s.tone} style={{ flexGrow: s.count }} title={`${s.label}: ${s.count}`} />)}
          </div>
          <ul className="ix-stack-legend">
            {spec.states.map((s) => (<li key={s.label} data-tone={s.tone}><span aria-hidden /> {s.label} <b className="ix-num">{s.count}</b> <span className="ix-foot-meta">{Math.round((s.count / total) * 100)}%</span></li>))}
          </ul>
        </>)}
      </Section>
    );
  }
  if (spec.kind === 'activity') {
    const max = Math.max(...spec.series.map((b) => b.value ?? 0), 1);
    return (
      <Section title={spec.title} aside={<span className="ix-foot-meta">{spec.series.reduce((s, b) => s + (b.value ?? 0), 0)} {spec.unit}</span>}>
        <div className="ix-cols ix-cols--dense" role="list">
          {spec.series.map((b) => b.value === null
            ? <div key={b.label} className="ix-col is-unmonitored" role="listitem" aria-label={`${b.label}: not monitored`}><span className="ix-col__val">—</span><span className="ix-col__track"><span className="ix-col__none" /></span><span className="ix-col__label">{b.label}</span></div>
            : <ColBar key={b.label} label={b.label} value={b.value} max={max} unit={spec.unit} />)}
        </div>
        {spec.note && <p className="ix-chartnote">{spec.note}</p>}
      </Section>
    );
  }
  if (spec.kind === 'comparison') {
    const max = 100;
    return (
      <Section title={spec.title} aside={<span className="ix-legend"><span className="ix-legend__sw" data-tone="data" />Preliminary<span className="ix-legend__sw" data-tone="positive" />Verified</span>}>
        <div className="ix-hbars">
          {spec.rows.map((r) => r.value === null
            ? <div key={r.label} className="ix-hbar"><span className="ix-hbar__label">{r.label}</span><span className="ix-hbar__track" /><span className="ix-hbar__val ix-unknown">—</span></div>
            : <Bar key={r.label} label={r.label} value={r.value} max={max} tone={r.basis === 'verified' ? 'positive' : 'data'} unit={spec.unit} />)}
        </div>
      </Section>
    );
  }
  // outcomes
  return (
    <Section title={spec.title} aside={<span className="ix-legend"><span className="ix-legend__sw" data-tone="positive" />Completed<span className="ix-legend__sw" data-tone="attention" />Failed<span className="ix-legend__sw" data-tone="muted" />Cancelled</span>}>
      <div className="ix-outcomes">
        {spec.rows.map((r) => {
          const t = r.completed + r.failed + r.cancelled;
          return (
            <div key={r.label} className="ix-outcome">
              <span className="ix-hbar__label">{r.label}</span>
              <span className="ix-stack-bar ix-stack-bar--thin" role="img" aria-label={`${r.label}: ${r.completed} completed, ${r.failed} failed, ${r.cancelled} cancelled`}>
                {t === 0 ? <span data-tone="empty" style={{ flexGrow: 1 }} /> : (<>
                  {r.completed > 0 && <span data-tone="positive" style={{ flexGrow: r.completed }} />}
                  {r.failed > 0 && <span data-tone="attention" style={{ flexGrow: r.failed }} />}
                  {r.cancelled > 0 && <span data-tone="muted" style={{ flexGrow: r.cancelled }} />}
                </>)}
              </span>
              <span className="ix-hbar__val ix-num">{t === 0 ? <span className="ix-unknown">none</span> : `${r.completed}/${t}`}</span>
            </div>
          );
        })}
      </div>
    </Section>
  );
}

function ColBar({ label, value, max, unit }: { label: string; value: number; max: number; unit: string }) {
  const [tip, setTip] = useState(false);
  const h = max > 0 ? (value / max) * 100 : 0;
  return (
    <div className="ix-col" role="listitem">
      <span className="ix-col__val ix-num">{value}</span>
      <span className="ix-col__track">
        <button type="button" className={cn('ix-col__fill', value === 0 && 'is-zero')} style={{ height: `${value > 0 ? Math.max(h, 2) : 0}%` }}
          aria-label={`${label}: ${value} ${unit}`} onMouseEnter={() => setTip(true)} onMouseLeave={() => setTip(false)} onFocus={() => setTip(true)} onBlur={() => setTip(false)}>
          {tip && <span className="ix-tip" role="tooltip">{label} · <b>{value}</b> {unit}</span>}
        </button>
      </span>
      <span className="ix-col__label">{label}</span>
    </div>
  );
}

// Approval surfaces: LISA monitoring plan (11), ATLAS verification plan (12), workforce mission (13) and
// the credit and cost breakdown (14). In the prototype every approval reports to `simulate` and nothing runs.
import { useMemo, useState } from 'react';
import { ArrowRight, Check, CircleDashed, Lock, Pause, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { CostLine, MissionTask, MonitoringPlan as MP, VerificationPlanView } from './contract';
import { useIntelligence } from './context';
import { AgentMark, EntityRef, Section, Status, Surface, agentName, usd, type Tone } from './primitives';

function ApprovalBar({ state, primary, secondary, note, onApprove }: { state: 'draft' | 'awaiting_approval' | 'approved' | 'paused' | 'required' | 'granted'; primary: string; secondary?: string[]; note: string; onApprove: () => void }) {
  const done = state === 'approved' || state === 'granted';
  return (
    <div className="ix-approve">
      <p className="ix-approve__state">
        {done ? <Status tone="positive">Approved</Status> : state === 'paused' ? <Status tone="muted">Paused</Status> : <Status tone="attention">{state === 'draft' ? 'Draft · not approved' : 'Awaiting your approval'}</Status>}
        <span className="ix-foot-meta">{note}</span>
      </p>
      {!done && (
        <div className="ix-approve__actions">
          {secondary?.map((s) => <button key={s} type="button" className="ix-btn ix-btn--quiet">{s}</button>)}
          <button type="button" className="ix-btn ix-btn--primary" onClick={onApprove}>{primary}</button>
        </div>
      )}
    </div>
  );
}

// ─── Component 11 · LISA Monitoring Plan ─────────────────────────────────────────────────────────────
export function MonitoringPlan({ plan }: { plan: MP }) {
  const { simulate } = useIntelligence();
  const [state, setState] = useState(plan.state);
  return (
    <Surface glass className="ix-plan" label="LISA monitoring plan">
      <header className="ix-plan__head">
        <AgentMark agent="lisa" size="xs" />
        <p className="ix-plan__kind">Monitoring plan</p>
        <span className="ix-plan__cost"><span className="ix-num">≤ {usd(plan.cost.cap_usd)}</span> per run</span>
      </header>
      <h3 className="ix-plan__title">{plan.objective}</h3>
      <p className="ix-plan__scope">{plan.scope}</p>

      <div className="ix-plan__grid">
        <div className="ix-plan__col" data-kind="include">
          <p className="ix-plan__colhead"><Check aria-hidden /> Will look for</p>
          <ul>{plan.categories.map((c) => <li key={c}>{c}</li>)}</ul>
        </div>
        <div className="ix-plan__col" data-kind="exclude">
          <p className="ix-plan__colhead"><X aria-hidden /> Will not include</p>
          <ul>{plan.exclusions.map((c) => <li key={c}>{c}</li>)}</ul>
        </div>
        <div className="ix-plan__col" data-kind="evidence">
          <p className="ix-plan__colhead"><Lock aria-hidden /> Counts only with</p>
          <ul>{plan.evidence.map((c) => <li key={c}>{c}</li>)}</ul>
        </div>
      </div>

      <dl className="ix-plan__facts">
        <div><dt>Geography</dt><dd>{plan.geography.join(', ')}</dd></div>
        <div><dt>Industry</dt><dd>{plan.industry.join(', ')}</dd></div>
        <div><dt>Company size</dt><dd>{plan.companySize ?? <span className="ix-unknown">Any</span>}</dd></div>
        <div><dt>Time window</dt><dd>{plan.window}</dd></div>
        <div><dt>Frequency</dt><dd>{plan.frequency}</dd></div>
      </dl>

      <div className="ix-plan__limits" aria-label="Limits per run">
        <div><span className="ix-num">{plan.limits.searches}</span><span>searches</span></div>
        <div><span className="ix-num">{plan.limits.reads}</span><span>pages read</span></div>
        <div><span className="ix-num">{plan.limits.results}</span><span>results kept</span></div>
        <div><span className="ix-num">{usd(plan.cost.estimated_usd)}</span><span>estimated · cap {usd(plan.cost.cap_usd)}</span></div>
      </div>
      <p className="ix-chartnote">{plan.cost.basis}</p>

      <ApprovalBar state={state} primary="Approve and start monitoring" secondary={['Edit scope']}
        note="Nothing runs until you approve. You can pause at any time."
        onApprove={() => { setState('approved'); simulate('Monitoring plan approved — prototype only, nothing was started.'); }} />
    </Surface>
  );
}

// ─── Component 12 · ATLAS Verification Plan ──────────────────────────────────────────────────────────
export function VerificationPlan({ plan }: { plan: VerificationPlanView }) {
  const { data, simulate } = useIntelligence();
  const [approval, setApproval] = useState(plan.approval);
  const gaps = Object.fromEntries(plan.gaps.map((g) => [g.account_id, g.missing]));
  const have = Object.fromEntries(plan.existing.map((g) => [g.account_id, g.facts]));
  return (
    <Surface glass className="ix-plan" label="ATLAS verification plan">
      <header className="ix-plan__head">
        <AgentMark agent="atlas" size="xs" />
        <p className="ix-plan__kind">Verification plan · existing companies</p>
        <span className="ix-plan__cost"><span className="ix-num">≤ {usd(plan.cost.cap_usd)}</span> total</span>
      </header>
      <h3 className="ix-plan__title">Verify {plan.account_ids.length} companies already in your workspace</h3>
      <p className="ix-plan__scope">This checks what we already hold. It does <b>not</b> search for new companies.</p>

      <p className="ix-label">Objectives</p>
      <ul className="ix-plainlist">{plan.objectives.map((o) => <li key={o}>{o}</li>)}</ul>

      <div className="ix-tablewrap ix-tablewrap--flush">
        <table className="ix-table ix-table--plan">
          <thead><tr><th scope="col">Company</th><th scope="col">Already on record</th><th scope="col">Missing</th></tr></thead>
          <tbody>
            {plan.account_ids.map((id) => (
              <tr key={id} className="ix-row">
                <td className="ix-col-name">{data.companies[id] ? <EntityRef account_id={id} /> : <span className="ix-unknown">{id}</span>}</td>
                <td>{have[id]?.length ? have[id].join(' · ') : <span className="ix-unknown">Nothing verified</span>}</td>
                <td className="ix-missing">{gaps[id]?.length ? gaps[id].join(' · ') : <span className="ix-quiet">—</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="ix-plan__grid ix-plan__grid--2">
        <div className="ix-plan__col" data-kind="include">
          <p className="ix-plan__colhead"><Check aria-hidden /> Proposed research</p>
          <ul>{plan.research.map((r) => <li key={r.step}><b>{r.step}</b> — {r.detail}</li>)}</ul>
        </div>
        <div className="ix-plan__col" data-kind="exclude">
          <p className="ix-plan__colhead"><X aria-hidden /> Will never</p>
          <ul>{plan.never.map((r) => <li key={r}>{r}</li>)}</ul>
        </div>
      </div>
      <div className="ix-plan__limits">
        {plan.cost.lines.map((l) => <div key={l}><span>{l}</span></div>)}
        <div><span className="ix-num">{usd(plan.cost.estimated_usd)}</span><span>estimated · cap {usd(plan.cost.cap_usd)}</span></div>
      </div>
      {!plan.availability.ok
        ? <div className="ix-approve"><p className="ix-approve__state"><Status tone="negative">Cannot run</Status><span className="ix-foot-meta">{plan.availability.reason}</span></p></div>
        : <ApprovalBar state={approval} primary="Approve verification" secondary={['Remove companies']} note="Approval is checked again by the server before anything is read."
            onApprove={() => { setApproval('granted'); simulate('Verification approved — prototype only, ATLAS did not run.'); }} />}
    </Surface>
  );
}

// ─── Component 13 · Workforce Mission ────────────────────────────────────────────────────────────────
const TASK_STATE: Record<MissionTask['status'], { label: string; tone: Tone }> = {
  planned: { label: 'Planned', tone: 'neutral' }, waiting: { label: 'Waiting', tone: 'neutral' }, ready: { label: 'Ready', tone: 'neutral' },
  running: { label: 'Running', tone: 'info' }, executing: { label: 'Running', tone: 'info' }, awaiting_approval: { label: 'Needs approval', tone: 'attention' },
  // Attention like approval, not red like failure: a blocked step waits on something nameable.
  blocked: { label: 'Blocked', tone: 'attention' }, completed: { label: 'Completed', tone: 'positive' },
  failed: { label: 'Failed', tone: 'negative' }, cancelled: { label: 'Cancelled', tone: 'muted' }, skipped: { label: 'Skipped', tone: 'muted' },
};

export function MissionView({ title, tasks, unknowns, estimateLabel }: { estimateLabel?: string; title: string; tasks: MissionTask[]; unknowns: string[] }) {
  // Stages by HARD dependencies only: tasks in the same stage can run in parallel. Soft dependencies never
  // move a task later; they are drawn as "uses … when available".
  const stages = useMemo(() => {
    const depth: Record<string, number> = {};
    const byId = Object.fromEntries(tasks.map((t) => [t.id, t]));
    const d = (id: string, seen = new Set<string>()): number => {
      if (depth[id] !== undefined) return depth[id];
      if (seen.has(id)) return 0;
      seen.add(id);
      const t = byId[id];
      const v = t && t.depends_on.length ? 1 + Math.max(...t.depends_on.map((x) => d(x, seen))) : 0;
      depth[id] = v;
      return v;
    };
    tasks.forEach((t) => d(t.id));
    const out: MissionTask[][] = [];
    tasks.forEach((t) => { (out[depth[t.id]] ??= []).push(t); });
    return out;
  }, [tasks]);
  const num = (id: string) => tasks.findIndex((t) => t.id === id) + 1;
  // A total exists only when at least one step reports a figure; otherwise it is unknown (—), never $0.
  const total = (xs: (number | null)[]) => (xs.some((x) => x != null) ? xs.reduce<number>((s, x) => s + (x ?? 0), 0) : null);
  const est = total(tasks.map((t) => t.spend.estimated_usd));
  const act = total(tasks.map((t) => t.spend.actual_usd));
  const done = tasks.filter((t) => t.status === 'completed').length;

  return (
    <Section wide title={title} aside={<span className="ix-foot-meta"><span className="ix-num">{done}/{tasks.length}</span> complete · <span className="ix-num">{estimateLabel ?? `est. ${usd(est)}`}</span> · charged <span className="ix-num">{usd(act)}</span></span>}>
      <div className="ix-mission" role="list" aria-label="Mission stages">
        {stages.map((stage, si) => (
          <div key={si} className="ix-stage" role="listitem">
            <p className="ix-stage__head">Stage {si + 1}{stage.length > 1 && <span className="ix-foot-meta"> · {stage.length} in parallel</span>}</p>
            <div className="ix-stage__tasks">
              {stage.map((t) => {
                const st = TASK_STATE[t.status] ?? { label: String(t.status).replace(/_/g, ' '), tone: 'muted' as Tone };
                return (
                  <article key={t.id} className={cn('ix-task', t.optional && 'ix-task--optional')} data-state={t.status} data-testid={`mission-task-${t.id}`} aria-label={`Step ${num(t.id)}: ${t.title}`}>
                    <header className="ix-task__head">
                      <span className="ix-task__n ix-mono">{num(t.id)}</span>
                      <AgentMark agent={t.agent} size="xs" />
                      <span className="ix-task__agent">{agentName(t.agent)}</span>
                      {t.optional && <span className="ix-task__opt">Optional</span>}
                      <Status tone={st.tone} className="ml-auto">{st.label}</Status>
                    </header>
                    <p className="ix-task__title">{t.title}</p>
                    <p className="ix-task__next">{t.result ?? t.next}</p>
                    {t.notes?.map((n) => <p key={n} className="ix-task__note">{n}</p>)}
                    <p className="ix-task__deps">
                      {t.depends_on.length > 0 && <span>After {t.depends_on.map(num).map((n) => `step ${n}`).join(', ')}</span>}
                      {t.soft_depends_on.length > 0 && <span className="ix-task__soft">Uses step {t.soft_depends_on.map(num).join(', ')} when available</span>}
                      {t.depends_on.length === 0 && t.soft_depends_on.length === 0 && <span>No dependency</span>}
                    </p>
                    {t.blocker && <p className="ix-task__blocker" role="alert">{t.blocker}</p>}
                    <footer className="ix-task__foot">
                      {t.approval === 'required' && <span className="ix-task__appr"><Pause aria-hidden />Approval required</span>}
                      {t.approval === 'granted' && <span className="ix-task__appr is-granted"><Check aria-hidden />Approved</span>}
                      <span className="ix-num ml-auto">{t.spend.actual_usd != null ? `${usd(t.spend.actual_usd)} charged` : t.spend.estimated_usd != null ? `est. ${usd(t.spend.estimated_usd)}` : <span className="ix-unknown">cost n/a</span>}</span>
                    </footer>
                  </article>
                );
              })}
            </div>
            {si < stages.length - 1 && <ArrowRight className="ix-stage__arrow" aria-hidden />}
          </div>
        ))}
      </div>
      {unknowns.length > 0 && <p className="ix-chartnote"><CircleDashed aria-hidden className="inline h-3.5 w-3.5 mr-1" />Open questions: {unknowns.join(' · ')}</p>}
    </Section>
  );
}

// ─── Component 14 · Credit and Cost Breakdown ────────────────────────────────────────────────────────
export function CostBreakdown({ title, lines, credits, note }: { title: string; lines: CostLine[]; credits: { balance: number | null; required: number | null } | null; note: string | null }) {
  const sum = (k: keyof Pick<CostLine, 'estimated_usd' | 'cap_usd' | 'actual_usd'>) => {
    const v = lines.map((l) => l[k]);
    return v.some((x) => x == null) && v.every((x) => x == null) ? null : v.reduce<number>((s, x) => s + (x ?? 0), 0);
  };
  const cap = sum('cap_usd'), actual = sum('actual_usd');
  const remaining = cap != null && actual != null ? Math.max(0, cap - actual) : null;
  return (
    <Section title={title}>
      <div className="ix-tablewrap ix-tablewrap--flush">
        <table className="ix-table ix-table--cost">
          <thead><tr><th scope="col">Item</th><th scope="col" className="ix-col-num">Estimated</th><th scope="col" className="ix-col-num">Maximum</th><th scope="col" className="ix-col-num">Charged</th></tr></thead>
          <tbody>
            {lines.map((l) => (
              <tr key={l.label} className="ix-row">
                <td>{l.label}{l.note && <span className="ix-rowsub">{l.note}</span>}</td>
                <td className="ix-col-num ix-num">{l.estimated_usd == null ? <span className="ix-unknown">Unavailable</span> : usd(l.estimated_usd)}</td>
                <td className="ix-col-num ix-num">{l.cap_usd == null ? <span className="ix-unknown">No cap</span> : usd(l.cap_usd)}</td>
                <td className="ix-col-num ix-num">{l.actual_usd == null ? <span className="ix-unknown">Not charged</span> : usd(l.actual_usd)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr><th scope="row">Total</th><td className="ix-col-num ix-num">{usd(sum('estimated_usd'))}</td><td className="ix-col-num ix-num">{usd(cap)}</td><td className="ix-col-num ix-num">{usd(actual)}</td></tr>
          </tfoot>
        </table>
      </div>
      <dl className="ix-leading">
        <div><dt>Remaining authorized</dt><dd>{remaining == null ? <span className="ix-unknown">Cannot be calculated</span> : <span className="ix-num">{usd(remaining)}</span>}</dd></div>
        {credits && <div><dt>Credit balance</dt><dd>{credits.balance == null ? <span className="ix-unknown">Unavailable</span> : <><span className="ix-num">{credits.balance}</span> credits</>}{credits.required != null && <span className="ix-foot-meta"> · this run needs {credits.required}</span>}</dd></div>}
      </dl>
      {note && <p className="ix-chartnote">{note}</p>}
    </Section>
  );
}

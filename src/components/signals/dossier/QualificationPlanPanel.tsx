// QUALIFY THIS COMPANY, as a guided sequence inside the dossier: objective → policy → providers → limits →
// plan → approval → run. It is another presentation of the SAME flow as the mission card
// (useStrategyDiscovery): same requests, same limits, same signed approval, same server decision.
// Opening it does nothing. Planning needs a click (it reads the request with an AI model and calls no
// provider); a paid step needs the approval and then Run.
import { useEffect, useRef } from 'react';
import { AlertTriangle, ArrowLeft, Ban, CheckCircle2, CircleDashed, Loader2, ShieldCheck, XCircle } from 'lucide-react';
import { Checkbox } from '@/components/ui/checkbox';
import { AllocationLine, FlexibleRelaxations, ProvenanceCard, RequirementList, RunResult } from '@/components/discovery/StrategyDiscoveryPanel';
import { MOCK, type StrategyDiscovery } from '@/components/discovery/useStrategyDiscovery';
import { PROVIDER_LABEL } from '@/lib/providerRunSummary';
import { STRATEGY_CHOICES, capabilityLabel, strategyLabel, worstCaseLine, type DiscoveryMode } from '@/lib/strategyDiscovery';
import { qualificationPhase, type AtlasRecord, type QualificationPhase } from '@/lib/signalDossier';

const PHASE: Record<QualificationPhase, { label: string; text: string; icon: typeof AlertTriangle; tone: string }> = {
  setup: { label: 'Not started', text: 'Check the settings, then generate a plan. Nothing has been sent.', icon: CircleDashed, tone: 'neutral' },
  planning: { label: 'Planning', text: 'ATLAS is working out which tools can prove each requirement. No provider is being called.', icon: Loader2, tone: 'progress' },
  blocked: { label: 'Blocked', text: 'This plan cannot run as it stands. Nothing was bought.', icon: Ban, tone: 'attention' },
  approval: { label: 'Approval required', text: 'The plan is ready. Nothing runs until it is approved.', icon: ShieldCheck, tone: 'attention' },
  running: { label: 'Running', text: 'ATLAS is qualifying the company. This can take a few minutes.', icon: Loader2, tone: 'progress' },
  completed: { label: 'Completed', text: 'The run finished. The result is below.', icon: CheckCircle2, tone: 'positive' },
  refused: { label: 'Did not run', text: 'The server did not run this plan.', icon: AlertTriangle, tone: 'attention' },
  failed: { label: 'Failed', text: 'Something went wrong. Nothing is assumed to have succeeded.', icon: XCircle, tone: 'negative' },
};
const STAGES = ['Objective', 'Policy', 'Providers', 'Limits', 'Plan', 'Approval', 'Run'] as const;
const STAGE_AT: Record<QualificationPhase, number> = { setup: 0, planning: 4, blocked: 4, approval: 5, refused: 5, running: 6, completed: 7, failed: 6 };
const MODES: Array<[DiscoveryMode, string, string]> = [
  ['strict', 'Strict', 'Every requirement must be proven. One that no approved tool can prove blocks the plan.'],
  ['flexible', 'Flexible', 'Industry and consumer-only rank the result instead of blocking it. Every other requirement still applies.'],
];

interface Props { flow: StrategyDiscovery; company: string; query: string; onBack: () => void; /** Closes the dossier: it would cover the Workbench. */ onWorkbenchOpened?: () => void; /** ATLAS's verdict on this company from the run made here. */ verdict: AtlasRecord | null }

export default function QualificationPlanPanel({ flow: f, company, query, onBack, onWorkbenchOpened, verdict }: Props) {
  const title = useRef<HTMLHeadingElement>(null);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => { title.current?.focus({ preventScroll: true }); }, []);
  const phase = qualificationPhase(f);
  const P = PHASE[phase];
  // A plan that failed before anything ran stops at the plan stage, not at the run stage.
  const at = phase === 'failed' && !f.runStatus && !f.run ? 4 : STAGE_AT[phase];
  const busy = f.state !== 'idle';
  const { plan } = f;
  const typed = [f.draft.totalUsd.trim() && `total $${f.draft.totalUsd}`, `Apify ${f.draft.apifyUsd.trim() ? `$${f.draft.apifyUsd}` : '$0.25 (default)'}`, `LeadOcean ${f.draft.leadoceanRecords.trim() || '50'} records${f.draft.leadoceanRecords.trim() ? '' : ' (default)'}`].filter(Boolean).join(' · ');
  const free = !!plan && plan.worstCase.apifyUsd <= 0 && plan.worstCase.leadoceanRecords <= 0;
  const detail = phase === 'refused' || (phase === 'running' && f.runStatus) ? f.runStatus?.label ?? P.text
    : phase === 'failed' ? f.error ?? f.runStatus?.label ?? f.run?.reason ?? P.text : P.text;

  const jump = phase === 'approval' ? ['Review the plan and approve', 'sd-q-plan'] : phase === 'blocked' ? ['See what blocks it', 'sd-q-plan'] : phase === 'completed' ? ['See the result', 'sd-q-res'] : f.run && (phase === 'refused' || phase === 'failed') ? ['See the reason', 'sd-q-res'] : null;
  const go = (id: string) => { const h = root.current?.querySelector<HTMLElement>(`#${id}`); h?.focus({ preventScroll: true }); h?.scrollIntoView({ block: 'start' }); };

  return (
    <div className="sd-qual" data-testid="atlas-handoff-panel" ref={root}>
      <button type="button" className="sd-back" onClick={onBack}><ArrowLeft aria-hidden /> Back to intelligence</button>
      <h3 className="sd-qual__title" ref={title} tabIndex={-1}>Qualify {company}</h3>
      <p className="sd-quiet">ATLAS checks this one company against your Company Brain.</p>

      {MOCK !== 'off' && <p className="sd-sim" data-testid="strategy-simulated">Simulated data — development only. No provider was called and these are not real companies.</p>}

      <ol className="sd-stages" aria-label="Qualification steps">
        {STAGES.map((s, i) => <li key={s} data-state={i < at ? 'done' : i === at ? 'current' : 'next'} aria-current={i === at ? 'step' : undefined}><span>{s}</span></li>)}
      </ol>

      <div className="sd-state" data-state={phase} data-tone={P.tone} role="status" aria-live="polite">
        <P.icon className={P.tone === 'progress' ? 'animate-spin' : undefined} aria-hidden />
        <div>
          <b>{P.label}</b>
          <p data-testid={f.error ? 'strategy-discovery-error' : undefined}>{detail}</p>
          {/* The server's own reason, as on the mission card; a refused approval already says all of it. */}
          {phase === 'refused' && f.error && f.error !== detail && f.runStatus?.state !== 'approval_rejected' && <p data-testid="strategy-refusal-reason">{f.error}</p>}
          {jump && <button type="button" className="sd-textlink" onClick={() => go(jump[1])}>{jump[0]}</button>}
          {phase === 'running' && <p>You can close this panel. A run already approved still finishes, and a qualified or pending company is saved to Leads.</p>}
        </div>
      </div>

      <section className="sd-step" aria-labelledby="sd-q-obj">
        <h4 id="sd-q-obj">Objective</h4>
        <p>“{query}”. One company, checked against your saved criteria. No contacts are enriched and nobody is contacted.</p>
      </section>

      <section className="sd-step" aria-labelledby="sd-q-pol">
        <h4 id="sd-q-pol">Policy</h4>
        <div className="sd-choices" role="group" aria-label="Qualification policy" data-testid="strategy-mode">
          {MODES.map(([id, label, blurb]) => (
            <button key={id} type="button" aria-pressed={f.mode === id} disabled={busy} onClick={() => { if (f.mode !== id) f.configure({ mode: id }); }} data-testid={`strategy-mode-${id}`}>
              <b>{label}</b><span>{blurb}</span>
            </button>
          ))}
        </div>
      </section>

      <section className="sd-step" aria-labelledby="sd-q-prov">
        <h4 id="sd-q-prov">Providers and limits</h4>
        {/* Always in view: what may be used and the most it may cost. Only the controls are folded away. */}
        <dl className="sd-props" data-testid="qualification-limits-summary">
          <div><dt>Provider</dt><dd>{f.choice === 'auto' ? 'Auto: ATLAS picks one that can prove your criteria' : STRATEGY_CHOICES.find((o) => o.id === f.choice)?.label}</dd></div>
          <div><dt>Spending limit</dt><dd>{typed}</dd></div>
        </dl>
        <details className="sd-more" data-testid="qualification-advanced">
          <summary>Change providers and limits</summary>
          <div className="sd-choices sd-choices--rows" role="group" aria-label="Provider">
            {STRATEGY_CHOICES.map((o) => (
              <button key={o.id} type="button" aria-pressed={f.choice === o.id} disabled={busy} onClick={() => { if (f.choice !== o.id) f.configure({ choice: o.id }); }}><b>{o.label}</b><span>{o.blurb}</span></button>
            ))}
          </div>
          <div className="sd-limits-form" role="group" aria-label="Spending limits" data-testid="strategy-limits">
            {([['totalUsd', 'Total, USD', 'No separate limit'], ['apifyUsd', 'Apify, USD', '0.25'], ['leadoceanRecords', 'LeadOcean, records', '50']] as const).map(([k, label, ph]) => (
              <label key={k}>{label}
                <input type="number" min={0} step={k === 'leadoceanRecords' ? 1 : 0.01} inputMode="decimal" value={f.draft[k]} placeholder={ph} disabled={busy}
                  onChange={(e) => f.configure({ draft: { [k]: e.target.value } })} data-testid={`strategy-limit-${k}`} />
              </label>
            ))}
          </div>
          <p className="sd-quiet">Changing a setting clears the plan and its approval. The workspace’s own spending ceiling still applies.</p>
        </details>
      </section>

      <section className="sd-step" aria-labelledby="sd-q-plan">
        <h4 id="sd-q-plan" tabIndex={-1}>Plan</h4>
        {!plan && !f.run && (
          <>
            <p>Planning uses an AI model to read the request. It calls no provider and buys nothing.</p>
            <button type="button" className="ag-btn ag-btn-primary mt-3" onClick={f.planNow} disabled={busy} data-testid="qualification-plan">
              {f.state === 'planning' ? <><Loader2 className="animate-spin" aria-hidden /> Planning…</> : f.error ? 'Try planning again' : 'Generate plan'}
            </button>
          </>
        )}
        {plan && (
          <div className="sd-plan" data-testid="strategy-plan">
            {plan.steps.length > 0 && (
              <ul className="sd-plan__steps">
                {plan.steps.map((s) => (
                  <li key={`${s.capability}-${s.role}`}>
                    <b>{PROVIDER_LABEL[s.provider] ?? s.provider}</b>
                    <span>{capabilityLabel(s.capability).replace(/^./, (c) => c.toUpperCase())}{s.why && <small>{s.why.replace(/^./, (c) => c.toUpperCase())}</small>}</span>
                    {s.maxItems !== null && <span className="rd-mono">≤ {s.maxItems}</span>}
                  </li>
                ))}
              </ul>
            )}
            <RequirementList plan={plan} />
            {plan.flexible && <FlexibleRelaxations flexible={plan.flexible} />}
            {f.flexibleUnsupported && <p className="sd-warn" data-testid="strategy-flexible-unsupported">This server doesn’t support Flexible Discovery yet, so this is a Strict plan. It can’t be approved in Flexible mode. Switch to Strict to run it.</p>}
            {plan.status === 'blocked' && (
              <div className="sd-warn" data-testid="strategy-questions">
                {plan.questions.length > 0 ? <>
                  {plan.questions.map((q) => <p key={q} data-testid="strategy-question">{q}</p>)}
                  <p>Review-only buys the same research and keeps every requirement. A company that can’t be proven is listed as “Needs verification” and never counts as qualified.</p>
                  <button type="button" className="ag-btn ag-btn-secondary" disabled={busy} onClick={() => void f.makePlan(f.choice, true)} data-testid="strategy-review-only">Plan as review-only</button>
                </> : <p>{plan.blockedReason ?? 'This plan cannot run for this request.'}</p>}
              </div>
            )}
            {(plan.rationale.length > 0 || plan.provenance || plan.budget || (plan.status === 'blocked' && plan.questions.length > 0 && plan.blockedReason)) && (
              <details className="sd-more">
                <summary>Why this plan, and why not other providers</summary>
                <p className="sd-quiet">{plan.strategy ? `${strategyLabel(plan.strategy)}${plan.selectedBy ? `, chosen by ${plan.selectedBy === 'request' ? 'your request' : plan.selectedBy === 'user' ? 'you' : 'Agentory'}` : ''}.` : 'No provider can satisfy the request.'}</p>
                {plan.rationale.length > 0 && <ul className="sd-list">{plan.rationale.map((r) => <li key={r}>{r.replace(/^./, (c) => c.toUpperCase())}</li>)}</ul>}
                {plan.status === 'blocked' && plan.questions.length > 0 && plan.blockedReason && <p className="sd-quiet">{plan.blockedReason}</p>}
                {plan.budget && <AllocationLine budget={plan.budget} />}
                {plan.provenance && <ProvenanceCard provenance={plan.provenance} />}
              </details>
            )}
          </div>
        )}
      </section>

      {plan?.status === 'ready' && !f.run && !f.flexibleUnsupported && (
        <section className="sd-approve rt-glass" aria-labelledby="sd-q-app">
          <h4 id="sd-q-app">Approval</h4>
          <dl className="sd-props">
            <div><dt>Most it can cost</dt><dd>{worstCaseLine(plan.worstCase).replace(/^./, (c) => c.toUpperCase())}</dd></div>
            <div><dt>Who can approve</dt><dd>A workspace owner or admin</dd></div>
          </dl>
          {plan.warnings.length > 0 && (
            <div role="note" aria-label="Before you approve" className="sd-warn" data-testid="strategy-warnings">{plan.warnings.map((w) => <p key={w}>{w}.</p>)}</div>
          )}
          {/* LeadOcean alone is always sent as review-only (baseBody), so it says so too. */}
          {(f.reviewOnly || f.choice === 'leadocean_only') && <p className="sd-warn" data-testid="strategy-review-only-note">Review-only: requirements no approved tool can prove stay unverified, so this company cannot come back as qualified on them.</p>}
          {plan.steps.some((s) => s.capability === 'apify.website_business_model') && (
            <label className="sd-check" data-testid="strategy-accept-likely"><Checkbox checked={f.acceptLikely} disabled={busy} onCheckedChange={(v) => void f.makePlan(f.choice, f.reviewOnly, v === true)} aria-label="Count a likely B2B match" /> Count a likely B2B match. It is labelled “Likely B2B”, never verified. This makes a new plan.</label>
          )}
          {f.staleApproval ? (
            <button type="button" className="ag-btn ag-btn-primary" disabled={busy} onClick={() => void f.makePlan(f.choice, f.reviewOnly, f.acceptLikely, f.mode)} data-testid="strategy-replan">Plan again</button>
          ) : (
            <div className="sd-approve__go">
              <label className="sd-check"><Checkbox checked={f.approved} disabled={busy} onCheckedChange={(v) => f.setApproved(v === true)} aria-label={free ? 'Approve this plan' : 'Approve the worst-case spend'} /> {free ? 'I approve this plan. It has no provider spend.' : `I approve ${worstCaseLine(plan.worstCase)}`}</label>
              <button type="button" className="ag-btn ag-btn-primary" onClick={() => void f.start()} disabled={!f.canRun}>{f.state === 'running' ? <><Loader2 className="animate-spin" aria-hidden /> Running…</> : 'Run qualification'}</button>
            </div>
          )}
        </section>
      )}

      {f.run && (
        <section className="sd-step" aria-labelledby="sd-q-res">
          <h4 id="sd-q-res" tabIndex={-1}>Result</h4>
          {phase === 'completed' && !verdict && <p className="sd-warn">The run did not return a verdict for {company}. Prospect fit is unchanged.</p>}
          <RunResult run={f.run} onWorkbenchOpened={onWorkbenchOpened} />
          <button type="button" className="ag-btn ag-btn-secondary mt-3" onClick={onBack}>See company fit</button>
        </section>
      )}
    </div>
  );
}

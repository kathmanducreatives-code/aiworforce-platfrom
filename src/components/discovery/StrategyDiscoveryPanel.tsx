// The discovery plan (Apify, LeadOcean or both) — on the mission card (lead-pipeline's
// strategy_plan / strategy_run). Renders nothing unless VITE_STRATEGY_DISCOVERY === 'true'.
//
// 1. Pick a strategy (or Auto). 2. Agentory shows the plan the server computed for this
//    request: the strategy, its steps and the worst-case spend. 3. Running it needs an
//    explicit approval of that worst case; the server re-checks the plan hash and the signed
//    token, so a changed plan never runs on an old approval. 4. The result shows each
//    provider's contribution, the overlap, every company with its verdict, signals, source
//    links and conflicts — all from the response (src/lib/strategyDiscovery.ts).

import { useState } from 'react';
import { AlertTriangle, ExternalLink, Layers, Loader2, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { useWorkspace } from '@/contexts/WorkspaceContext';
import { invokeFunction } from '@/lib/agentoryApi';
import { supabase } from '@/integrations/supabase/client';
import { useOptionalChatWorkspace } from '@/contexts/ChatWorkspaceContext';
import { PROVIDER_LABEL, usd } from '@/lib/providerRunSummary';
import {
  ATTRIBUTE_LABEL, BUSINESS_MODEL_LABEL, PROVENANCE_QUESTION, runStateOf, type BudgetInput, type RunState, OUTCOME_LABEL, STRATEGY_CHOICES, TIER_LABEL, VERDICT_LABEL, comparisonRow, overlapView, planStrategy, routeLine, runStrategy, spendLine,
  discoveryWorkbenchTarget, strategyDiscoveryUiEnabled, strategyLabel, worstCaseLine,
  type CompanyRow, type ComparisonRow, type DiscoveryMode, type FlexibleMatchView, type MatchTier, type Invoke, type OutcomeView, type StrategyChoice, type StrategyPlanView, type StrategyRunView,
} from '@/lib/strategyDiscovery';
import { serverInvoke, simulatedInvoke, strategyDiscoveryMockMode, type Simulation } from '@/lib/strategyDiscoveryMock';
import simulation from '@/lib/__fixtures__/strategyDiscoverySimulation.json';
import { localSimulation } from './devSimulation';
import { ProviderRunSummaryCard } from './ProviderRunSummaryCard';

// Development-only simulation (strategyDiscoveryMock.ts): never active in a production build.
const MOCK = strategyDiscoveryMockMode();
// A scenario from `npm run dev:atlas -- <scenario> --preview` replaces the committed simulation.
// `import.meta.env.DEV` is a build-time constant: in a production build both simulations are dead
// code and Vite drops them (no simulator URL, header or fixture reaches the bundle).
const invoke: Invoke = !import.meta.env.DEV || MOCK === 'off' ? invokeFunction as unknown as Invoke : MOCK === 'server' ? serverInvoke(undefined, async () => (await supabase.auth.getSession()).data.session?.access_token ?? null)
  : simulatedInvoke(MOCK, (localSimulation ?? simulation) as unknown as Simulation);
const nameOf = (p: string) => PROVIDER_LABEL[p] ?? p;
const VERDICT_TONE = { qualified: 'text-emerald-300/90', pending: 'text-amber-200/80', rejected: 'text-muted-foreground' } as const;

/** `onWorkbenchOpened`: a card shown in an overlay closes it, or the Workbench opens behind it. */
export function StrategyDiscoveryPanel({ messageId, query, requestedCount, conversationId, signalId, onWorkbenchOpened }: { messageId: string; query: string; requestedCount?: number | null; conversationId?: string | null; signalId?: string | null; onWorkbenchOpened?: () => void }) {
  if ((!strategyDiscoveryUiEnabled() && MOCK === 'off') || !query.trim()) return null;
  return <Panel messageId={messageId} query={query} requestedCount={requestedCount ?? null} conversationId={conversationId ?? null} signalId={signalId ?? null} onWorkbenchOpened={onWorkbenchOpened} />;
}

function Panel({ messageId, query, requestedCount, conversationId, signalId, onWorkbenchOpened }: { messageId: string; query: string; requestedCount: number | null; conversationId: string | null; signalId: string | null; onWorkbenchOpened?: () => void }) {
  const openWorkbench = useOptionalChatWorkspace()?.openWorkbench ?? null;
  const { workspaceId: realWorkspace } = useWorkspace();
  // The development simulation needs no workspace: nothing reaches a server.
  const workspaceId = realWorkspace ?? (MOCK !== 'off' ? 'simulated-workspace' : null);
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState<StrategyChoice>('auto');
  const [plan, setPlan] = useState<StrategyPlanView | null>(null);
  const [approved, setApproved] = useState(false);
  const [state, setState] = useState<'idle' | 'planning' | 'running'>('idle');
  const [error, setError] = useState<string | null>(null);
  const [run, setRun] = useState<StrategyRunView | null>(null);
  // Runs made from this card in this session, for a side-by-side comparison.
  const [history, setHistory] = useState<ComparisonRow[]>([]);
  // The user's explicit decision to run with REQUIRED requirements no tool can check (hash-bound on the server).
  const [reviewOnly, setReviewOnly] = useState(false);
  // The user's permission to count LIKELY B2B matches (labelled, never verified; hash-bound on the server).
  const [acceptLikely, setAcceptLikely] = useState(false);
  // Strict (default, unchanged) or Flexible Discovery: a different plan, approved separately.
  const [mode, setMode] = useState<DiscoveryMode>('strict');
  // G3: the user's spending limits; bound into the plan hash, so changing them re-plans (and re-approves).
  const [budget, setBudget] = useState<BudgetInput>({});
  const [draft, setDraft] = useState<{ totalUsd: string; apifyUsd: string; leadoceanRecords: string }>({ totalUsd: '', apifyUsd: '', leadoceanRecords: '' });
  // What happened to the last approved run, by the server's own stage/code (never guessed from HTTP).
  const [runStatus, setRunStatus] = useState<{ state: RunState; label: string } | null>(null);
  // An approval the server refused (stale, expired, plan changed…): it cannot be sent again.
  const [staleApproval, setStaleApproval] = useState(false);

  const request = (c: StrategyChoice, ro = reviewOnly, al = acceptLikely, m = mode, b = budget) => ({ workspaceId: workspaceId ?? '', messageId, query, choice: c, requestedCount, reviewOnly: ro, acceptLikely: al, mode: m, budget: b, signalId });

  const makePlan = async (c: StrategyChoice, ro = false, al = acceptLikely, m = mode, b = budget) => {
    if (!workspaceId) return;
    setChoice(c); setReviewOnly(ro); setAcceptLikely(al); setMode(m); setBudget(b); setState('planning'); setError(null); setApproved(false); setRun(null); setPlan(null);
    setRunStatus(null); setStaleApproval(false);
    const r = await planStrategy(invoke, request(c, ro, al, m, b));
    setState('idle');
    if (r.ok) setPlan(r.value); else setError(r.error);
  };

  const applyLimits = () => {
    const n = (x: string) => (x.trim() === '' ? null : Number(x));
    const b: BudgetInput = { totalUsd: n(draft.totalUsd), apifyUsd: n(draft.apifyUsd), leadoceanRecords: n(draft.leadoceanRecords) };
    if ([b.totalUsd, b.apifyUsd, b.leadoceanRecords].some((x) => x !== null && x !== undefined && (!Number.isFinite(x) || x < 0))) { setError('Limits must be numbers of 0 or more.'); return; }
    void makePlan(choice, reviewOnly, acceptLikely, mode, b);
  };

  const start = async () => {
    if (!workspaceId || !plan) return;
    setState('running'); setError(null); setRunStatus(null);
    const r = await runStrategy(invoke, request(choice), plan);
    setState('idle');
    const st = runStateOf(r);
    setRunStatus({ state: st.state, label: st.label });
    if (st.needsReapproval) { setApproved(false); setStaleApproval(true); }
    if (!r.ok) { setError(r.error); return; }
    setRun(r.value);
    const row = comparisonRow(r.value);
    if (row) setHistory((h) => [...h.filter((x) => x.strategy !== row.strategy), row]);
  };

  if (!open) {
    return (
      // Closed until clicked (no plan is requested before then). The label names no provider: which
      // provider runs is decided by the plan (the request's own "LeadOcean only", or the user's choice),
      // so a fixed "Apify / LeadOcean" here read as if the restriction had been ignored (hosted
      // acceptance 2026-12-03).
      <button type="button" onClick={() => { setOpen(true); void makePlan('auto'); }} data-testid="strategy-discovery-open"
        className="mt-3 w-full flex items-center gap-1.5 rounded-md border border-white/[0.08] px-2.5 py-1.5 text-[12px] text-[var(--ag-fg-body)] hover:bg-white/[0.04] hover:text-foreground transition-colors">
        <Layers className="h-3.5 w-3.5" aria-hidden /> Open the discovery plan
        <span className="ml-auto text-[length:var(--ag-type-decision)] text-[var(--ag-fg-3)]">provider, limits and approval</span>
      </button>
    );
  }

  // Flexible asked for, but the backend planned strictly (it predates Flexible Discovery): say so
  // and never let that plan be approved as if it were Flexible.
  const flexibleUnsupported = mode === 'flexible' && !!plan && plan.discoveryMode !== 'flexible';
  const canRun = plan?.status === 'ready' && approved && state === 'idle' && !run && !flexibleUnsupported && !staleApproval;
  const workbenchTarget = run ? discoveryWorkbenchTarget(run) : null;
  const overlap = overlapView(run?.summary ?? null);

  return (
    <div className="mt-3 pt-3 border-t border-white/[0.06]" data-testid="strategy-discovery">
      {MOCK !== 'off' && (
        <div className="mb-2 rounded-md border border-amber-300/30 bg-amber-300/[0.06] px-2.5 py-1.5 text-[length:var(--ag-type-decision)] text-amber-200/90" data-testid="strategy-simulated">
          Simulated data — development only. No provider was called and these are not real companies.
        </div>
      )}
      <div className="mb-1.5 flex items-center gap-1.5 flex-wrap" role="group" aria-label="Discovery mode" data-testid="strategy-mode">
        {([['strict', 'Strict', 'Every requirement you state must be proven. Requirements no approved tool can prove block the plan.'],
          ['flexible', 'Flexible', 'Industry and consumer-only rank results instead of blocking them. Headquarters, hiring and other requirements still apply.']] as const).map(([id, label, blurb]) => (
          <button key={id} type="button" title={blurb} onClick={() => void makePlan(choice, false, acceptLikely, id)} aria-pressed={mode === id} disabled={state !== 'idle'}
            data-testid={`strategy-mode-${id}`}
            className={`h-7 px-2.5 rounded-md text-[length:var(--ag-type-decision)] border transition-colors ${mode === id ? 'border-white/10 bg-white/[0.04] text-foreground' : 'border-white/[0.06] text-muted-foreground hover:text-foreground'}`}
          >{label} Discovery</button>
        ))}
      </div>
      <div className="flex items-center gap-1.5 flex-wrap" role="group" aria-label="Discovery strategy">
        {STRATEGY_CHOICES.map((o) => (
          <button
            key={o.id} type="button" title={o.blurb} onClick={() => void makePlan(o.id)} aria-pressed={choice === o.id} disabled={state !== 'idle'}
            className={`h-7 px-2.5 rounded-md text-[length:var(--ag-type-decision)] border transition-colors ${choice === o.id ? 'border-white/20 bg-white/[0.07] text-foreground' : 'border-white/[0.06] text-muted-foreground hover:text-foreground'}`}
          >{o.label}</button>
        ))}
      </div>
      <div className="mt-1.5 flex items-center gap-1.5 flex-wrap text-[length:var(--ag-type-decision)] text-muted-foreground" role="group" aria-label="Spending limits" data-testid="strategy-limits">
        <span>Limits:</span>
        {([['totalUsd', 'Total $', 'Most the whole discovery may cost in USD (today only Apify is priced in USD)'],
          ['apifyUsd', 'Apify $', 'Apify ceiling in USD (default 0.25)'],
          ['leadoceanRecords', 'LeadOcean records', 'LeadOcean ceiling in records (default 50)']] as const).map(([k, label, hint]) => (
          <label key={k} className="flex items-center gap-1" title={hint}>
            {label}
            <input type="number" min={0} step={k === 'leadoceanRecords' ? 1 : 0.01} inputMode="decimal" value={draft[k]} placeholder="default"
              onChange={(e) => setDraft((d) => ({ ...d, [k]: e.target.value }))} disabled={state !== 'idle'} data-testid={`strategy-limit-${k}`}
              className="h-6 w-[72px] rounded border border-white/[0.08] bg-transparent px-1.5 text-[length:var(--ag-type-decision)] text-foreground" />
          </label>
        ))}
        <button type="button" onClick={applyLimits} disabled={state !== 'idle'} data-testid="strategy-limits-apply"
          className="h-6 px-2 rounded border border-white/[0.08] text-[var(--ag-fg-body)] hover:bg-white/[0.06]">Apply and re-plan</button>
      </div>

      {state === 'planning' && <p className="mt-2 text-[12px] text-muted-foreground flex items-center gap-1.5"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Planning…</p>}
      {state === 'running' && <p className="mt-2 text-[12px] text-muted-foreground flex items-center gap-1.5"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Running — this can take a few minutes…</p>}
      {runStatus && runStatus.state !== 'completed' && (
        <div className={`mt-2 rounded-md border px-2.5 py-1.5 text-[length:var(--ag-type-decision)] ${runStatus.state === 'still_running' ? 'border-sky-300/25 text-sky-100/90' : 'border-amber-300/30 text-amber-100/90'}`}
          data-testid="strategy-run-status" data-state={runStatus.state}>
          {runStatus.label}
          {staleApproval && (
            <button type="button" className="ml-2 underline" data-testid="strategy-replan" onClick={() => void makePlan(choice, reviewOnly, acceptLikely, mode)}>Re-plan</button>
          )}
        </div>
      )}
      {error && runStatus?.state !== 'approval_rejected' && <p className="mt-2 text-[12px] text-red-300/90" data-testid="strategy-discovery-error">{error}</p>}

      {plan && state === 'idle' && !run && (
        <div className="mt-2.5 space-y-2 text-[12px]" data-testid="strategy-plan">
          <div className="text-foreground">
            <span className="font-medium">{strategyLabel(plan.strategy)}</span>
            {plan.selectedBy && <span className="text-[var(--ag-fg-3)]"> · {plan.selectedBy === 'request' ? 'chosen from your request' : `chosen by ${plan.selectedBy === 'model' ? 'Agentory' : plan.selectedBy}`}</span>}
          </div>
          {plan.steps.length > 0 && (
            <ul className="space-y-0.5 text-[var(--ag-fg-2)]">
              {plan.steps.map((s) => (
                <li key={`${s.capability}-${s.role}`} className="flex items-center gap-1.5">
                  <span className="text-foreground">{nameOf(s.provider)}</span>
                  <span className="min-w-0 break-words [overflow-wrap:anywhere]" >{s.capability.split('.').slice(1).join('.').replace(/_/g, ' ')}{s.why && <span className="block text-foreground/80">{s.why}</span>}</span>
                  {s.maxItems !== null && <span className="ml-auto shrink-0 text-[length:var(--ag-type-decision)] text-[var(--ag-fg-3)]">≤{s.maxItems}</span>}
                </li>
              ))}
            </ul>
          )}
          {plan.provenance && <ProvenanceCard provenance={plan.provenance} />}
          {plan.budget && <AllocationLine budget={plan.budget} />}
          {plan.flexible && (
            <div className="rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2 space-y-1" data-testid="strategy-relaxed">
              <div className="text-foreground font-medium">Flexible Discovery relaxes {plan.flexible.relaxed.length === 1 ? 'one requirement' : `${plan.flexible.relaxed.length} requirements`}</div>
              {plan.flexible.relaxed.length === 0 && <p className="text-[var(--ag-fg-2)]">Nothing in this request is relaxed; it runs as Strict would.</p>}
              {plan.flexible.relaxed.map((r) => (
                <p key={r.label} className="text-[var(--ag-fg-2)]" data-testid="strategy-relaxed-item"><span className="text-foreground">{r.label}</span>: required → preference. {r.why.charAt(0).toUpperCase() + r.why.slice(1)}.</p>
              ))}
              {plan.flexible.industries.related.length > 0 && (
                <p className="text-[length:var(--ag-type-decision)] text-muted-foreground" data-testid="strategy-related-industries">Related industries GPT suggested for ranking (not proof): {plan.flexible.industries.related.join(', ')}</p>
              )}
              {plan.flexible.industries.note && <p className="text-[length:var(--ag-type-decision)] text-[var(--ag-fg-3)]">{plan.flexible.industries.note}</p>}
              <p className="text-[length:var(--ag-type-decision)] text-[var(--ag-fg-3)]">Only Strong and Close matches count toward the number you asked for. Every other requirement still applies.</p>
            </div>
          )}
          {flexibleUnsupported && (
            <div className="rounded-lg border border-amber-300/30 bg-amber-300/[0.06] px-3 py-2 text-amber-100/90" data-testid="strategy-flexible-unsupported">
              This server doesn't support Flexible Discovery yet, so the plan below is a Strict plan. It can't be approved in Flexible mode. Switch to Strict to run it as Strict.
            </div>
          )}
          <RequirementList plan={plan} />
          {plan.status === 'blocked' && plan.questions.length > 0 && (
            <div className="rounded-lg border border-amber-300/20 bg-amber-300/[0.04] px-3 py-2 space-y-1.5" data-testid="strategy-questions">
              <div className="text-foreground font-medium">This request can't run normally yet</div>
              <p className="text-[length:var(--ag-type-decision)] text-muted-foreground" data-testid="strategy-check-timing">
                Before you approve, Agentory only decides which tools will run and what each can prove. Each company is checked after research, against what those tools return.
                {plan.questions.length === 1 ? ' The requirement below' : ' The requirements below'} can't be proven by any approved tool, before or after research.
              </p>
              {plan.questions.map((q) => <p key={q} className="text-[var(--ag-fg-2)]" data-testid="strategy-question">{q}</p>)}
              <Button size="sm" variant="outline" onClick={() => void makePlan(choice, true)} className="h-7 px-3 rounded-lg text-[12px]" data-testid="strategy-review-only">
                Run as review-only
              </Button>
              <p className="text-[length:var(--ag-type-decision)] text-[var(--ag-fg-3)]" data-testid="strategy-review-only-explainer">
                Review-only buys the same research and keeps every requirement. Companies that fail a requirement that can be checked are still excluded. Companies that can't be proven on the requirement above are listed as “Needs verification” and never count toward the number you asked for. To make it a preference instead, edit your request.
              </p>
            </div>
          )}
          {plan.status === 'blocked' && plan.questions.length === 0 && (
            <div className="rounded-lg border border-white/[0.07] bg-white/[0.02] px-3 py-2 text-[var(--ag-fg-2)]">{plan.blockedReason ?? 'This strategy cannot run for this request.'}</div>
          )}
          {plan.status === 'ready' && plan.steps.some((s) => s.capability === 'apify.website_business_model') && (
            <label className="flex items-center gap-1.5 text-[length:var(--ag-type-decision)] text-[var(--ag-fg-2)] cursor-pointer" data-testid="strategy-accept-likely">
              <Checkbox checked={acceptLikely} onCheckedChange={(v) => void makePlan(choice, reviewOnly, v === true)} aria-label="Count likely B2B matches" />
              Count likely B2B matches toward the request (labelled “Likely B2B”, never verified)
            </label>
          )}
          {plan.status === 'ready' && plan.warnings.length > 0 && (
            <div role="note" aria-label="Before you approve" className="rounded-lg border border-amber-300/30 bg-amber-300/[0.06] px-3 py-2 text-amber-100/90" data-testid="strategy-warnings">
              {plan.warnings.map((w) => <p key={w}>{w}.</p>)}
            </div>
          )}
          {/* LeadOcean alone is always sent as review-only (baseBody), so it says so too. */}
          {plan.status === 'ready' && (reviewOnly || choice === 'leadocean_only') && (
            <div className="text-[length:var(--ag-type-decision)] text-amber-200/80" data-testid="strategy-review-only-note">Review-only: requirements no approved tool can prove stay unverified. Those companies are listed as “Needs verification” and are never counted as qualified.</div>
          )}
          {plan.status === 'ready' && !flexibleUnsupported && (
            <div className="flex items-center gap-2 pt-1">
              {plan.worstCase.apifyUsd > 0 || plan.worstCase.leadoceanRecords > 0 ? (
                <label className="flex items-center gap-1.5 text-[var(--ag-fg-2)] cursor-pointer">
                  <Checkbox checked={approved} onCheckedChange={(v) => setApproved(v === true)} aria-label="Approve the worst-case spend" />
                  Approve {worstCaseLine(plan.worstCase)}
                </label>
              ) : (
                <label className="flex items-center gap-1.5 text-muted-foreground cursor-pointer">
                  <Checkbox checked={approved} onCheckedChange={(v) => setApproved(v === true)} aria-label="Approve this plan" />
                  <ShieldCheck className="h-3.5 w-3.5" /> No provider spend — approve to run
                </label>
              )}
              <Button size="sm" onClick={start} disabled={!canRun} className="ml-auto h-7 px-3 rounded-lg text-[12px]">Run</Button>
            </div>
          )}
        </div>
      )}

      {run && (
        <div className="mt-2.5 text-[12px] text-[var(--ag-fg-2)]" data-testid="strategy-run-result">
          <div className="flex items-center gap-1.5 text-foreground">
            <span className="font-medium">{strategyLabel(run.strategy)}</span>
            <span className="text-[var(--ag-fg-3)]">· {run.status}{run.written !== null ? ` · ${run.written} written to Leads` : ''}</span>
            {workbenchTarget && openWorkbench && MOCK === 'off' && (
              <button type="button" data-testid="strategy-open-workbench"
                className="ml-auto rounded border border-white/10 px-2 py-0.5 text-[length:var(--ag-type-decision)] text-[var(--ag-fg-body)] hover:bg-white/[0.06]"
                onClick={() => { openWorkbench({ ...workbenchTarget, conversationId }); onWorkbenchOpened?.(); }}>
                Open in Workbench
              </button>
            )}
          </div>
          {run.outcome && <OutcomeBanner outcome={run.outcome} />}
          {run.reason && <div className="mt-1 text-[length:var(--ag-type-decision)] text-amber-300/90">{run.reason}</div>}
          {/* Flexible Discovery counts by match tier; the provider card's "qualified" is the strict count, so it is not shown there. */}
          {run.matches.length > 0 ? null : run.summary ? <ProviderRunSummaryCard response={run.response} /> : (
            <div className="mt-1 text-[length:var(--ag-type-decision)] text-muted-foreground" data-testid="strategy-run-no-summary">This run returned no provider summary; no totals are shown.</div>
          )}
          {overlap && overlap.perProvider.length > 1 && (
            <div className="mt-1.5 text-[length:var(--ag-type-decision)] text-muted-foreground" data-testid="strategy-run-overlap">
              {overlap.perProvider.map((p) => `${nameOf(p.provider)} ${p.discovered} (${p.onlyHere} only there)`).join(' · ')} · {overlap.combinedUnique} unique combined · {overlap.overlap} found by both
            </div>
          )}
          {run.matches.length > 0 && <FlexibleMatches matches={run.matches} originalRequest={run.originalRequest} />}
          {run.matches.length === 0 && (['qualified', 'pending'] as const).map((group) => {
            const rows = run.companies.filter((c) => c.verdict === group);
            if (!rows.length) return null;
            return (
              <section key={group} className="mt-2" aria-label={group === 'qualified' ? 'Qualified companies' : 'Companies needing verification'} data-testid={`strategy-group-${group}`}>
                <h4 className="text-[length:var(--ag-type-decision)] uppercase tracking-wide text-[var(--ag-fg-3)]">{group === 'qualified' ? `Qualified (${rows.length})` : `Needs verification (${rows.length})`}</h4>
                <ul className="mt-1 space-y-1.5">{rows.map((c) => <CompanyCard key={c.key} c={c} />)}</ul>
              </section>
            );
          })}
          {(run.excludedCount > 0 || run.companies.some((c) => c.verdict === 'rejected')) && (
            <div className="mt-2 text-[length:var(--ag-type-decision)] text-muted-foreground" data-testid="strategy-group-rejected">
              Rejected: {run.excludedCount + run.companies.filter((c) => c.verdict === 'rejected').length} {run.excludedCount === 1 ? 'company was' : 'companies were'} ruled out by your requirements (not written to Leads).
              {run.rejected.length > 0 && (
                <ul className="mt-1 space-y-0.5" data-testid="strategy-rejected-list">
                  {run.rejected.map((r) => (
                    <li key={`${r.name}:${r.domain ?? ''}`}><span className="text-foreground/80">{r.name}</span>{r.domain ? ` (${r.domain})` : ''}{r.reasons.length ? ` — ${r.reasons.join('; ')}` : ''}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
          {run.companies.length === 0 && run.excludedCount === 0 && <div className="mt-1 text-[length:var(--ag-type-decision)] text-muted-foreground">No companies were returned.</div>}
        </div>
      )}

      {history.length > 1 && (
        <table className="mt-3 w-full text-left text-[length:var(--ag-type-decision)] text-[var(--ag-fg-2)]" data-testid="strategy-comparison">
          <caption className="text-left text-[var(--ag-fg-3)] pb-1">Runs from this card</caption>
          <thead className="text-[var(--ag-fg-3)]"><tr><th className="font-normal">Strategy</th><th className="font-normal text-right">Companies</th><th className="font-normal text-right">Qualified</th><th className="font-normal text-right">Pending</th><th className="font-normal text-right">Rejected</th><th className="font-normal text-right">Spend</th></tr></thead>
          <tbody>
            {history.map((h) => (
              <tr key={h.strategy} className="tabular-nums">
                <th scope="row" className="font-normal text-foreground">{strategyLabel(h.strategy)}{h.failed ? ' ⚠' : ''}</th>
                <td className="text-right">{h.companies}</td><td className="text-right">{h.qualified}</td><td className="text-right">{h.pending}</td><td className="text-right">{h.rejected}</td>
                <td className="text-right">{[h.spend.apifyUsd > 0 ? usd(h.spend.apifyUsd) : null, h.spend.leadoceanRecords > 0 ? `${h.spend.leadoceanRecords} rec` : null].filter(Boolean).join(' + ') || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

const ROUTE_TONE = { checked: 'text-[var(--ag-fg-2)]', ranked_only: 'text-[var(--ag-fg-3)]', not_checkable: 'text-amber-200/80', screened: 'text-[var(--ag-fg-2)]' } as const;

/** What Agentory will check, requirement by requirement, before anything is bought. */
function RequirementList({ plan }: { plan: StrategyPlanView }) {
  if (!plan.requirements.length && !plan.interpretation.assumptions.length) return null;
  return (
    <div className="rounded-lg border border-white/[0.06] px-3 py-2" data-testid="strategy-requirements">
      <div className="text-[length:var(--ag-type-decision)] uppercase tracking-wide text-[var(--ag-fg-3)] mb-1">What Agentory will check</div>
      <ul className="space-y-0.5">
        {plan.requirements.map((r) => (
          <li key={r.label} className="flex items-start gap-1.5" data-testid="strategy-requirement">
            <span className={`shrink-0 text-[length:var(--ag-type-decision)] px-1 rounded border ${r.necessity === 'required' ? 'border-white/20 text-foreground' : 'border-white/[0.08] text-muted-foreground'}`}>{r.necessity === 'required' ? 'Required' : 'Preferred'}</span>
            <span className="text-foreground">{r.label}</span>
            <span className={`ml-auto text-right text-[length:var(--ag-type-decision)] ${ROUTE_TONE[r.route]}`} title={r.explanation}>{routeLine(r)}</span>
          </li>
        ))}
      </ul>
      {plan.interpretation.assumptions.map((a) => <div key={a} className="mt-1 text-[length:var(--ag-type-decision)] text-muted-foreground">Assumption: {a}</div>)}
      {plan.interpretation.disclosures.map((d) => <div key={d} className="mt-1 text-[length:var(--ag-type-decision)] text-amber-200/80">Not checked: {d}</div>)}
      {plan.interpretation.merged.map((m) => <div key={m.span} className="mt-1 text-[length:var(--ag-type-decision)] text-[var(--ag-fg-3)]">“{m.span}” is already covered: {m.reason}</div>)}
    </div>
  );
}

const OUTCOME_TONE: Record<OutcomeView['status'], string> = {
  completed: 'border-white/10 bg-white/[0.04] text-emerald-200/90',
  completed_with_shortfall: 'border-amber-300/25 bg-amber-300/[0.05] text-amber-200/90',
  needs_verification: 'border-amber-300/25 bg-amber-300/[0.05] text-amber-200/90',
  no_results: 'border-white/10 bg-white/[0.02] text-[var(--ag-fg-2)]',
  blocked: 'border-white/10 bg-white/[0.02] text-[var(--ag-fg-2)]',
  failed: 'border-red-300/25 bg-red-300/[0.05] text-red-200/90',
  cancelled: 'border-white/10 bg-white/[0.02] text-[var(--ag-fg-2)]',
};

/** The mission's outcome: only qualified companies count toward the number requested. */
function OutcomeBanner({ outcome }: { outcome: OutcomeView }) {
  return (
    <div className={`mt-2 rounded-lg border px-3 py-2 ${OUTCOME_TONE[outcome.status]}`} data-testid="strategy-outcome" data-status={outcome.status}>
      <div className="font-medium">{OUTCOME_LABEL[outcome.status]}</div>
      <div className="text-[12px]">{outcome.summary}</div>
      {outcome.nextStep && <div className="text-[length:var(--ag-type-decision)] opacity-80 mt-0.5">Next: {outcome.nextStep}</div>}
      <div className="text-[length:var(--ag-type-decision)] opacity-80 mt-0.5" data-testid="strategy-spend">Spend: {spendLine(outcome.spend)}</div>
    </div>
  );
}

const BM_TONE = { verified_b2b: 'text-emerald-300/90', likely_b2b: 'text-amber-200/80', mixed: 'text-amber-200/80', unknown: 'text-muted-foreground', not_b2b: 'text-muted-foreground' } as const;

function CompanyCard({ c }: { c: CompanyRow }) {
  return (
    <li className="rounded-md border border-white/[0.05] px-2.5 py-1.5" data-testid="strategy-company">
      <div className="flex items-center gap-1.5">
        <span className="text-foreground font-medium min-w-0 break-words [overflow-wrap:anywhere]">{c.name}</span>
        {c.domain && <span className="text-[length:var(--ag-type-decision)] text-[var(--ag-fg-3)] min-w-0 break-words [overflow-wrap:anywhere]">{c.domain}</span>}
        <span className={`ml-auto shrink-0 text-[length:var(--ag-type-decision)] ${VERDICT_TONE[c.verdict]}`}>{VERDICT_LABEL[c.verdict]}</span>
      </div>
      <div className="text-[length:var(--ag-type-decision)] text-[var(--ag-fg-3)]">
        {c.location ?? 'Location unknown'} · {c.industry.length ? c.industry.join(', ') : 'Industry unknown'} · Found by {c.providers.map(nameOf).join(' + ') || 'unknown'}
        {c.mergedRecords ? ` · ${c.mergedRecords + 1} records merged` : ''}
        {c.gaps.length ? ` · missing: ${c.gaps.join(', ').replace(/_/g, ' ')}` : ''}{c.disproven.length ? ` · disproven: ${c.disproven.join(', ').replace(/_/g, ' ')}` : ''}
      </div>
      {c.businessModel && (
        <div className="mt-0.5 text-[length:var(--ag-type-decision)]" data-testid="strategy-business-model">
          <span className={BM_TONE[c.businessModel.status]}>{BUSINESS_MODEL_LABEL[c.businessModel.status]}</span>
          {c.countedAsLikely && <span className="ml-1 text-amber-200/80" data-testid="strategy-counted-likely">· counted as a likely match</span>}
          {c.businessModel.quote ? <span className="text-[var(--ag-fg-2)]"> — “{c.businessModel.quote}”</span> : <span className="text-[var(--ag-fg-3)]"> — {c.businessModel.reason}</span>}
          {c.businessModel.url && <a href={c.businessModel.url} target="_blank" rel="noreferrer noopener" className="ml-1 inline-flex items-center gap-0.5 underline decoration-white/20 hover:text-foreground">source <ExternalLink className="h-2.5 w-2.5" aria-hidden /></a>}
          {c.businessModel.fetchedAt && <span className="text-[var(--ag-fg-3)]"> · read {c.businessModel.fetchedAt.slice(0, 10)}</span>}
        </div>
      )}
      {c.checks.map((k) => (
        <div key={`${k.dimension}-${k.reason}`} className={`mt-0.5 text-[length:var(--ag-type-decision)] ${k.result === 'pass' ? 'text-[var(--ag-fg-2)]' : 'text-[var(--ag-fg-3)]'}`} title={k.reason}>
          {k.result === 'pass' ? '✓' : k.result === 'fail' ? '✗' : '…'} {k.dimension.replace(/_/g, ' ')}: <span className="min-w-0 break-words [overflow-wrap:anywhere]">{k.reason}</span>
        </div>
      ))}
      {(c.website || c.linkedinUrl) && (
        <div className="mt-0.5 flex items-center gap-2 text-[length:var(--ag-type-decision)]">
          {c.website && <a href={c.website} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-0.5 underline decoration-white/20 hover:text-foreground">website <ExternalLink className="h-2.5 w-2.5" aria-hidden /></a>}
          {c.linkedinUrl && <a href={c.linkedinUrl} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-0.5 underline decoration-white/20 hover:text-foreground">LinkedIn <ExternalLink className="h-2.5 w-2.5" aria-hidden /></a>}
        </div>
      )}
      {c.signals.map((sg, i) => (
        <div key={`${sg.type}-${i}`} className="mt-0.5 flex items-center gap-1 text-[length:var(--ag-type-decision)] text-[var(--ag-fg-2)]">
          <span>{sg.type.replace(/_/g, ' ')}{sg.eventDate ? ` · ${sg.eventDate.slice(0, 10)}` : ' · undated'} · {nameOf(sg.provider)}</span>
          {sg.sourceUrl && <a href={sg.sourceUrl} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-0.5 underline decoration-white/20 hover:text-foreground">source <ExternalLink className="h-2.5 w-2.5" aria-hidden /></a>}
        </div>
      ))}
      {c.conflicts.map((x) => (
        <div key={x.field} className="mt-0.5 flex items-center gap-1 text-[length:var(--ag-type-decision)] text-amber-200/80">
          <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden /> {x.field.replace(/_/g, ' ')}: {x.values.map((v) => `${nameOf(v.provider)} says ${v.value}`).join(' · ')}
        </div>
      ))}
    </li>
  );
}

const TIER_TONE: Record<MatchTier, string> = {
  strong: 'text-emerald-300/90 border-white/10', close: 'text-sky-300/90 border-sky-300/30',
  exploratory: 'text-amber-200/80 border-amber-200/25', insufficient: 'text-muted-foreground border-white/10',
};
const STATUS_TONE = { verified: 'text-emerald-300/90', inferred: 'text-amber-200/80', unknown: 'text-[var(--ag-fg-3)]' } as const;

/** Flexible Discovery's companies by tier, each attribute marked verified / inferred / unknown, with sources. */
function FlexibleMatches({ matches, originalRequest }: { matches: FlexibleMatchView[]; originalRequest: string | null }) {
  return (
    <div className="mt-2 space-y-2" data-testid="strategy-flexible-matches">
      {originalRequest && <div className="text-[length:var(--ag-type-decision)] text-[var(--ag-fg-3)]" data-testid="strategy-original-request">Your request: “{originalRequest}”</div>}
      {(['strong', 'close', 'exploratory', 'insufficient'] as const).map((tier) => {
        const rows = matches.filter((m) => m.tier === tier);
        if (!rows.length) return null;
        return (
          <section key={tier} aria-label={TIER_LABEL[tier]} data-testid={`strategy-tier-${tier}`}>
            <h4 className="text-[length:var(--ag-type-decision)] uppercase tracking-wide text-[var(--ag-fg-3)]">{TIER_LABEL[tier]} ({rows.length})</h4>
            <ul className="mt-1 space-y-1.5">
              {rows.map((m) => (
                <li key={m.leadKey || m.name} className="rounded-md border border-white/[0.05] px-2.5 py-1.5" data-testid="strategy-match">
                  <div className="flex items-center gap-1.5">
                    <span className="text-foreground font-medium min-w-0 break-words [overflow-wrap:anywhere]">{m.name}</span>
                    {m.domain && <span className="text-[length:var(--ag-type-decision)] text-[var(--ag-fg-3)] min-w-0 break-words [overflow-wrap:anywhere]">{m.domain}</span>}
                    <span className={`ml-auto shrink-0 rounded border px-1 text-[length:var(--ag-type-decision)] ${TIER_TONE[m.tier]}`}>{TIER_LABEL[m.tier]}</span>
                  </div>
                  {m.why.length > 0 && <div className="text-[length:var(--ag-type-decision)] text-muted-foreground">{m.why.join('; ')}</div>}
                  <ul className="mt-0.5 grid grid-cols-1 gap-x-3 text-[length:var(--ag-type-decision)] sm:grid-cols-2">
                    {m.attributes.map((a) => (
                      <li key={a.name} className="min-w-0 break-words [overflow-wrap:anywhere]" title={a.value} data-testid="strategy-match-attribute" data-status={a.status}>
                        <span className="text-[var(--ag-fg-3)]">{ATTRIBUTE_LABEL[a.name] ?? a.name}:</span> <span className={STATUS_TONE[a.status]}>{a.status}</span> <span className="text-[var(--ag-fg-2)]">{a.value}</span>
                      </li>
                    ))}
                  </ul>
                  {m.sources.length > 0 && (
                    <div className="mt-0.5 flex flex-wrap gap-x-2 text-[length:var(--ag-type-decision)]">
                      {m.sources.map((u) => (
                        <a key={u} href={u} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 text-muted-foreground hover:text-foreground">
                          <ExternalLink className="h-3 w-3" aria-hidden />{(() => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return 'source'; } })()}
                        </a>
                      ))}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

/** G3: who gets what, within which limits — one compact line per provider. */
function AllocationLine({ budget }: { budget: NonNullable<StrategyPlanView['budget']> }) {
  return (
    <div className="text-[length:var(--ag-type-decision)] text-muted-foreground space-y-0.5" data-testid="strategy-allocation">
      {budget.providers.map((p) => (
        <div key={p.provider} data-testid={`strategy-allocation-${p.provider}`} data-used={p.used ? 'true' : 'false'}>
          <span className="text-[var(--ag-fg-body)]">{p.provider === 'apify' ? 'Apify' : 'LeadOcean'}</span>{': '}
          {!p.used ? (p.provider === 'apify' ? 'not used — $0, 0 calls' : 'not used — 0 records, 0 calls')
            : p.provider === 'apify' ? `up to $${p.worstCase.apifyUsd.toFixed(4)} of a $${(p.ceiling.apifyUsd ?? 0).toFixed(2)} limit · ${p.steps} step${p.steps === 1 ? '' : 's'}`
            : `up to ${p.worstCase.leadoceanRecords} of ${p.ceiling.leadoceanRecords ?? 0} records · ${p.steps} step${p.steps === 1 ? '' : 's'}`}
        </div>
      ))}
      {budget.totalUsd !== null && <div>Total limit: ${budget.totalUsd.toFixed(2)} (caps Apify; LeadOcean is billed in records)</div>}
      {budget.explanation && <div className="text-[var(--ag-fg-3)]">{budget.explanation}</div>}
    </div>
  );
}

/**
 * G2: where this search comes from — one line per source, only the sources that contributed,
 * then what ATLAS will actually search for. Compact on purpose: no warning cards.
 */
function ProvenanceCard({ provenance }: { provenance: NonNullable<StrategyPlanView['provenance']> }) {
  const groups = (['request', 'brain_default', 'brain_memory', 'gpt_inferred', 'system'] as const)
    .map((g) => [g, provenance.entries.filter((e) => e.group === g)] as const).filter(([, es]) => es.length > 0);
  const tag = (e: (typeof provenance.entries)[number]) =>
    [e.necessity === 'mandatory' ? null : e.necessity, e.relaxed ? 'relaxed to a preference' : null,
      e.alsoFrom.length ? `also ${e.alsoFrom.filter((x) => x !== e.group).map((x) => x.replace(/_/g, ' ')).join(', ')}` : null].filter(Boolean).join(' · ');
  return (
    <div className="rounded-lg border border-white/[0.07] bg-white/[0.02] px-3 py-2 space-y-1 text-[length:var(--ag-type-decision)]" data-testid="strategy-provenance">
      {groups.map(([g, es]) => (
        <div key={g} data-testid={`strategy-provenance-${g}`}>
          <span className="text-muted-foreground">{PROVENANCE_QUESTION[g]}: </span>
          {es.map((e, i) => (
            <span key={e.id} className="text-foreground" data-testid="strategy-provenance-item" data-necessity={e.necessity} data-relaxed={e.relaxed ? 'true' : 'false'}>
              {i > 0 && <span className="text-[var(--ag-fg-3)]">; </span>}
              {e.label}
              {tag(e) && <span className="text-[var(--ag-fg-3)]"> ({tag(e)})</span>}
            </span>
          ))}
        </div>
      ))}
      {provenance.notApplied.length > 0 && (
        <div className="text-muted-foreground" data-testid="strategy-provenance-not-applied">
          Not applied: {provenance.notApplied.map((n) => `${n.values.join(', ')} — ${n.reason}`).join('; ')}
        </div>
      )}
      {provenance.refusedMemory.length > 0 && (
        <div className="text-[var(--ag-fg-3)]" data-testid="strategy-provenance-refused-memory">
          Memories not used: {provenance.refusedMemory.map((r) => `${r.value} (${r.reason})`).join('; ')}
        </div>
      )}
      <div className="pt-0.5 text-[var(--ag-fg-2)]" data-testid="strategy-search-for">
        <span className="text-muted-foreground">ATLAS will search for: </span>
        {provenance.searchFor.required.length ? provenance.searchFor.required.join(' · ') : 'no required filters'}
        {provenance.searchFor.preferred.length > 0 && <span className="text-[var(--ag-fg-3)]"> · ranked by {provenance.searchFor.preferred.join(', ')}</span>}
      </div>
    </div>
  );
}

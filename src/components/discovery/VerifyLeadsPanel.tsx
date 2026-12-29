// Verify EXISTING ATLAS companies: the plan (free) → the owner's approval → the run.
// Shown by the chat card ("@ATLAS verify the ten companies from my previous discovery") and by
// the Lead Library's Verify actions. Every figure and verdict is the server's (leadVerification.ts).

import { useEffect, useRef, useState } from 'react';
import { Loader2, ShieldCheck } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { useWorkspace } from '@/contexts/WorkspaceContext';
import { invokeFunction } from '@/lib/agentoryApi';
import type { Invoke } from '@/lib/strategyDiscovery';
import {
  factWords, planVerification, readLimit, runVerification, usd,
  type VerifyCaps, type VerifyPlanView, type VerifyRunView, type VerifySelection,
} from '@/lib/leadVerification';

const invoke = invokeFunction as unknown as Invoke;
const RECORD_WORDS: Record<string, string> = { buy: 'read LinkedIn record', reuse: 'record reused', not_needed: 'record not needed', impossible: 'record impossible' };
const SITE_WORDS: Record<string, string> = { buy: 'read website', if_identity_matches: 'website if identity matches', reuse: 'website reading reused', not_needed: 'website not needed', impossible: 'website impossible' };
const firstFive = (xs: string[]) => `${xs.slice(0, 5).join(', ')}${xs.length > 5 ? ` and ${xs.length - 5} more` : ''}`;
const VERDICT_TONE = { qualified: 'text-tone-pos/90', pending: 'text-tone-attn/80', rejected: 'text-muted-foreground' } as const;

/**
 * Planning reads the original request with a small model call, so it starts only from a person's click:
 * the Verify button that opened the panel, or, with `waitForClick` (a card inside a conversation, which
 * is shown again whenever the chat is opened), the panel's own button.
 */
export function VerifyLeadsPanel({ selection, title, invokeOverride, waitForClick = false }: { selection: VerifySelection; title?: string; invokeOverride?: Invoke; waitForClick?: boolean }) {
  const call = invokeOverride ?? invoke;
  const { workspaceId } = useWorkspace();
  const qc = useQueryClient();
  const [plan, setPlan] = useState<VerifyPlanView | null>(null);
  const [run, setRun] = useState<VerifyRunView | null>(null);
  const [state, setState] = useState<'waiting' | 'planning' | 'idle' | 'running'>(waitForClick ? 'waiting' : 'planning');
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [approved, setApproved] = useState(false);
  const [limits, setLimits] = useState({ apify: '', model: '' });
  const [limitError, setLimitError] = useState<string | null>(null);
  const inFlight = useRef(false);
  const key = JSON.stringify(selection);

  const makePlan = async (caps?: VerifyCaps) => {
    if (!workspaceId) { setError('Choose a workspace first.'); setState('idle'); return; }
    setState('planning'); setError(null); setRun(null); setApproved(false); setNote(null); setLimitError(null);
    const r = await planVerification(call, workspaceId, selection, caps);
    if (r.ok) { setPlan(r.value); setLimits({ apify: String(r.value.caps.apifyUsd), model: String(r.value.caps.modelUsd) }); } else { setPlan(null); setError(r.error); }
    setState('idle');
  };
  useEffect(() => {
    // Deferred and cancelled on cleanup: development mode runs effects twice, and each plan costs a model call.
    if (!waitForClick) { const t = setTimeout(() => void makePlan(), 0); return () => clearTimeout(t); }
    setPlan(null); setRun(null); setError(null); setNote(null); setState('waiting');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, workspaceId, waitForClick]);

  // A limit is part of the signed approval, so a new one needs a new plan before anything can run.
  const limitsChanged = !!plan && (Number(limits.apify) !== plan.caps.apifyUsd || Number(limits.model) !== plan.caps.modelUsd || !limits.apify.trim() || !limits.model.trim());
  const updateLimits = () => {
    const a = readLimit(limits.apify, plan?.maxCaps?.apifyUsd ?? null), m = readLimit(limits.model, plan?.maxCaps?.modelUsd ?? null);
    if (a.ok === false) { setLimitError(`Apify limit: ${a.error}`); return; }
    if (m.ok === false) { setLimitError(`Model limit: ${m.error}`); return; }
    void makePlan({ apifyUsd: a.value, modelUsd: m.value });
  };

  const execute = async () => {
    if (!plan || !workspaceId || inFlight.current) return;
    inFlight.current = true; setState('running'); setError(null); setNote(null);
    try {
      const r = await runVerification(call, workspaceId, plan);
      if (!r.ok) { setError(r.error); return; }
      if (r.value.kind === 'running') { setNote(r.value.note); return; }
      setRun(r.value.view);
      await qc.invalidateQueries({ queryKey: ['lead-library', workspaceId] });
    } finally { inFlight.current = false; setState('idle'); }
  };

  return (
    <div className="ag-card mt-4 p-4 sm:p-5 text-[13.5px] leading-[1.55] text-[var(--ag-fg-2)]" data-testid="verify-leads-panel">
      <div className="ag-card__eyebrow"><ShieldCheck className="h-3.5 w-3.5" aria-hidden />ATLAS · Verification plan</div>
      <h4 className="ag-card__title">{title ?? 'Verify existing companies'}</h4>
      <p className="mt-1 text-[13px] text-[var(--ag-fg-3)]">Checks the companies already on record. It does not search for new companies.</p>
      {waitForClick && !plan && (state === 'waiting' || state === 'idle') && (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <Button size="sm" className="ag-btn ag-btn-primary h-8 rounded-lg px-4 text-[13px]" onClick={() => void makePlan()} data-testid="verify-prepare">Prepare the plan</Button>
          <span className="text-[13px] text-[var(--ag-fg-3)]">Reads the original request with a small AI call. No company data is bought until you approve the plan.</span>
        </div>
      )}
      {state === 'planning' && <p className="mt-3 flex items-center gap-1.5"><Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />Preparing the verification plan (a small AI call; no company data is bought)…</p>}
      {error && <p className="mt-3 text-tone-attn" role="alert">{error}</p>}
      {plan && !run && (
        <div className="mt-4 space-y-4">
          {plan.discovery.request && <p>From the discovery: <span className="text-[var(--ag-fg)]">“{plan.discovery.request}”</span></p>}
          <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div><dt className="text-[length:var(--ag-type-decision)] text-[var(--ag-fg-3)]">Companies</dt><dd className="mt-0.5 text-[20px] font-semibold tabular-nums text-[var(--ag-fg)]">{plan.companies.length}</dd></div>
            <div><dt className="text-[length:var(--ag-type-decision)] text-[var(--ag-fg-3)]">Evidence reused</dt><dd className="mt-0.5 text-[20px] font-semibold tabular-nums text-[var(--ag-fg)]">{plan.reusedEvidence}</dd></div>
            <div><dt className="text-[length:var(--ag-type-decision)] text-[var(--ag-fg-3)]">Open gaps</dt><dd className="mt-1 text-[13px] text-[var(--ag-fg)]">{Object.entries(plan.gapSummary).filter(([, n]) => n > 0).map(([k, n]) => `${k.replace('_', ' ')} ${n}`).join(', ') || 'None'}</dd></div>
          </dl>
          {plan.rejectedByTeam.length > 0 && (
            <p data-testid="verify-left-out">Left out because your team marked {plan.rejectedByTeam.length === 1 ? 'it' : 'them'} “Not a fit”: {firstFive(plan.rejectedByTeam)}. To check one anyway, select it yourself.</p>
          )}
          {plan.excludedByBrain.length > 0 && (
            <p data-testid="verify-excluded">Left out because your Company Brain excludes {plan.excludedByBrain.length === 1 ? 'it' : 'them'}: {firstFive(plan.excludedByBrain)}. Selecting a company does not lift this; change the exclusion in your Company Brain.</p>
          )}
          {(plan.criteriaChanges.added.length > 0 || plan.criteriaChanges.removed.length > 0) && (
            <p className="text-tone-attn">Criteria changed since discovery: {[...plan.criteriaChanges.added.map((x) => `+${x}`), ...plan.criteriaChanges.removed.map((x) => `−${x}`)].join(', ')}</p>
          )}
          <ul className="ag-inset max-h-64 divide-y divide-[var(--ag-hairline)] overflow-auto" data-testid="verify-plan-companies">
            {plan.companies.map((c) => (
              <li key={c.leadId} className="px-3 py-2">
                <span className="font-medium text-[var(--ag-fg)]">{c.name ?? c.domain ?? 'Unnamed'}</span>
                <span className="text-[var(--ag-fg-3)]"> · {RECORD_WORDS[c.record] ?? c.record} · {SITE_WORDS[c.website] ?? c.website}</span>
                {c.reused.length > 0 && <span> · reuses {c.reused.join(', ')}</span>}
                {c.blockers.length > 0 && <div className="text-tone-attn">{c.blockers.join('; ')}</div>}
                {c.gaps.length > 0 && <div className="text-[var(--ag-fg-3)]">Gaps: {c.gaps.map((g) => g.dimension).join(', ')}</div>}
              </li>
            ))}
          </ul>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <p className="text-[length:var(--ag-type-decision)] text-[var(--ag-fg-3)]">Providers</p>
              <p className="mt-0.5">{plan.providers.length ? plan.providers.map((p) => `${p.provider} — ${p.step} (${p.key} key)`).join('; ') : 'None needed'}</p>
            </div>
            <div>
              <p className="text-[length:var(--ag-type-decision)] text-[var(--ag-fg-3)]">Worst-case estimate · limit</p>
              <p className="mt-0.5 tabular-nums">Apify {usd(plan.estimate.apifyUsd)} · model {usd(plan.estimate.modelUsd)} — limits {usd(plan.caps.apifyUsd)} / {usd(plan.caps.modelUsd)}</p>
            </div>
          </div>
          {plan.status !== 'nothing_to_buy' && (
            <form className="flex flex-wrap items-end gap-3 text-[13px]" onSubmit={(e) => { e.preventDefault(); updateLimits(); }} data-testid="verify-limits">
              {([['apify', 'Apify limit ($)'], ['model', 'Model limit ($)']] as const).map(([k, label]) => (
                <label key={k} className="flex flex-col gap-1 text-[var(--ag-fg-3)]">{label}
                  <input type="text" inputMode="decimal" className="h-8 w-28 rounded-lg border border-[var(--ag-hairline)] bg-transparent px-2 tabular-nums text-[var(--ag-fg)]" value={limits[k]}
                    disabled={state !== 'idle'} onChange={(e) => { setLimits((l) => ({ ...l, [k]: e.target.value })); setApproved(false); setLimitError(null); }} data-testid={`verify-limit-${k}`} />
                </label>
              ))}
              <Button type="submit" size="sm" variant="outline" className="h-8 rounded-lg text-[13px]" disabled={!limitsChanged || state !== 'idle'} data-testid="verify-update-limits">Update plan</Button>
              {limitError && <p className="basis-full text-tone-attn" role="alert">{limitError}</p>}
            </form>
          )}
          <p className="text-[var(--ag-fg-3)]"><span className="text-tone-neg/90">Will never:</span> {plan.never.join(', ')}. LeadOcean records: {plan.estimate.leadoceanRecords}. Firecrawl calls: {plan.estimate.firecrawlCalls}.</p>
          {plan.status === 'blocked' && <p className="text-tone-attn" role="alert">{plan.blockedReason}</p>}
          {plan.status === 'nothing_to_buy' && <p>All needed evidence is already on file and still valid: verifying costs $0.</p>}
          {plan.status !== 'blocked' && (
            <div className="ag-card__foot">
              <label className="flex min-w-0 flex-1 items-start gap-2 text-[13px]">
                <input type="checkbox" className="mt-[3px]" checked={approved} disabled={limitsChanged} onChange={(e) => setApproved(e.target.checked)} data-testid="verify-approve" />
                <span>I approve up to {usd(plan.caps.apifyUsd)} Apify and {usd(plan.caps.modelUsd)} model spend for {plan.companies.length === 1 ? 'this company' : `these ${plan.companies.length} companies`}.</span>
              </label>
              <div className="ag-card__actions">
                <Button size="sm" className="ag-btn ag-btn-primary h-8 rounded-lg px-4 text-[13px]" disabled={!approved || limitsChanged || state !== 'idle'} onClick={execute} data-testid="verify-run">
                  {state === 'running' ? <><Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />Verifying…</> : 'Verify'}
                </Button>
              </div>
            </div>
          )}
          {note && <p>{note} <button type="button" className="underline underline-offset-2" onClick={execute}>Check again</button></p>}
        </div>
      )}
      {run && (
        <div className="mt-4 space-y-3" data-testid="verify-results">
          <p><span className={VERDICT_TONE.qualified}>{run.counts.qualified} qualified</span> · <span className={VERDICT_TONE.pending}>{run.counts.pending} pending review</span> · <span className={VERDICT_TONE.rejected}>{run.counts.rejected} rejected</span>
            {run.status === 'partial' && !run.problems.length && <span className="text-tone-attn"> · partial: {run.stopped.join('; ')}</span>}</p>
          {run.rejectedByTeam.length > 0 && (
            <p data-testid="verify-run-left-out">Not checked, because your team marked {run.rejectedByTeam.length === 1 ? 'it' : 'them'} “Not a fit” after the plan was made: {firstFive(run.rejectedByTeam)}. To check one anyway, select it yourself.</p>
          )}
          {run.excludedByBrain.length > 0 && (
            <p data-testid="verify-run-excluded">Not checked, because your Company Brain excludes {run.excludedByBrain.length === 1 ? 'it' : 'them'}: {firstFive(run.excludedByBrain)}. Change the exclusion in your Company Brain to allow {run.excludedByBrain.length === 1 ? 'it' : 'them'}.</p>
          )}
          {run.problems.map((p) => (
            <div key={`${p.step}:${p.detail}`} className="ag-inset px-3 py-2" role="alert" data-testid="verify-problem">
              <p className="font-medium text-tone-attn">{p.provider} did not complete the {p.step} check</p>
              <p>Reason: {p.detail}{/[.!?]$/.test(p.detail) ? '' : '.'}{p.charged === 'no' ? ' Nothing was charged for it.' : ''}</p>
              {p.action && <p className="text-[var(--ag-fg-3)]">{p.action}</p>}
            </div>
          ))}
          <ul className="ag-inset max-h-80 divide-y divide-[var(--ag-hairline)] overflow-auto">
            {run.results.map((r) => (
              <li key={r.leadId} className="px-3 py-2">
                <span className="font-medium text-[var(--ag-fg)]">{r.name ?? r.domain}</span> <span className={VERDICT_TONE[r.verdict]}>{r.verdict}</span>
                <div className="text-[var(--ag-fg-3)]">HQ {factWords(r.facts.headquarters.status)}{r.facts.headquarters.value ? ` (${r.facts.headquarters.value})` : ''} · size {factWords(r.facts.companySize.status)} · industry {factWords(r.facts.industry.status)}{r.facts.industry.value ? ` (${r.facts.industry.value})` : ''} · business model {factWords(r.facts.businessModel.status)}</div>
                {r.facts.businessModel.quote && <div className="italic text-[var(--ag-fg-3)]">“{r.facts.businessModel.quote}”{r.facts.businessModel.url ? ` — ${r.facts.businessModel.url}` : ''}</div>}
                {r.failedChecks.length > 0 && <div className="text-tone-attn">{r.failedChecks.map((c) => c.reason).join(' · ')}</div>}
                {r.remainingGaps.length > 0 && <div className="text-[var(--ag-fg-3)]">Remaining: {r.remainingGaps.map((g) => g.reason).join(' · ')}</div>}
              </li>
            ))}
          </ul>
          <p className="text-[length:var(--ag-type-decision)] text-[var(--ag-fg-3)] tabular-nums">Spend — estimated: Apify {usd(run.spend.estimated.apifyUsd)}, model {usd(run.spend.estimated.modelUsd)} · reserved: Apify {usd(run.spend.reserved.apifyUsd)} · actual (Apify receipts): {usd(run.spend.actual.apifyUsd)} · LeadOcean {run.spend.leadoceanRecords} · Firecrawl {run.spend.firecrawlCalls}{run.updated !== null ? ` · ${run.updated} leads updated` : ''}</p>
          <Button size="sm" variant="outline" className="h-8 rounded-lg text-[13px]" onClick={() => void makePlan()}>Plan again</Button>
        </div>
      )}
    </div>
  );
}

export default VerifyLeadsPanel;

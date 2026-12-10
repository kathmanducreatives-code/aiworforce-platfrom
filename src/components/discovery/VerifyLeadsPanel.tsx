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
  factWords, planVerification, runVerification, usd,
  type VerifyPlanView, type VerifyRunView, type VerifySelection,
} from '@/lib/leadVerification';

const invoke = invokeFunction as unknown as Invoke;
const RECORD_WORDS: Record<string, string> = { buy: 'read LinkedIn record', reuse: 'record reused', not_needed: 'record not needed', impossible: 'record impossible' };
const SITE_WORDS: Record<string, string> = { buy: 'read website', if_identity_matches: 'website if identity matches', reuse: 'website reading reused', not_needed: 'website not needed', impossible: 'website impossible' };
const VERDICT_TONE = { qualified: 'text-emerald-300/90', pending: 'text-amber-200/80', rejected: 'text-muted-foreground' } as const;

export function VerifyLeadsPanel({ selection, title, invokeOverride }: { selection: VerifySelection; title?: string; invokeOverride?: Invoke }) {
  const call = invokeOverride ?? invoke;
  const { workspaceId } = useWorkspace();
  const qc = useQueryClient();
  const [plan, setPlan] = useState<VerifyPlanView | null>(null);
  const [run, setRun] = useState<VerifyRunView | null>(null);
  const [state, setState] = useState<'planning' | 'idle' | 'running'>('planning');
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [approved, setApproved] = useState(false);
  const inFlight = useRef(false);
  const key = JSON.stringify(selection);

  const makePlan = async () => {
    if (!workspaceId) { setError('Choose a workspace first.'); setState('idle'); return; }
    setState('planning'); setError(null); setRun(null); setApproved(false); setNote(null);
    const r = await planVerification(call, workspaceId, selection);
    if (r.ok) setPlan(r.value); else { setPlan(null); setError(r.error); }
    setState('idle');
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void makePlan(); }, [key, workspaceId]);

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
    <div className="mt-2 rounded-xl border border-white/[0.08] bg-white/[0.02] p-3 text-xs" data-testid="verify-leads-panel">
      <div className="flex items-center gap-2 font-medium text-foreground">
        <ShieldCheck className="h-3.5 w-3.5 text-primary" />{title ?? 'Verify existing companies'}
      </div>
      {state === 'planning' && <p className="mt-2 flex items-center gap-1 text-muted-foreground"><Loader2 className="h-3 w-3 animate-spin" />Preparing the verification plan (nothing is bought)…</p>}
      {error && <p className="mt-2 text-amber-200/90" role="alert">{error}</p>}
      {plan && !run && (
        <div className="mt-2 space-y-2">
          {plan.discovery.request && <p className="text-muted-foreground">From the discovery: “{plan.discovery.request}”</p>}
          <p><span className="font-semibold">{plan.companies.length}</span> companies · <span className="font-semibold">{plan.reusedEvidence}</span> pieces of evidence reused ·
            open gaps: {Object.entries(plan.gapSummary).filter(([, n]) => n > 0).map(([k, n]) => `${k.replace('_', ' ')} ${n}`).join(', ') || 'none'}</p>
          {(plan.criteriaChanges.added.length > 0 || plan.criteriaChanges.removed.length > 0) && (
            <p className="text-amber-200/80">Criteria changed since discovery: {[...plan.criteriaChanges.added.map((x) => `+${x}`), ...plan.criteriaChanges.removed.map((x) => `−${x}`)].join(', ')}</p>
          )}
          <ul className="max-h-56 space-y-1 overflow-auto" data-testid="verify-plan-companies">
            {plan.companies.map((c) => (
              <li key={c.leadId} className="rounded-md bg-white/[0.02] px-2 py-1">
                <span className="font-medium">{c.name ?? c.domain ?? 'Unnamed'}</span>
                <span className="text-muted-foreground"> · {RECORD_WORDS[c.record] ?? c.record} · {SITE_WORDS[c.website] ?? c.website}</span>
                {c.reused.length > 0 && <span className="text-emerald-300/80"> · reuses {c.reused.join(', ')}</span>}
                {c.blockers.length > 0 && <div className="text-amber-200/80">{c.blockers.join('; ')}</div>}
                {c.gaps.length > 0 && <div className="text-muted-foreground">Gaps: {c.gaps.map((g) => g.dimension).join(', ')}</div>}
              </li>
            ))}
          </ul>
          <div className="rounded-md border border-white/[0.06] px-2 py-1.5">
            <p>Providers: {plan.providers.length ? plan.providers.map((p) => `${p.provider} — ${p.step} (${p.key} key)`).join('; ') : 'none needed'}</p>
            <p>Worst-case estimate: Apify {usd(plan.estimate.apifyUsd)} · model {usd(plan.estimate.modelUsd)} — limits {usd(plan.caps.apifyUsd)} / {usd(plan.caps.modelUsd)}</p>
            <p className="text-muted-foreground">Never: {plan.never.join(', ')}. LeadOcean records: {plan.estimate.leadoceanRecords}. Firecrawl calls: {plan.estimate.firecrawlCalls}.</p>
          </div>
          {plan.status === 'blocked' && <p className="text-amber-200/90" role="alert">{plan.blockedReason}</p>}
          {plan.status === 'nothing_to_buy' && <p className="text-emerald-300/80">All needed evidence is already on file and still valid: verifying costs $0.</p>}
          {plan.status !== 'blocked' && (
            <div className="flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-1.5">
                <input type="checkbox" checked={approved} onChange={(e) => setApproved(e.target.checked)} data-testid="verify-approve" />
                I approve up to {usd(plan.caps.apifyUsd)} Apify and {usd(plan.caps.modelUsd)} model spend for these {plan.companies.length} companies.
              </label>
              <Button size="sm" className="h-7 text-[11px]" disabled={!approved || state !== 'idle'} onClick={execute} data-testid="verify-run">
                {state === 'running' ? <><Loader2 className="mr-1 h-3 w-3 animate-spin" />Verifying…</> : 'Verify'}
              </Button>
            </div>
          )}
          {note && <p className="text-muted-foreground">{note} <button className="underline" onClick={execute}>Check again</button></p>}
        </div>
      )}
      {run && (
        <div className="mt-2 space-y-2" data-testid="verify-results">
          <p><span className={VERDICT_TONE.qualified}>{run.counts.qualified} qualified</span> · <span className={VERDICT_TONE.pending}>{run.counts.pending} pending review</span> · <span className={VERDICT_TONE.rejected}>{run.counts.rejected} rejected</span>
            {run.status === 'partial' && <span className="text-amber-200/80"> · partial: {run.stopped.join('; ')}</span>}</p>
          <ul className="max-h-72 space-y-1.5 overflow-auto">
            {run.results.map((r) => (
              <li key={r.leadId} className="rounded-md bg-white/[0.02] px-2 py-1">
                <span className="font-medium">{r.name ?? r.domain}</span> <span className={VERDICT_TONE[r.verdict]}>{r.verdict}</span>
                <div className="text-muted-foreground">HQ {factWords(r.facts.headquarters.status)}{r.facts.headquarters.value ? ` (${r.facts.headquarters.value})` : ''} · size {factWords(r.facts.companySize.status)} · industry {factWords(r.facts.industry.status)}{r.facts.industry.value ? ` (${r.facts.industry.value})` : ''} · business model {factWords(r.facts.businessModel.status)}</div>
                {r.facts.businessModel.quote && <div className="italic text-muted-foreground">“{r.facts.businessModel.quote}”{r.facts.businessModel.url ? ` — ${r.facts.businessModel.url}` : ''}</div>}
                {r.failedChecks.length > 0 && <div className="text-amber-200/80">{r.failedChecks.map((c) => c.reason).join(' · ')}</div>}
                {r.remainingGaps.length > 0 && <div className="text-muted-foreground">Remaining: {r.remainingGaps.map((g) => g.reason).join(' · ')}</div>}
              </li>
            ))}
          </ul>
          <p className="text-muted-foreground">Spend — estimated: Apify {usd(run.spend.estimated.apifyUsd)}, model {usd(run.spend.estimated.modelUsd)} · reserved: Apify {usd(run.spend.reserved.apifyUsd)} · actual (Apify receipts): {usd(run.spend.actual.apifyUsd)} · LeadOcean {run.spend.leadoceanRecords} · Firecrawl {run.spend.firecrawlCalls}{run.updated !== null ? ` · ${run.updated} leads updated` : ''}</p>
          <Button size="sm" variant="outline" className="h-7 text-[11px]" onClick={makePlan}>Plan again</Button>
        </div>
      )}
    </div>
  );
}

export default VerifyLeadsPanel;

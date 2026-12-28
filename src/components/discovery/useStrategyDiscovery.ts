// THE ATLAS PLAN → APPROVE → RUN STATE, shared by its two presentations: the mission card's
// StrategyDiscoveryPanel and the signal dossier's QualificationPlanPanel. Moved verbatim from the
// first, so both send the same requests, bind the same limits and need the same approval.
// The server decides everything (plan hash, signed token, ceilings, role); this only holds the answers.

import { useState } from 'react';
import { useWorkspace } from '@/contexts/WorkspaceContext';
import { invokeFunction } from '@/lib/agentoryApi';
import { supabase } from '@/integrations/supabase/client';
import {
  comparisonRow, planStrategy, runStateOf, runStrategy,
  type BudgetInput, type ComparisonRow, type DiscoveryMode, type Invoke, type RunState, type StrategyChoice, type StrategyPlanView, type StrategyRunView,
} from '@/lib/strategyDiscovery';
import { serverInvoke, simulatedInvoke, strategyDiscoveryMockMode, type Simulation } from '@/lib/strategyDiscoveryMock';
import simulation from '@/lib/__fixtures__/strategyDiscoverySimulation.json';
import { localSimulation } from './devSimulation';

// Development-only simulation (strategyDiscoveryMock.ts): never active in a production build.
export const MOCK = strategyDiscoveryMockMode();
// A scenario from `npm run dev:atlas -- <scenario> --preview` replaces the committed simulation.
// `import.meta.env.DEV` is a build-time constant: in a production build both simulations are dead
// code and Vite drops them (no simulator URL, header or fixture reaches the bundle).
const invoke: Invoke = !import.meta.env.DEV || MOCK === 'off' ? invokeFunction as unknown as Invoke : MOCK === 'server' ? serverInvoke(undefined, async () => (await supabase.auth.getSession()).data.session?.access_token ?? null)
  : simulatedInvoke(MOCK, (localSimulation ?? simulation) as unknown as Simulation);

export interface StrategyDiscoveryInput { messageId: string; query: string; requestedCount: number | null; signalId: string | null }
export type LimitDraft = { totalUsd: string; apifyUsd: string; leadoceanRecords: string };

/** The typed limits, or null when one is not a number of 0 or more. An empty field = the server's default. */
export function parseLimits(draft: LimitDraft): BudgetInput | null {
  const n = (x: string) => (x.trim() === '' ? null : Number(x));
  const b: BudgetInput = { totalUsd: n(draft.totalUsd), apifyUsd: n(draft.apifyUsd), leadoceanRecords: n(draft.leadoceanRecords) };
  return [b.totalUsd, b.apifyUsd, b.leadoceanRecords].some((x) => x !== null && x !== undefined && (!Number.isFinite(x) || x < 0)) ? null : b;
}
const LIMIT_ERROR = 'Limits must be numbers of 0 or more.';

export function useStrategyDiscovery({ messageId, query, requestedCount, signalId }: StrategyDiscoveryInput) {
  const { workspaceId: realWorkspace } = useWorkspace();
  // The development simulation needs no workspace: nothing reaches a server.
  const workspaceId = realWorkspace ?? (MOCK !== 'off' ? 'simulated-workspace' : null);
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
    const b = parseLimits(draft);
    if (!b) { setError(LIMIT_ERROR); return; }
    void makePlan(choice, reviewOnly, acceptLikely, mode, b);
  };

  /**
   * Change a setting WITHOUT planning (planning reads the request with a model, so the dossier plans only
   * on an explicit click). Any plan and approval on screen belonged to the old settings, so both are dropped.
   */
  const configure = (next: { choice?: StrategyChoice; mode?: DiscoveryMode; draft?: Partial<LimitDraft> }) => {
    if (state !== 'idle') return;
    if (next.choice) setChoice(next.choice);
    if (next.mode) setMode(next.mode);
    if (next.draft) setDraft((d) => ({ ...d, ...next.draft }));
    setPlan(null); setApproved(false); setReviewOnly(false); setRun(null); setError(null); setRunStatus(null); setStaleApproval(false);
  };
  /** Plan with the settings as they stand, limits included. */
  const planNow = () => {
    const b = parseLimits(draft);
    if (!b) { setError(LIMIT_ERROR); return; }
    void makePlan(choice, false, acceptLikely, mode, b);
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

  // Flexible asked for, but the backend planned strictly (it predates Flexible Discovery): say so
  // and never let that plan be approved as if it were Flexible.
  const flexibleUnsupported = mode === 'flexible' && !!plan && plan.discoveryMode !== 'flexible';
  const canRun = plan?.status === 'ready' && approved && state === 'idle' && !run && !flexibleUnsupported && !staleApproval;

  return {
    choice, plan, approved, setApproved, state, error, run, history, reviewOnly, acceptLikely, mode, draft, setDraft,
    runStatus, staleApproval, makePlan, applyLimits, configure, planNow, start, flexibleUnsupported, canRun,
  };
}
export type StrategyDiscovery = ReturnType<typeof useStrategyDiscovery>;

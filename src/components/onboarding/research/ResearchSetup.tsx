// RESEARCH-LED SETUP (VITE_RESEARCH_ONBOARDING). The person gives two addresses
// and authorizes the reading; Agentory drafts the Company Brain; they settle
// disagreements, confirm suggestions and activate.
//
// Same backend as the manual steps (`generate-company-brain-draft`), same
// autosave, same activation rules. Nothing is read or spent before "Authorize
// research", and a retry asks again. A reload continues with the same
// authorization, which the server answers from the stored reads.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { AlertCircle, Check, Globe, Linkedin, Loader2, Minus, PenLine } from 'lucide-react';
import { toast } from 'sonner';
import { AmbientBackdrop } from '@/components/layout/AmbientBackdrop';
import atlas from '@/assets/agents/dashboard/atlas.webp';
import lisa from '@/assets/agents/dashboard/lisa.webp';
import lyra from '@/assets/agents/dashboard/lyra.webp';
import orion from '@/assets/agents/dashboard/orion.webp';
import { useWorkspace } from '@/contexts/WorkspaceContext';
import { companyBrainKey, useCompanyBrain } from '@/hooks/useCompanyBrain';
import { useCreditBalance } from '@/hooks/useCreditBalance';
import { useOnboardingAutosave } from '@/hooks/useOnboardingAutosave';
import { AGENCY_SCOPE, guidedSetupStorageKey } from '@/lib/brainScope';
import { brainReadinessV2 } from '@/lib/brainReadinessFlag';
import { answersFromForms, type ProgressCopy } from '@/lib/onboardingAutosave';
import { callCompanyBrain } from '@/lib/companyBrainCall';
import { safeReturnPath } from '@/lib/routeGuard';
import {
  buildResearchPatch, explainResearch, extraSuggestions, maxCredits, normalizeUrl, picksFrom, questionsFor, settledForDraft, settledValue, shortUrl,
  topicsFrom, unmet, validLinkedIn, validSite,
  type Picks, type Reconciliation, type ResearchSource, type SourceOutcome,
} from '@/lib/researchOnboarding';
import { Back, Chips, FactRow, Panel, Primary, Quiet, SourceIcon } from './parts';
import './research-setup.css';

type Stage = 'start' | 'authorize' | 'research' | 'draft' | 'confirm' | 'review' | 'done';
const STEPS = ['Company', 'Research', 'Draft', 'Confirm', 'Activate'];
/** The header step, and the step number autosave stores. */
const STEP_OF: Record<Stage, number> = { start: 0, authorize: 0, research: 1, draft: 2, confirm: 3, review: 4, done: 5 };

interface State {
  stage: Stage; topic: number; site: string; link: string; name: string; byHand: string; manual: boolean;
  authorization: { id: string; accepted_at: string; max_credits: number } | null;
  results: Partial<Record<ResearchSource, SourceOutcome>>;
  dropLinkedIn: boolean; sameCompany: boolean;
  facts: Reconciliation | null; draft: Record<string, unknown> | null; draftRunId: string | null; draftedFor: string;
  edits: Record<string, string>; settled: Record<string, string>; own: Record<string, string>; answers: Record<string, string>;
  picks: Picks; confirmed: string[]; keepExtras: boolean; sample: boolean;
}
const empty = (): State => ({
  stage: 'start', topic: 0, site: '', link: '', name: '', byHand: '', manual: false, authorization: null, results: {}, dropLinkedIn: false, sameCompany: false,
  facts: null, draft: null, draftRunId: null, draftedFor: '', edits: {}, settled: {}, own: {}, answers: {}, picks: picksFrom(topicsFrom(null)), confirmed: [], keepExtras: true, sample: false,
});
/** What was read no longer describes the company once an address changes. */
const forgetDraft = { facts: null, draft: null, draftRunId: null, draftedFor: '', settled: {}, own: {}, edits: {}, confirmed: [], sameCompany: false, dropLinkedIn: false };

const POLL_MS = 3000;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export default function ResearchSetup() {
  const { workspaceId, principal } = useWorkspace();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const returnPath = safeReturnPath(params.get('next')) ?? '/dashboard';
  const restart = params.get('restart') === '1';
  const { data: brainRow } = useCompanyBrain();
  const { state: credits, refresh: refreshCredits } = useCreditBalance();

  const [s, setS] = useState<State>(empty);
  const set = useCallback((p: Partial<State> | ((x: State) => Partial<State>)) => setS((x) => ({ ...x, ...(typeof p === 'function' ? p(x) : p) })), []);
  const [busy, setBusy] = useState<null | 'reading' | 'comparing' | 'drafting' | 'activating'>(null);
  const [problem, setProblem] = useState<{ title: string; body: string; retry?: () => void } | null>(null);
  const [touched, setTouched] = useState(false);
  const [noCredits, setNoCredits] = useState(false);
  /** Credits a new account gets for its first research. The server decides; null until it answers. */
  const [included, setIncluded] = useState<number | null>(null);
  const [restored, setRestored] = useState(false);
  const [localCopy, setLocalCopy] = useState<ProgressCopy | null>(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  // ── Resume: this tab's copy, then the server's (useOnboardingAutosave) ─────
  const storageKey = principal && workspaceId ? `${guidedSetupStorageKey(principal.userId, workspaceId)}:research` : null;
  useEffect(() => {
    if (!storageKey) return;
    let next = empty(); let copy: ProgressCopy | null = null;
    try {
      const v = JSON.parse(sessionStorage.getItem(storageKey) ?? 'null');
      if (v?.version === 1 && v.state?.stage && v.state.stage !== 'done') {
        next = { ...next, ...v.state };
        copy = { step: STEP_OF[next.stage], answers: progressOf(next), updated_at: String(v.saved_at ?? '') };
      }
    } catch { /* No storage: the setup still works in memory. */ }
    setS(next); setLocalCopy(copy); setRestored(true);
  }, [storageKey]);
  useEffect(() => {
    if (!storageKey || !restored) return;
    // At once, not debounced: a reload just after "Authorize" must find that authorization, or it could be bought twice.
    try {
      if (s.stage === 'done') sessionStorage.removeItem(storageKey);
      else sessionStorage.setItem(storageKey, JSON.stringify({ version: 1, saved_at: new Date().toISOString(), state: s }));
    } catch { /* as above */ }
  }, [s, storageKey, restored]);

  const call = useCallback((action: string, payload: Record<string, unknown> = {}) => callCompanyBrain(workspaceId, action, payload), [workspaceId]);

  useEffect(() => {
    if (!workspaceId) return;
    setIncluded(null);
    call('research_offer').then((r) => { if (alive.current) setIncluded(typeof r?.included_credits === 'number' ? r.included_credits : 0); }, () => { if (alive.current) setIncluded(0); });
  }, [call, workspaceId]);

  const progress = useMemo(() => progressOf(s), [s]);
  const now = useRef(s); now.current = s;
  const restoreProgress = useCallback((copy: ProgressCopy) => {
    // The server saves a moment after this tab does, so its copy is often the newer one of the same answers.
    // This tab also holds what was picked and settled: keep it unless the answers really differ.
    const here = progressOf(now.current);
    const differs = (['company', 'research'] as const).some((f) => Object.entries(copy.answers[f] ?? {}).some(([k, v]) => (here[f]?.[k] ?? '') !== v));
    if (!differs) return;
    const c = copy.answers.company ?? {}, r = copy.answers.research ?? {};
    const ids = { website: r.website_run_id, linkedin: r.linkedin_run_id, draft: r.draft_run_id };
    set({ site: c.website_url ?? '', link: c.linkedin_url ?? '', name: c.name ?? '', byHand: c.description ?? '' });
    if (!ids.website && !ids.linkedin) return;
    // Another device already paid for these reads: continue from them.
    void call('reconcile', { run_ids: ids }).then((res) => {
      if (!alive.current || !res?.ok) return;
      const draft = (res.draft ?? null) as State['draft']; const facts = res.reconciliation as Reconciliation;
      const done = (source: ResearchSource, run_id?: string) => run_id ? { [source]: { source, status: 'completed', run_id, pages_fetched: null, reason: null, retryable: false, reused: true, credits: 0 } as SourceOutcome } : {};
      set({ results: { ...done('website', ids.website), ...done('linkedin', ids.linkedin) }, facts, draft, draftRunId: draft ? ids.draft ?? null : null, picks: picksFrom(topicsFrom(draft)),
        stage: draft || facts.conflicts.length ? 'draft' : 'research', sample: res.provider_mode === 'mock' });
    }).catch(() => { /* The addresses are restored; authorizing again reuses the reads. */ });
  }, [call, set]);
  useOnboardingAutosave({
    enabled: brainReadinessV2() && restored && s.stage !== 'done', workspaceId, row: brainRow ?? undefined,
    step: STEP_OF[s.stage], answers: progress, localCopy, onRestore: restoreProgress,
    onConflicts: () => toast.warning('Changed on another device', { description: 'Kept the version saved there.' }),
  });

  // Running setup again starts from the addresses already saved.
  useEffect(() => {
    const co = (brainRow?.profile as { company?: { website_url?: string; linkedin_url?: string } } | undefined)?.company;
    if (restored && restart && !s.site && co?.website_url) set({ site: co.website_url, link: co.linkedin_url ?? '' });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the row arrives
  }, [restored, brainRow]);

  // ── Research ───────────────────────────────────────────────────────────────
  const hasLi = !!s.link.trim();
  const wanted: ResearchSource[] = hasLi ? ['website', 'linkedin'] : ['website'];
  const todo = wanted.filter((x) => s.results[x]?.status !== 'completed');
  const cost = todo.length === wanted.length ? maxCredits(hasLi) : todo.reduce((n, x) => n + (x === 'website' ? maxCredits(false) : 1), 0);
  const under = credits !== null && cost > 0 && credits.credit_balance < cost;
  const covered = !noCredits && under && (included ?? 0) >= cost;
  const checking = !noCredits && under && included === null;
  const short = noCredits || (under && !covered && !checking);
  const siteOk = validSite(s.site); const linkOk = !hasLi || validLinkedIn(s.link);

  const runIds = useCallback((x: State) => ({
    website: x.results.website?.status === 'completed' ? x.results.website.run_id : null,
    linkedin: !x.dropLinkedIn && x.results.linkedin?.status === 'completed' ? x.results.linkedin.run_id : null,
    ...(x.sameCompany ? { same_company: true } : {}),
  }), []);

  /** The AI draft: one model call, told what the person has settled so far. */
  const writeDraft = useCallback(async (x: State): Promise<boolean> => {
    setBusy('drafting'); setProblem(null);
    const settled = settledForDraft(x.facts, x);
    const res = await call('draft', {
      run_ids: x.manual ? {} : runIds(x), settled,
      company_input: { name: x.name, website_url: x.manual ? '' : normalizeUrl(x.site), description: x.byHand },
    }).catch(() => null);
    if (!alive.current) return false;
    setBusy(null);
    if (!res?.ok || !res.draft) {
      setProblem({ title: 'Suggestions could not be written', body: res?.message ? String(res.message) : 'What was read is kept. Try again, or continue and choose for yourself.', retry: () => void writeDraft(x) });
      return false;
    }
    const draft = res.draft as Record<string, unknown>;
    set({ draft, draftRunId: (res.run_id as string) ?? null, draftedFor: JSON.stringify(settled), picks: picksFrom(topicsFrom(draft)), confirmed: [], sample: res.provider_mode === 'mock', ...(res.reconciliation ? { facts: res.reconciliation as Reconciliation } : {}) });
    return true;
  }, [call, runIds, set]);

  /** Compare what was read. Stops for the person when the pages disagree; otherwise drafts. */
  const compare = useCallback(async (x: State) => {
    setBusy('comparing'); setProblem(null);
    const res = await call('reconcile', { run_ids: runIds(x) }).catch(() => null);
    if (!alive.current) return;
    setBusy(null);
    if (!res?.ok) { setProblem({ title: 'The pages could not be compared', body: 'What was read is kept, and trying again is free.', retry: () => void compare(x) }); return; }
    const facts = res.reconciliation as Reconciliation; const next = { ...x, facts };
    set({ facts, sample: res.provider_mode === 'mock' });
    if (facts.identity.status !== 'different' && !facts.conflicts.length) await writeDraft(next);
  }, [call, runIds, set, writeDraft]);

  const read = useCallback(async (x: State) => {
    const auth = x.authorization; if (!auth) return;
    setBusy('reading'); setProblem(null);
    const sources: ResearchSource[] = x.link.trim() ? ['website', 'linkedin'] : ['website'];
    const results = { ...x.results };
    await Promise.all(sources.filter((src) => results[src]?.status !== 'completed').map(async (src) => {
      const until = Date.now() + 6 * 60_000; let out: SourceOutcome;
      do {
        // Asking again with the same authorization never buys a second read: the server answers from the first.
        const res = await call('research_company', { sources: [src], website_url: normalizeUrl(x.site), linkedin_url: x.link.trim() ? normalizeUrl(x.link) : '', authorization: auth }).catch(() => null);
        out = (res?.results as SourceOutcome[] | undefined)?.[0] ?? { source: src, status: 'failed', run_id: null, pages_fetched: null, reason: 'no_answer', retryable: true, reused: false, credits: null };
        if (res?.provider_mode === 'mock') set({ sample: true });
        if (out.status === 'in_progress') await wait(POLL_MS);
      } while (alive.current && out.status === 'in_progress' && Date.now() < until);
      results[src] = out;
      if (alive.current) set((v) => ({ results: { ...v.results, [src]: out } }));
    }));
    if (!alive.current) return;
    setBusy(null); setIncluded(0); void refreshCredits();
    if (sources.some((src) => results[src]?.reason === 'insufficient_credits')) { setNoCredits(true); set({ stage: 'authorize', authorization: null }); return; }
    if (sources.every((src) => results[src]?.status === 'completed')) await compare({ ...x, results });
  }, [call, compare, refreshCredits, set]);

  // One pass per authorization, also after a reload that interrupted it.
  const started = useRef<string | null>(null);
  useEffect(() => {
    if (!restored || !workspaceId || s.stage !== 'research' || !s.authorization || started.current === s.authorization.id) return;
    started.current = s.authorization.id;
    if (todo.length && !Object.keys(s.results).some((k) => s.results[k as ResearchSource]?.status === 'failed')) void read(s);
    else if (!todo.length && !s.facts) void compare(s);
    else if (!todo.length && s.facts && !s.draft && s.facts.identity.status !== 'different' && !s.facts.conflicts.length) void writeDraft(s);
  }, [restored, workspaceId, s, todo.length, read, compare, writeDraft]);

  const authorize = () => {
    const keep = Object.fromEntries(Object.entries(s.results).filter(([, r]) => r?.status === 'completed'));
    set({ stage: 'research', results: keep, ...forgetDraft, authorization: { id: crypto.randomUUID(), accepted_at: new Date().toISOString(), max_credits: Math.max(1, cost) } });
  };
  const go = () => { setTouched(true); if (!siteOk || !linkOk) return; setNoCredits(false);
    // These addresses were already compared (an edit clears that): straight back to the draft.
    set({ stage: s.facts && !s.manual ? 'draft' : 'authorize', manual: false }); };
  const byHand = () => { setProblem(null); set({ ...forgetDraft, manual: true, stage: 'draft', authorization: null, picks: picksFrom(topicsFrom(null)) }); };
  const continueWithout = () => { if (!s.results.linkedin || s.results.linkedin.status !== 'completed') { const x = { ...s, dropLinkedIn: true }; set({ dropLinkedIn: true }); void compare(x); } else void compare(s); };

  // ── What the screens show ──────────────────────────────────────────────────
  const topics = useMemo(() => topicsFrom(s.draft), [s.draft]);
  const facts = s.facts?.facts ?? []; const conflicts = s.facts?.conflicts ?? [];
  const unsettled = conflicts.filter((c) => !settledValue(s, c.id)).length;
  const questions = useMemo(() => questionsFor(s.facts, s.draft, s.manual, { name: s.name }), [s.facts, s.draft, s.manual, s.name]);
  const answer = (id: string) => s.answers[id] ?? questions.find((q) => q.id === id)?.suggested ?? '';
  const known = s.edits.name ?? settledValue(s, 'name') ?? '';
  const company = known || facts.find((f) => f.id === 'name')?.value || s.name || answer('name');
  const extras = useMemo(() => extraSuggestions(s.draft), [s.draft]);
  const toggle = (g: string, v: string, single?: boolean) => set((x) => ({ picks: { ...x.picks, [g]: single ? [v] : (x.picks[g] ?? []).includes(v) ? x.picks[g].filter((y) => y !== v) : [...(x.picks[g] ?? []), v] } }));
  const settle = (id: string, v: string) => set((x) => ({ settled: { ...x.settled, [id]: v } }));

  /** Leave the facts page. Suggestions are written now when they waited for an answer, or were written for another one. */
  const factsRight = async () => {
    const settled = settledForDraft(s.facts, s);
    const stale = JSON.stringify(settled) !== s.draftedFor;
    if (busy) return;
    if ((!s.draft || stale) && !(await writeDraft(s))) return;
    set({ stage: 'confirm', topic: 0 });
  };

  async function activate() {
    if (busy) return;
    setBusy('activating'); setProblem(null);
    const patch = buildResearchPatch({
      site: s.manual ? '' : s.site, linkedin: s.manual || s.dropLinkedIn ? '' : s.link, description: s.byHand, name: s.name, reconciliation: s.facts, draft: s.draft,
      topics, picks: s.picks, keepExtras: s.keepExtras, answers: { edits: s.edits, settled: s.settled, own: s.own, questions: Object.fromEntries(questions.map((q) => [q.id, answer(q.id)])) },
    });
    const res = await call('activate', { patch, change_origin: 'onboarding_seller_confirmation', ...(s.manual ? { run_ids: { draft: s.draftRunId } } : { run_ids: { ...runIds(s), draft: s.draftRunId } }) }).catch(() => null);
    if (!alive.current) return;
    setBusy(null);
    if (res?.activated) {
      // The finish screen first, then the cache: the refreshed row says "complete", which would otherwise redirect past it.
      set({ stage: 'done' });
      await queryClient.invalidateQueries({ queryKey: companyBrainKey(workspaceId, AGENCY_SCOPE, principal) });
      return;
    }
    if (res?.error === 'brain_role_forbidden') setProblem({ title: 'Only an owner or admin can activate', body: 'Ask an owner or admin of this workspace to open setup and activate it.' });
    else if (Array.isArray(res?.blocked_reasons) && res.blocked_reasons.length) setProblem({ title: 'A few things are still needed', body: `${(res.blocked_reasons as string[]).map((x) => x.replace(/^Missing: /, '')).join(', ')}. Everything else is saved.` });
    else setProblem({ title: 'It was not activated', body: 'Your answers are still here. Try again in a moment.' });
  }

  if (brainRow?.onboarding_completed && s.stage !== 'done' && busy !== 'activating' && !restart) return <Navigate to={returnPath} replace />;
  if (!restored) return <><AmbientBackdrop /><div className="ob-page" aria-busy="true" /></>;

  const alert = problem && <div className="ob-alert" role="alert"><b>{problem.title}</b>{problem.body}{problem.retry && <div className="ob-inline"><Quiet onClick={problem.retry}>Try again</Quiet></div>}</div>;
  let view: ReactNode;

  if (s.stage === 'start') view = <Panel title="Let’s learn about your company" helper="Add your website and LinkedIn page. Agentory reads them and drafts your Company Brain, so you only check it."
    footer={<><Quiet onClick={byHand}>Set up by hand</Quiet><Primary onClick={go}>Continue</Primary></>}>
    <form className="ob-form" onSubmit={(e) => { e.preventDefault(); go(); }} noValidate>
      <label><span>Company website</span><div className="ob-field" data-bad={(touched && !siteOk) || undefined}><Globe aria-hidden /><input autoFocus inputMode="url" autoComplete="url" placeholder="yourcompany.com" value={s.site} onChange={(e) => { const site = e.target.value; set((x) => ({ site, ...forgetDraft, results: { ...x.results, website: undefined } })); }} aria-invalid={touched && !siteOk} aria-describedby="site-help" />{siteOk && <Check className="ob-ok" aria-hidden />}</div>
        {touched && !siteOk && <em id="site-help">Enter your website address, such as yourcompany.com.</em>}</label>
      <label><span>LinkedIn company page <i>Optional</i></span><div className="ob-field" data-bad={(touched && !linkOk) || undefined}><Linkedin aria-hidden /><input inputMode="url" placeholder="linkedin.com/company/yourcompany" value={s.link} onChange={(e) => { const link = e.target.value; set((x) => ({ link, ...forgetDraft, results: { ...x.results, linkedin: undefined } })); }} aria-invalid={touched && !linkOk} aria-describedby="li-help" />{hasLi && linkOk && <Check className="ob-ok" aria-hidden />}</div>
        <em id="li-help" data-quiet={!(touched && !linkOk) || undefined}>{touched && !linkOk ? 'Use the company page, not a personal profile. It contains /company/.' : 'Adds your size, headquarters and founding year.'}</em></label>
      <button type="submit" hidden />
    </form>
  </Panel>;

  else if (s.stage === 'authorize') view = <Panel title={short ? 'Research needs credits' : 'Here’s what we’ll read'}
    helper={short ? `This can use up to ${cost} ${cost === 1 ? 'credit' : 'credits'} and this workspace has ${credits?.credit_balance ?? 'too few'}. Agentory is in private beta and adds credits for approved workspaces. You can set up by hand now.` : 'Public pages only. Nothing is posted, and nobody is contacted.'}
    footer={<><Back onClick={() => set({ stage: 'start' })} />{short ? <Primary onClick={byHand}>Set up by hand</Primary> : <Primary disabled={checking} onClick={authorize}>Authorize research</Primary>}</>}>
    <ul className="ob-reads" data-off={short || undefined}>
      {todo.includes('website') && <li><Globe aria-hidden /><div><b>{shortUrl(s.site)}</b><span>Up to 8 pages: product, pricing, customers, about</span></div><small>Firecrawl</small></li>}
      {todo.includes('linkedin') && <li><Linkedin aria-hidden /><div><b>{shortUrl(s.link)}</b><span>Your public company profile</span></div><small>Apify</small></li>}
      <li><PenLine aria-hidden /><div><b>Company Brain draft</b><span>Written only from what was read, plus suggestions you’ll check</span></div><small>AI model</small></li>
    </ul>
    {!short && cost > 0 && <p className="ob-limit"><span>The most this can use</span><b>{cost} {cost === 1 ? 'credit' : 'credits'}</b><span>{covered ? 'Included with your new account. ' : ''}One run. We ask again before any retry.</span></p>}
  </Panel>;

  else if (s.stage === 'research') {
    /** A read that came back empty was still made, and the person paid for it. */
    const why = (x: ResearchSource) => { const r = s.results[x]; return `${explainResearch(r?.reason, x)}${r?.credits ? `. ${r.credits} ${r.credits === 1 ? 'credit' : 'credits'} used` : ''}`; };
    const st = (x: ResearchSource) => { const r = s.results[x]; return r?.status === 'completed' ? 'done' : r ? 'failed' : 'reading'; };
    const web = st('website'), li = hasLi ? st('linkedin') : null;
    const reading = busy === 'reading';
    const both = !reading && web === 'failed' && (li === 'failed' || li === null);
    const wrong = !busy && s.facts?.identity.status === 'different' && !s.draft;
    const failed = !reading && !both && !busy && !s.facts && !problem && (web === 'failed' || li === 'failed');
    const settleFirst = !busy && !wrong && !s.draft && conflicts.length > 0;
    const ready = !!s.draft && !busy;
    const row = (icon: ReactNode, name: string, state: 'reading' | 'done' | 'failed' | 'waiting', detail: string) => <li data-state={state}><span className="ob-src">{icon}</span><div><b>{name}</b><span>{detail}</span></div>{state === 'reading' ? <Loader2 className="ob-spin" aria-label="Working" /> : state === 'done' ? <Check className="ob-ok" aria-label="Done" /> : state === 'failed' ? <AlertCircle className="ob-warn" aria-label="Could not read" /> : <Minus aria-label="Waiting" />}</li>;
    const pages = s.results.website?.pages_fetched;
    const idn = s.facts?.identity;
    view = <Panel title={ready ? 'Your draft is ready' : problem ? problem.title : both ? (hasLi ? 'We couldn’t read either page' : 'Your website couldn’t be read') : wrong ? 'Is this your company?' : settleFirst ? 'Your sources disagree' : failed ? `${web === 'failed' ? 'Your website' : 'LinkedIn'} couldn’t be read` : 'Reading your company'}
      helper={ready ? 'Check what we found, then confirm the suggestions.' : problem ? problem.body : both ? 'The address may be wrong, or the site may block readers. You can fix it or describe your company yourself.' : wrong ? 'Your website and LinkedIn page seem to describe different companies.' : settleFirst ? `Settle ${conflicts.length === 1 ? 'one point' : `${conflicts.length} points`} and the suggestions will be written from your answers.` : failed ? 'You can continue with what we have. Anything missing becomes a short question.' : 'Usually under a minute. You can leave this page and come back.'}
      footer={ready ? <><span /><Primary onClick={() => set({ stage: 'draft' })}>Review the draft</Primary></> : both ? <><Quiet onClick={() => set({ stage: 'start' })}>Fix the {hasLi ? 'addresses' : 'address'}</Quiet><Primary onClick={byHand}>Describe it myself</Primary></>
        : wrong ? <><Quiet onClick={() => set({ stage: 'start' })}>Change the page</Quiet><Primary onClick={() => { const x = { ...s, dropLinkedIn: true }; set({ dropLinkedIn: true }); void compare(x); }}>Use the website only</Primary></>
        : settleFirst ? <><span /><Primary onClick={() => set({ stage: 'draft' })}>Settle them</Primary></>
        : failed ? <><Quiet onClick={() => set({ stage: 'authorize' })}>Try again</Quiet><Primary onClick={continueWithout}>Continue without it</Primary></>
        : problem ? <><Quiet onClick={problem.retry}>Try again</Quiet>{s.facts ? <Primary onClick={() => { setProblem(null); set({ stage: 'draft' }); }}>Continue without suggestions</Primary> : <Primary onClick={byHand}>Set up by hand</Primary>}</> : undefined}>
      {wrong && idn?.website && idn.linkedin ? <><div className="ob-two">
        <div><Globe aria-hidden /><b>{idn.website.name}</b><span>{idn.website.host}</span><p>{idn.website.summary}</p></div>
        <div><Linkedin aria-hidden /><b>{idn.linkedin.name}</b><span>{idn.linkedin.host ? `Lists ${idn.linkedin.host} as its website` : shortUrl(s.link)}</span><p>{idn.linkedin.summary}</p></div></div>
        <div className="ob-inline" style={{ marginTop: 12 }}><button type="button" className="ob-chip" onClick={() => { const x = { ...s, sameCompany: true }; set({ sameCompany: true }); void compare(x); }}>Both are mine</button></div></>
        : <ul className="ob-progress" aria-live="polite">
          {row(<Globe aria-hidden />, 'Website', web, web === 'done' ? (pages ? `${pages} ${pages === 1 ? 'page' : 'pages'} read${s.results.website?.reused ? ' earlier' : ''}` : 'Read') : web === 'failed' ? why('website') : 'Reading public pages')}
          {hasLi && row(<Linkedin aria-hidden />, 'LinkedIn', s.dropLinkedIn && li === 'done' ? 'waiting' : li!, s.dropLinkedIn && li === 'done' ? 'Not used' : li === 'done' ? `Company profile read${s.results.linkedin?.reused ? ' earlier' : ''}` : li === 'failed' ? why('linkedin') : 'Reading your company page')}
          {row(<PenLine aria-hidden />, 'Company Brain draft', s.draft ? 'done' : busy === 'drafting' || busy === 'comparing' ? 'reading' : 'waiting', s.draft ? 'Facts and suggestions kept apart' : busy === 'drafting' ? 'Writing suggestions from what was read' : busy === 'comparing' ? 'Comparing your sources' : both || failed || settleFirst || problem ? 'Waiting for you' : 'Starts when reading finishes')}
        </ul>}
      {!wrong && facts.length > 0 && <dl className="ob-found">{facts.slice(0, 5).map((f) => <div key={f.id}><dt>{f.label}</dt><dd>{f.value}</dd></div>)}</dl>}
    </Panel>;
  }

  else if (s.stage === 'draft' && s.manual) view = <Panel title="Describe your company" helper="A sentence or two is enough. Agentory suggests the rest for you to check."
    footer={<><Back onClick={() => set({ stage: 'start', manual: false })} /><Primary disabled={!s.name.trim() || s.byHand.trim().length < 12 || !!busy} onClick={async () => { if (s.draft && s.draftedFor === s.byHand + s.name) return set({ stage: 'confirm', topic: 0 }); if (await writeDraft(s)) set({ draftedFor: s.byHand + s.name, stage: 'confirm', topic: 0 }); }}>{busy ? 'Writing suggestions' : 'Continue'}</Primary></>}>
    <div className="ob-form"><label><span>Company name</span><input className="ob-input" autoFocus value={s.name} onChange={(e) => set({ name: e.target.value })} placeholder="Your company" /></label>
      <label><span>What it does and who it is for</span><textarea className="ob-input ob-area" style={{ marginTop: 0 }} placeholder="We make maintenance scheduling software for property managers in the UK." value={s.byHand} onChange={(e) => set({ byHand: e.target.value })} /></label></div>
    {alert}{problem && <div className="ob-inline"><Quiet onClick={() => { setProblem(null); set({ stage: 'confirm', topic: 0 }); }}>Continue without suggestions</Quiet></div>}
  </Panel>;

  else if (s.stage === 'draft') view = <Panel wide title={`Here’s what we learned about ${company || 'your company'}`} helper={conflicts.length ? `Your sources disagree on ${conflicts.length === 1 ? 'one point' : `${conflicts.length} points`}. Settle that first, then skim the rest.` : 'Every value below came from a page we read. Open one to see where.'}
    footer={<><Back onClick={() => set({ stage: 'start' })} /><span className="ob-note" role="status">{unsettled ? `${unsettled} to settle` : busy ? 'Writing suggestions from your answers' : 'Suggestions to confirm come next'}</span><Primary disabled={unsettled > 0 || !!busy} onClick={factsRight}>{busy ? 'One moment' : 'Looks right'}</Primary></>}>
    {alert}{problem && <div className="ob-inline"><Quiet onClick={() => { setProblem(null); set({ stage: 'confirm', topic: 0 }); }}>Continue without suggestions</Quiet></div>}
    {conflicts.map((c) => <fieldset key={c.id} className="ob-conflict" data-settled={!!settledValue(s, c.id) || undefined}><legend>{c.label}</legend><p>{c.why}</p>
      <div className="ob-options">{c.options.map((o) => <label key={o.evidence.source}><input type="radio" name={c.id} checked={s.settled[c.id] === o.value} onChange={() => settle(c.id, o.value)} /><span><b>{o.value}</b><q>{o.evidence.quote}</q><small><SourceIcon s={o.evidence.source} />{shortUrl(o.evidence.url)}</small></span></label>)}</div>
      <div className="ob-inline">{c.allow_both && <button type="button" className="ob-chip" aria-pressed={s.settled[c.id] === 'Both'} onClick={() => settle(c.id, 'Both')}>{s.settled[c.id] === 'Both' && <Check aria-hidden />}Both</button>}
        <button type="button" className="ob-chip" aria-pressed={s.settled[c.id] === '__own'} onClick={() => settle(c.id, '__own')}>Something else</button>
        {s.settled[c.id] === '__own' && <input className="ob-input" autoFocus aria-label={`${c.label} Your answer`} placeholder="Your answer" value={s.own[c.id] ?? ''} onChange={(e) => { const v = e.target.value; set((x) => ({ own: { ...x.own, [c.id]: v } })); }} />}</div>
    </fieldset>)}
    {(['Company', 'Product', 'Background'] as const).map((g) => { const rows = facts.filter((f) => f.group === g); return rows.length > 0 && <div key={g} className="ob-factgroup"><h2>{g}</h2><ul>{rows.map((f) => <FactRow key={f.id} id={f.id} label={f.label} value={s.edits[f.id] ?? f.value} evidence={f.evidence} edited={!!s.edits[f.id]} onSave={(v) => set((x) => ({ edits: { ...x.edits, [f.id]: v } }))} />)}</ul></div>; })}
  </Panel>;

  else if (s.stage === 'confirm') {
    const t = topics[s.topic];
    const back = () => (s.topic === 0 ? set({ stage: 'draft' }) : set({ topic: s.topic - 1 }));
    const tabs = <ol className="ob-tabs" aria-label="Things to confirm">{[...topics.map((x) => x.nav), 'Questions'].map((n, i) => <li key={n} aria-current={i === s.topic ? 'step' : undefined} data-done={(i < topics.length && s.confirmed.includes(topics[i].id)) || undefined}>{n}</li>)}</ol>;
    if (!t) {
      const needed = questions.filter((q) => q.required && !answer(q.id).trim());
      view = <Panel title={s.manual ? 'A few things only you know' : `${questions.length} things we couldn’t find`} helper="Answer what you can. Anything left blank stays marked as unknown."
        footer={<><Back onClick={back} />{needed.length > 0 && <span className="ob-note">Needed: {needed.map((q) => q.short.toLowerCase()).join(', ')}</span>}<Primary disabled={needed.length > 0} onClick={() => set({ stage: 'review' })}>{questions.some((q) => answer(q.id).trim()) ? 'Continue' : 'Skip for now'}</Primary></>}>
        {tabs}<div className="ob-form">{questions.map((q) => <label key={q.id}><span>{q.label}{q.required && <i>Needed</i>}</span><input className="ob-input" placeholder={q.placeholder} value={answer(q.id)} aria-required={q.required} onChange={(e) => { const v = e.target.value; set((x) => ({ answers: { ...x.answers, [q.id]: v } })); }} /><em data-quiet>{q.why}</em></label>)}</div>
      </Panel>;
    } else {
      const lacks = unmet(t, s.picks);
      const basis = t.id === 'goals' ? null : !s.draft ? 'Nothing is suggested here. Add your own.' : s.manual ? 'Your description. Nothing was read, so check these closely.'
        : conflicts.length && settledValue(s, 'serves') ? 'Your answer about who you serve, and the pages that were read.' : s.results.website?.status === 'completed' ? ((s.results.website.pages_fetched ?? 9) <= 2 ? 'Only a page or two could be read. Check these closely.' : `${s.results.linkedin?.status === 'completed' && !s.dropLinkedIn ? 'Your website and LinkedIn page' : 'Your website’s pages'}. No page states these directly.`) : 'Your LinkedIn profile only. Check these closely.';
      view = <Panel title={t.title} helper={t.helper} footer={<><Back onClick={back} />{lacks.length > 0 && <span className="ob-note">Choose {lacks.join(' and ')}</span>}<Primary disabled={lacks.length > 0} onClick={() => set((x) => ({ confirmed: [...new Set([...x.confirmed, t.id])], topic: x.topic + 1 }))}>Confirm</Primary></>}>
        {tabs}{basis && <p className="ob-basis"><PenLine aria-hidden /><span>{s.draft && <b>Suggested by Agentory. Based on: </b>}{basis}</span></p>}
        {t.groups.map((g) => <Chips key={g.id} label={g.label} items={g.items} picked={s.picks[g.id] ?? []} single={g.single} onToggle={(v) => toggle(g.id, v, g.single)} onAdd={(v) => { if (!(s.picks[g.id] ?? []).some((x) => x.toLowerCase() === v.toLowerCase())) toggle(g.id, v); }} />)}
      </Panel>;
    }
  }

  else if (s.stage === 'review') {
    const unknown = questions.filter((q) => !answer(q.id).trim());
    const used = (['website', 'linkedin'] as const).filter((x) => facts.some((f) => f.evidence.some((e) => e.source === x)));
    const summary = s.edits.description ?? facts.find((f) => f.id === 'description')?.value ?? s.byHand;
    view = <Panel wide title={company ? `${company}’s Company Brain` : 'Your Company Brain'} helper="All four agents will work from this. You can change it any time."
      footer={<><Back onClick={() => set({ stage: 'confirm', topic: topics.length })} /><Primary disabled={!!busy} onClick={activate}>{busy ? 'Activating' : 'Activate Company Brain'}</Primary></>}>
      {alert}
      <div className="ob-sum"><section><header><h2>Company</h2><Quiet onClick={() => set({ stage: 'draft' })}>Edit</Quiet></header>
        {summary && <p>{summary}</p>}
        {conflicts.length > 0 && <p>{Object.values(settledForDraft(s.facts, s)).join(' · ')}</p>}
        <small><Check aria-hidden />{facts.length ? `${facts.length} values from ${used.map((x) => (x === 'website' ? 'your website' : 'LinkedIn')).join(' and ')}${conflicts.length ? `, ${conflicts.length} settled by you` : ''}` : 'Written by you'}</small></section>
        {topics.map((t, i) => <section key={t.id}><header><h2>{t.nav}</h2><Quiet onClick={() => set({ stage: 'confirm', topic: i })}>Edit</Quiet></header>
          {t.groups.map((g) => (s.picks[g.id]?.length ?? 0) > 0 && <p key={g.id}>{s.picks[g.id].join(', ')}</p>)}<small><Check aria-hidden />Confirmed by you</small></section>)}
        <section><header><h2>Still unknown</h2>{unknown.length > 0 && <Quiet onClick={() => set({ stage: 'confirm', topic: topics.length })}>Add</Quiet>}</header>
          {unknown.length ? <><p>{unknown.map((q) => q.short).join(', ')}</p><small><Minus aria-hidden />Agents won’t guess these</small></> : <><p>Nothing. Every question is answered.</p><small><Check aria-hidden />Complete</small></>}</section></div>
      {extras.length > 0 && <section className="ob-extras" data-off={!s.keepExtras || undefined}><header><h2>Also suggested by Agentory, not found on any page</h2><button type="button" className="ob-chip" aria-pressed={s.keepExtras} onClick={() => set({ keepExtras: !s.keepExtras })}>{s.keepExtras && <Check aria-hidden />}Include these</button></header>
        <dl>{extras.map((x) => <div key={x.label}><dt>{x.label}</dt><dd>{x.value}</dd></div>)}</dl></section>}
    </Panel>;
  }

  else view = <Panel title="Your team knows your business" helper="ATLAS, LISA, ORION and LYRA now work from the same Company Brain."
    footer={<><Quiet onClick={() => navigate('/company-brain')}>View Company Brain</Quiet><Primary onClick={() => navigate(returnPath)}>Open the dashboard</Primary></>}>
    <div className="ob-team">{([['ATLAS', 'Finds companies that fit', atlas], ['LISA', 'Watches your buying signals', lisa], ['ORION', 'Drafts outreach in context', orion], ['LYRA', 'Creates content for buyers', lyra]] as const).map(([n, d, src]) => <figure key={n}><img src={src} alt="" /><figcaption><b>{n}</b><span>{d}</span></figcaption></figure>)}</div>
    <p className="ob-note">Nothing has started. Each agent asks before paid work.</p>
  </Panel>;

  const step = STEP_OF[s.stage];
  return <><AmbientBackdrop /><div className="ob-page">
    <header className="ob-top"><b>Agentory</b>{s.stage !== 'done' && <ol aria-label="Setup progress">{STEPS.map((n, i) => <li key={n} data-state={i < step ? 'done' : i === step ? 'now' : 'next'} aria-current={i === step ? 'step' : undefined}><span>{n}</span></li>)}</ol>}</header>
    <main key={s.stage + s.topic}>{view}</main>
    {s.sample && <p className="ob-sample">Local sample data. No website, LinkedIn page or AI model was used.</p>}
  </div></>;
}

/** What autosave stores: the addresses and the ids of reads already made. Never the research itself. */
function progressOf(s: State) {
  const id = (x: ResearchSource) => (s.results[x]?.status === 'completed' ? s.results[x]!.run_id ?? '' : '');
  return answersFromForms({
    company: { name: s.name, website_url: s.site, linkedin_url: s.link, description: s.byHand }, founder: { first_help_goal: s.confirmed.includes('goals') ? s.picks.goal?.[0] ?? '' : '' },
    research: { website_run_id: id('website'), linkedin_run_id: s.dropLinkedIn ? '' : id('linkedin'), draft_run_id: s.draftRunId ?? '' },
  });
}

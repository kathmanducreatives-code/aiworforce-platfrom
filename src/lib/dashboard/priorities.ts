// YOUR PRIORITIES — the read model behind the Overview's one action list.
//
// Pure and deterministic, like premiumDashboardModel.ts: it takes rows the app already reads and says what
// needs a person, why, and what records stand behind it. It invents no score, limit, date or agent.
//
//   decision    — cannot proceed without an explicit yes: pending approvals, the count the sidebar shows
//   attention   — something already went wrong or is blocked (setup, failed and stalled workflows, stopped monitoring)
//   recommended — optional next steps; a drafted monitoring plan is one, because nothing waits for it
//
// ORDER. Approvals store no urgency, deadline or value, so there is nothing to rank them by except how long
// they have waited: longest first, the order Orion uses. Attention: what blocks other work first, then failed,
// then stalled, newest first. Recommended: Orion's own order from a CURRENT brief, then the existing
// `recommendedActions` rules in their existing order.
import {
  planState, recommendedActions, STALE_PLAN_HOURS,
  type PlanLike, type RecommendationInput, type StateTone,
} from './premiumDashboardModel.ts';
import type { EvidenceRef, ExecutiveBrief } from '../../../supabase/functions/_shared/executiveBrief.ts';

export type PriorityCategory = 'decision' | 'attention' | 'recommended';
export type PriorityAgent = 'orion' | 'atlas' | 'lisa' | 'lyra';
export type PriorityKind = 'approval' | 'monitoring' | 'plans' | 'workflow' | 'setup' | 'orion' | 'workspace' | 'memory';

export interface PriorityRecord { id: string; label: string; detail: string | null; at: string | null; route: string | null; href: string | null }

export interface PriorityItem {
  key: string;
  category: PriorityCategory;
  kind: PriorityKind;
  /** Id of the row it stands for, where it stands for one (approval, monitoring plan, workflow). */
  refId: string | null;
  planId: string | null;
  agent: PriorityAgent | null;
  title: string;
  /** One line of business context, from the record. */
  context: string | null;
  status: { label: string; tone: StateTone };
  at: string | null;
  /** What `at` means: "Requested", "Started"… */
  atLabel: string | null;
  /** A spending limit STORED with the record. Never read out of a title or description. */
  spend: string | null;
  why: string | null;
  whyNow: string | null;
  /** What happens, or what to do, next. */
  next: string | null;
  records: PriorityRecord[];
  /** Records counted but not listed. */
  moreRecords: number;
  confidence: 'high' | 'medium' | 'low' | null;
  action: { label: string; route: string | null; prompt: string | null };
}

export interface ApprovalLike { id: string; plan_id?: string | null; task_plan_id?: string | null; title: string | null; description: string | null; created_at: string | null }
export interface MonitoringLike {
  id: string; status: string; title: string; created_at: string | null; last_failure_at?: string | null; last_error?: string | null; consecutive_failures?: number | null;
}
export interface AccountLike { id: string; name: string; detail: string | null; at: string | null; needsBuyer: boolean; draftReady: boolean; /** No recorded check settles whether it meets the criteria. */ unverified?: boolean }
export interface SignalRecordLike { id: string; title: string; company: string | null; at: string | null; url: string | null }

export interface PrioritiesInput extends RecommendationInput {
  now: number;
  approvals: readonly ApprovalLike[];
  agentOf: (approvalId: string) => PriorityAgent | null;
  plans: readonly PlanLike[];
  monitoring: readonly MonitoringLike[];
  /** The stored limit of a monitoring plan, in words. */
  monitoringSpend: (planId: string) => string | null;
  accounts: readonly AccountLike[] | null;
  signalRecords: readonly SignalRecordLike[] | null;
  /** The newest stored brief. Its recommendations are used only while it is current. */
  latestBrief: ExecutiveBrief | null;
  memoryPending: number;
  /** The Company Brain page's own count of essentials. Null or absent: not known, so nothing is said. */
  essentials?: { complete: number; total: number; next: string | null } | null;
  /** The provider check itself failed: not known is not "not connected". */
  connectionsUnchecked?: boolean;
}

export interface Priorities {
  items: PriorityItem[];
  counts: Record<PriorityCategory, number>;
  /** Failed or stalled workflows older than the window: counted, never silently dropped. */
  olderAttention: number;
}

/** Orion's own window: a failure older than this is history, not something to act on today. */
export const ATTENTION_WINDOW_DAYS = 7;
const RECORD_LIMIT = 6;

const ms = (iso: string | null | undefined): number => { const t = iso ? Date.parse(iso) : NaN; return Number.isNaN(t) ? 0 : t; };
const oneLine = (s: string | null | undefined): string | null => (s ?? '').replace(/\s+/g, ' ').trim() || null;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const planIdOf = (a: ApprovalLike) => a.plan_id ?? a.task_plan_id ?? null;

/**
 * The backend names some requests after the agent ("Atlas needs approval") and puts the work in the
 * description. The row then leads with the work; both are the record's own words.
 */
export function approvalWords(title: string | null, description: string | null): { title: string; context: string | null } {
  const t = oneLine(title), d = oneLine(description);
  if (t && d && /\bneeds approval$/i.test(t)) return { title: d, context: t };
  const tool = t?.match(/^(.*?)\s+requests\s+([a-z0-9_]+)$/i);
  if (tool) return { title: `Allow ${tool[1]} to use ${tool[2].replace(/_/g, ' ')}`, context: d };
  return { title: t ?? d ?? 'Approval request', context: t && d && d !== t ? d : null };
}

/** "Ask ATLAS to…" → "Ask Atlas to…": the agent as the app writes it; nothing else is touched. */
export const orionAction = (s: string) => s.replace(/^Ask (ATLAS|LISA|LYRA|ORION)\b/, (_, n: string) => `Ask ${n[0]}${n.slice(1).toLowerCase()}`);

const fromEvidence = (e: EvidenceRef): PriorityRecord => ({ id: `${e.table}:${e.id}`, label: e.title, detail: null, at: e.occurred_at, route: e.route, href: e.source_url ?? null });
const latest = (xs: readonly (string | null)[]): string | null => xs.reduce<string | null>((m, x) => (x && ms(x) > ms(m) ? x : m), null);
const samePlanWords = (p: PlanLike) => (oneLine(p.user_instruction) ?? p.id).toLowerCase();

const base = { refId: null, planId: null, at: null, atLabel: null, spend: null, whyNow: null, next: null, records: [], moreRecords: 0, confidence: null } as const;

function decisions(input: PrioritiesInput): PriorityItem[] {
  const planById = new Map(input.plans.map((p) => [p.id, p]));
  const approvals = input.approvals.map((a): PriorityItem => {
    const words = approvalWords(a.title, a.description);
    const plan = planById.get(planIdOf(a) ?? '');
    return {
      ...base, key: `approval:${a.id}`, category: 'decision', kind: 'approval', refId: a.id, planId: planIdOf(a), records: [],
      agent: input.agentOf(a.id), title: words.title, context: words.context ?? oneLine(plan?.user_instruction),
      status: { label: 'Work paused', tone: 'attention' }, at: a.created_at, atLabel: 'Requested',
      why: 'This work is paused. It does not continue without your decision.',
      // Whether the workflow then resumes is up to the backend, so this promises only what is certain.
      next: `Your decision is recorded on this request.${planIdOf(a) ? ' Open the workflow afterwards to confirm that it continued.' : ''}`,
      action: { label: 'Review request', route: '/awaiting-you', prompt: null },
    };
  });
  const longestWait = (a: PriorityItem, b: PriorityItem) => (ms(a.at) || Number.MAX_VALUE) - (ms(b.at) || Number.MAX_VALUE) || (a.key < b.key ? -1 : 1);
  return approvals.sort(longestWait);
}

function attention(input: PrioritiesInput): { items: PriorityItem[]; older: number } {
  const items: PriorityItem[] = [];
  if (!input.brainReady) {
    items.push({
      ...base, key: 'setup:brain', category: 'attention', kind: 'setup', agent: 'orion', records: [], title: 'Finish your Company Brain', context: 'Atlas cannot qualify companies until it is complete.',
      status: { label: 'Blocks other work', tone: 'attention' }, why: 'Atlas qualifies, Lisa scores and Lyra writes against it. Until it is complete their work is generic.',
      next: 'Complete the remaining setup steps.', action: { label: 'Open setup', route: '/onboarding/company-brain', prompt: null },
    });
  }
  const e = input.essentials;
  if (input.brainReady && e && e.complete < e.total) {
    items.push({
      ...base, key: 'setup:essentials', category: 'attention', kind: 'setup', agent: 'orion', records: [],
      title: e.next ? `${e.next} is incomplete` : 'Your Company Brain is incomplete', context: `Company Brain, ${e.complete} of ${e.total} essentials done`,
      status: { label: 'Incomplete', tone: 'attention' }, why: 'Every agent works from the Company Brain. What is missing there is missing from their work.',
      next: 'Fill in or confirm the open section in Company Brain.', action: { label: 'Open Company Brain', route: '/company-brain', prompt: null },
    });
  }
  if (input.connectionsUnchecked) {
    items.push({
      ...base, key: 'setup:connections', category: 'attention', kind: 'setup', agent: 'atlas', records: [],
      title: 'Connections could not be checked', context: 'Company research and people search may be limited.',
      status: { label: 'Not known', tone: 'attention' }, why: 'The check that tells which data providers are connected did not answer, so their state is not known. They may be working.',
      next: 'See what is set up in Integrations.', action: { label: 'Open Integrations', route: '/settings/integrations', prompt: null },
    });
  }
  for (const m of input.monitoring.filter((x) => x.status === 'degraded')) {
    items.push({
      ...base, key: `monitoring:${m.id}`, category: 'attention', kind: 'monitoring', refId: m.id, records: [], agent: 'lisa', title: `Check stopped monitoring: ${m.title}`,
      context: m.last_error ? `Stopped: ${m.last_error.replace(/_/g, ' ')}` : 'Monitoring stopped after repeated failures.',
      status: { label: 'Stopped', tone: 'danger' }, at: m.last_failure_at ?? null, atLabel: 'Last failure', why: null,
      action: { label: 'Review plan', route: '/signals?view=monitoring', prompt: null },
    });
  }

  const awaiting = new Set(input.approvals.map(planIdOf).filter(Boolean));
  const cutoff = input.now - ATTENTION_WINDOW_DAYS * 86_400_000;
  const newestFirst = [...input.plans].sort((a, b) => ms(b.created_at) - ms(a.created_at));
  // The same request, run again since, answers for the earlier one.
  const seen = new Set<string>();
  const failed: PriorityItem[] = [], stalled: PriorityItem[] = [];
  let older = 0;
  for (const p of newestFirst) {
    const words = samePlanWords(p), superseded = seen.has(words);
    seen.add(words);
    const st = planState(p, input.now);
    if (superseded || awaiting.has(p.id) || (st !== 'failed' && st !== 'stalled')) continue;
    if (ms(p.created_at) < cutoff) { older++; continue; }
    const isFailed = st === 'failed';
    (isFailed ? failed : stalled).push({
      ...base, key: `workflow:${p.id}`, category: 'attention', kind: 'workflow', refId: p.id, planId: p.id, records: [], agent: 'orion',
      title: `${isFailed ? 'Review failed workflow' : 'Check stalled workflow'}: ${oneLine(p.user_instruction) ?? 'Untitled request'}`,
      context: isFailed ? 'Stopped before it finished.' : `No progress more than ${STALE_PLAN_HOURS} hours after it started.`,
      status: isFailed ? { label: 'Failed', tone: 'danger' } : { label: 'Stalled', tone: 'attention' },
      at: (isFailed ? p.completed_at : null) ?? p.created_at, atLabel: isFailed && p.completed_at ? 'Stopped' : 'Started',
      why: isFailed ? 'The work you asked for was not completed.' : 'It has been open for longer than a workflow normally takes, with no recorded finish.',
      next: 'Open the workflow to see which step stopped, then decide whether to ask for it again.',
      action: { label: 'Open workflow', route: `/plans/${p.id}`, prompt: null },
    });
  }
  return { items: [...items, ...failed, ...stalled], older };
}

/** Evidence the two groups above already cover, so Orion's version of it is not repeated. */
const COVERED = new Set(['approval', 'plan', 'task']);
const agentOfRec = (id: string, ev: readonly EvidenceRef[]): PriorityAgent =>
  /^R-atlas/.test(id) ? 'atlas' : /^R-lyra/.test(id) ? 'lyra' : ({ signal: 'lisa', lead: 'atlas', content: 'lyra' } as Record<string, PriorityAgent>)[ev[0]?.kind] ?? 'orion';

function fromOrion(brief: ExecutiveBrief | null): PriorityItem[] {
  if (!brief) return [];
  return brief.recommended_actions
    .filter((r) => r.evidence.length > 0 && !r.evidence.every((e) => COVERED.has(e.kind) || e.kind === 'brain'))
    .map((r): PriorityItem => {
      // "R-P2" restates the brief's second priority: its title says what it is about, its action what to do.
      const p = r.id.startsWith('R-P') ? brief.priorities.find((x) => `R-${x.id}` === r.id) : undefined;
      const at = latest(r.evidence.map((e) => e.occurred_at));
      return {
        ...base, key: `orion:${r.id}`, category: 'recommended', kind: 'orion', agent: agentOfRec(r.id, r.evidence),
        title: p?.title ?? orionAction(r.action), context: r.why, status: { label: 'From Orion’s brief', tone: 'neutral' },
        at, atLabel: at ? 'Latest evidence' : null, why: r.why, next: p ? p.action.label : orionAction(r.action),
        records: r.evidence.slice(0, RECORD_LIMIT).map(fromEvidence), moreRecords: Math.max(0, r.evidence.length - RECORD_LIMIT),
        confidence: r.confidence, action: { label: p?.action.label ?? 'Open the record', route: r.route, prompt: null },
      };
    });
}

function fromWorkspace(input: PrioritiesInput): PriorityItem[] {
  const accountRecords = (pick: (a: AccountLike) => boolean) => {
    const all = (input.accounts ?? []).filter(pick);
    return { records: all.slice(0, RECORD_LIMIT).map((a): PriorityRecord => ({ id: a.id, label: a.name, detail: a.detail, at: a.at, route: `/leads?lead=${encodeURIComponent(a.id)}`, href: null })), moreRecords: Math.max(0, all.length - RECORD_LIMIT) };
  };
  const day = input.now - 86_400_000;
  const recentSignals = (input.signalRecords ?? []).filter((s) => ms(s.at) >= day);
  const extra: Record<string, Partial<PriorityItem>> = {
    'leads-drafts': { ...accountRecords((a) => a.draftReady), next: 'Read each draft in the Lead Library and decide what to do with it.' },
    'leads-buyers': { ...accountRecords((a) => a.needsBuyer), next: 'Open an account and ask Atlas for decision-makers. Any paid search asks for your approval first.' },
    'signals-triage': {
      records: recentSignals.slice(0, RECORD_LIMIT).map((s) => ({ id: s.id, label: s.title, detail: s.company, at: s.at, route: '/signals', href: s.url })), moreRecords: Math.max(0, recentSignals.length - RECORD_LIMIT),
      whyNow: 'Recorded in the last 24 hours.', next: 'Read the evidence and mark each signal reviewed, saved or ignored.', at: latest(recentSignals.map((s) => s.at)), atLabel: 'Latest',
    },
    'atlas-plan': { next: 'A prepared request opens in the composer. Nothing is sent until you press Send.' },
  };
  const LABEL: Record<string, string> = { 'leads-drafts': 'Open Lead Library', 'leads-buyers': 'Open Lead Library', 'signals-triage': 'Open Signals', 'brain-gaps': 'Open Company Brain', 'atlas-plan': 'Prepare request' };
  // Failed, stalled and setup rows are listed above in their own right; the brief has its own section.
  const listed = ['wf-failed', 'wf-stalled', 'brain-setup', 'orion-brief', ...(input.essentials && input.essentials.complete < input.essentials.total ? ['brain-gaps'] : [])];
  const unverified = (input.accounts ?? []).filter((a) => a.unverified).length;
  const verify: PriorityItem[] = unverified ? [{
    ...base, ...accountRecords((a) => !!a.unverified), key: 'workspace:leads-unverified', category: 'recommended', kind: 'workspace', agent: 'atlas',
    title: unverified === 1 ? '1 company is not verified yet' : `${unverified} companies are not verified yet`, context: 'No recorded check settles whether they meet your criteria.',
    status: { label: 'From your records', tone: 'neutral' }, why: 'Until a company is verified, its fit is not known, and outreach to it may be wasted.',
    next: 'Open a company to see which requirements are open. Any paid check asks for your approval first.', action: { label: 'Open Lead Library', route: '/leads', prompt: null },
  }] : [];
  return [...recommendedActions(input, 20).filter((r) => !listed.includes(r.id)).map((r): PriorityItem => ({
    ...base, records: [], key: `workspace:${r.id}`, category: 'recommended', kind: 'workspace', agent: r.agent, title: r.title, context: r.why,
    status: { label: 'From your records', tone: 'neutral' }, why: r.why, action: { label: LABEL[r.id] ?? 'Open', route: r.route ?? null, prompt: r.prompt ?? null }, ...extra[r.id],
  })), ...verify];
}

/** Plans Lisa drafted: running one needs approval, but no work is waiting for it. Newest first. */
function draftedMonitoring(input: PrioritiesInput): PriorityItem[] {
  const each = input.monitoring.filter((m) => m.status === 'draft').map((m): PriorityItem => ({
    ...base, key: `monitoring:${m.id}`, category: 'recommended', kind: 'monitoring', refId: m.id, records: [], agent: 'lisa',
    title: `Review monitoring plan: ${m.title}`, context: 'Drafted by Lisa. Nothing is searched unless you approve it.',
    status: { label: 'Not started', tone: 'neutral' }, at: m.created_at, atLabel: 'Drafted', spend: input.monitoringSpend(m.id),
    why: null, action: { label: 'Review plan', route: '/signals?view=monitoring', prompt: null },
  })).sort((a, b) => ms(b.at) - ms(a.at));
  if (each.length < 2) return each;
  // Several unstarted plans are one thing to look at. All of them, never a guess at which titles are alike;
  // each is listed with its own date and limit, and decided on its own.
  return [{
    ...each[0], key: 'monitoring:drafts', kind: 'plans', refId: null, spend: null, atLabel: 'Newest draft',
    title: `Review ${each.length} unstarted monitoring plans`,
    records: each.map((i) => ({ id: i.refId as string, label: i.title.replace(/^Review monitoring plan: /, ''), detail: i.spend, at: i.at, route: null, href: null })),
  }];
}

export function buildPriorities(input: PrioritiesInput): Priorities {
  const need = attention(input);
  const orion = input.brief === 'current' ? fromOrion(input.latestBrief) : [];
  const memory: PriorityItem[] = input.memoryPending > 0 ? [{
    ...base, records: [], key: 'memory', category: 'recommended', kind: 'memory', agent: 'orion',
    title: `Review ${plural(input.memoryPending, 'memory suggestion')}`, context: 'Facts your agents suggest adding to the Company Brain.',
    status: { label: 'From your agents', tone: 'neutral' }, why: 'Nothing an agent suggests is used until someone on your team approves it.',
    next: 'Accept or decline each suggestion in Company Brain.', action: { label: 'Open Company Brain', route: '/company-brain#brain-memory', prompt: null },
  }] : [];
  const items = [...decisions(input), ...need.items, ...orion, ...fromWorkspace(input), ...draftedMonitoring(input), ...memory];
  const count = (c: PriorityCategory) => items.filter((i) => i.category === c).length;
  return { items, counts: { decision: count('decision'), attention: count('attention'), recommended: count('recommended') }, olderAttention: need.older };
}

// ── words both sections share ──
export const CATEGORY_LABEL: Record<PriorityCategory, string> = { decision: 'Awaiting decision', attention: 'Needs attention', recommended: 'Recommended' };
export const shortDate = (iso: string | null | undefined): string | null => {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString([], { month: 'short', day: 'numeric' }) : null;
};
export const fullTime = (iso: string | null | undefined): string | null => {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : null;
};

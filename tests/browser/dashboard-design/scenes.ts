// DASHBOARD DESIGN HARNESS ONLY (development; never part of the app build).
// Fictional scene data for screenshotting the dashboard's states without a backend.
// Pick one with ?scene=empty|configured|full|outdated|failed|loading|error.

const H = 3_600_000;
const NOW = Date.now();
const ago = (h: number) => new Date(NOW - h * H).toISOString();

export type SceneId = 'empty' | 'configured' | 'full' | 'ready' | 'atlas-waiting' | 'pending' | 'outdated' | 'failed' | 'loading' | 'error';
const id = (new URLSearchParams(location.search).get('scene') ?? 'full') as SceneId;

const brainProfile = {
  schema_version: 2,
  company: { name: 'Northwind Field Services', website_url: 'https://northwind.example' },
  target_customer: { industries: ['Commercial HVAC contractors'], geography: ['Texas'], company_size: {}, funding_stage: [], business_models: [], must_have: [], nice_to_have: [], disqualifiers: {} },
  buyer_personas: ['Operations Director'],
  triggers: ['Hiring field technicians'],
  competitors: ['ServiceTitan'],
  content_angles: ['First-time fix rates'],
  missing_fields: [],
};

const signal = (i: number, hoursAgo: number, verified: boolean) => ({
  id: `sig-${i}`, signal_type: 'hiring_signal', signal_label: null, title: `Preview company ${i} is hiring field technicians`,
  description: null, source_url: null, source: 'preview', created_at: ago(hoursAgo), show_by_default: verified,
  quality: verified ? 'verified' : 'needs_verification', quality_badge: 'Hiring signal', why_text: null, matched_icp: [], raw: {},
});
const signals = [0.5, 2, 5, 20, 26, 30, 50, 52, 75, 80, 98, 120, 122, 150, 170, 190, 200, 230, 260, 280, 300]
  .map((h, i) => signal(i, h, i % 3 !== 0));

let leadNo = 0;
const lead = (lifecycle: string, extra: Record<string, unknown> = {}) => ({
  // what Analytics and the Lead Library read from the row itself
  id: `acc-${++leadNo}`, name: `Preview account ${leadNo}`, createdAt: ago([3, 20, 49, 75, 99, 146, 170, 215, 290, 340, 410, 505, 610, 700, 890, 1010, 1300][(leadNo * 5) % 17]), industry: 'Commercial HVAC', location: ['Austin, TX', 'Dallas, TX', 'Houston, TX'][leadNo % 3],
  accountStatus: extra.accountQualified ? 'qualified' : ['new', 'soft_mismatch', 'new', 'disqualified'][leadNo % 4], strongestSource: leadNo % 5 ? { sourceType: ['job_posting', 'funding_news', 'company_search'][leadNo % 3] } : null,
  canonical: lifecycle === 'contacted' ? { outreach: { sent: true } } : undefined,
  decision: 'contact', lifecycle, buyerState: 'missing', researchState: 'ready', outreachState: 'none', nextAction: 'none', ...extra,
});
const leads = [
  ...Array.from({ length: 13 }, () => lead('discovered')),
  ...Array.from({ length: 3 }, () => lead('buyer_needed', { accountQualified: true })),
  ...Array.from({ length: 3 }, () => lead('qualified', { accountQualified: true, buyerState: 'verified' })),
  ...Array.from({ length: 2 }, () => lead('draft_ready', { accountQualified: true, buyerState: 'verified', outreachState: 'draft_ready' })),
  lead('awaiting_approval', { accountQualified: true, buyerState: 'verified', outreachState: 'awaiting_approval' }),
  lead('contacted', { accountQualified: true, buyerState: 'verified', outreachState: 'sent' }),
];

const plan = (pid: string, status: string, hoursAgo: number, instruction: string) => ({
  id: pid, workspace_id: 'ws', user_instruction: instruction, plan_summary: null, status, created_by: null, created_at: ago(hoursAgo), completed_at: null,
});
const plansFull = [
  plan('p1', 'executing', 0.3, 'Find Commercial HVAC contractors in Texas that match our ICP'),
  plan('p2', 'awaiting_approval', 1, 'Run LeadOcean discovery for 25 accounts'),
  plan('p3', 'complete', 26, 'Qualify the Dallas shortlist'),
  plan('p4', 'complete', 50, 'Research Preview company 4'),
  plan('p5', 'partial', 70, 'Find decision-makers for qualified accounts'),
];
const plansFailed = [
  ...plansFull,
  plan('p6', 'planning', 52, 'Find ICP-matching accounts'),
  plan('p7', 'failed', 8, 'Monitor competitor pricing pages'),
  plan('p8', 'blocked', 10, 'Buy 200 contacts from an unapproved provider'),
];

const approvals = [
  { id: 'a1', workspace_id: 'ws', plan_id: 'p2', agent_id: null, task_id: null, title: 'Approve LeadOcean discovery (≤ $0.25)', description: 'Atlas wants to search 25 accounts matching your ICP. Spending limit applies.', status: 'pending', created_at: ago(1) },
  { id: 'a2', workspace_id: 'ws', plan_id: null, agent_id: null, task_id: null, title: 'Review outreach draft for Preview company 7', description: 'Lyra drafted a LinkedIn message. Nothing is sent without approval.', status: 'pending', created_at: ago(5) },
];

const brief = (hoursAgo: number) => ({
  id: 'b1', created_at: ago(hoursAgo),
  brief: {
    version: 1, agent: 'orion', workspace_id: 'ws', generated_at: ago(hoursAgo), window_days: 7,
    summary: 'Two Texas HVAC contractors started hiring field technicians this week and match your ICP. One discovery plan is waiting for your approval before any provider spend.',
    priorities: [
      { id: 'pr1', rank: 1, category: 'decision', title: 'Approve the LeadOcean discovery plan', why: 'Atlas is paused until you decide; spend is capped at $0.25.', action: { label: 'Review plan', route: '/awaiting-you' }, confidence: 'high', evidence: [] },
      { id: 'pr2', rank: 2, category: 'opportunity', title: 'Preview company 4 is hiring 6 technicians', why: 'Matches your trigger and geography.', action: { label: 'Open lead', route: '/leads' }, confidence: 'medium', evidence: [] },
    ],
    opportunities: [{ id: 'o1', title: 'Preview company 4 — strong fit', detail: 'Hiring 6 field technicians in Austin', confidence: 'medium', evidence: [{ kind: 'lead', table: 'accounts', id: 'x', title: 'Preview company 4', occurred_at: null, route: '/leads' }] }],
    market_changes: [{ id: 'm1', title: 'ServiceTitan announced a dispatch add-on', detail: 'Verified by two sources', confidence: 'medium', evidence: [{ kind: 'signal', table: 'signal_events', id: 'y', title: 'Announcement', occurred_at: null, route: '/signals' }] }],
    pending_decisions: [{ id: 'd1', title: 'Outreach draft for Preview company 7', detail: 'Waiting 5h', confidence: 'high', evidence: [{ kind: 'approval', table: 'approvals', id: 'a2', title: 'Draft', occurred_at: null, route: '/awaiting-you' }] }],
    recommended_actions: [{ id: 'r1', action: 'Find the Operations Director at Preview company 4', why: 'Qualified account without a verified buyer.', route: '/leads', confidence: 'medium', evidence: [] }],
    sources: [], counts: { signals: 21, leads: 24, content: 0, approvals: 2, plans_in_flight: 2, failed_work: 0 },
    confidence: { overall: 'medium', notes: [] },
    brain: { used: true, company: 'Northwind Field Services', missing: [] },
    synthesis: { mode: 'deterministic', model: null, rejected_reason: null },
  },
});

const activity = [
  { key: 'a:1', agent: 'atlas', kind: 'workflow_round', action: 'Atlas is searching for accounts', detail: 'Commercial HVAC contractors in Texas', outcome: '12 companies reviewed', tone: 'info', at: ago(0.3), route: '/plans/p1', count: 1 },
  { key: 'a:2', agent: 'atlas', kind: 'approval_requested', action: 'Atlas needs your approval', detail: 'LeadOcean discovery (≤ $0.25)', outcome: null, tone: 'attention', at: ago(1), route: '/awaiting-you', count: 1 },
  { key: 'a:3', agent: 'lisa', kind: 'signal_discovered', action: 'Lisa discovered a hiring signal', detail: 'Preview company 4 is hiring field technicians', outcome: 'Verified', tone: 'success', at: ago(2), route: '/signals', count: 1 },
  { key: 'a:4', agent: 'lyra', kind: 'draft_prepared', action: 'Lyra prepared a LinkedIn message', detail: 'Congrats on the expansion', outcome: 'Waiting for your review', tone: 'attention', at: ago(5), route: '/awaiting-you', count: 1 },
  { key: 'a:5', agent: 'orion', kind: 'execution_failed', action: "Orion's workflow didn't finish", detail: 'Monitor competitor pricing pages', outcome: 'The source refused the request', tone: 'failed', at: ago(8), route: '/plans/p7', count: 1 },
  { key: 'a:6', agent: 'orion', kind: 'rejected', action: "You rejected Atlas's work", detail: 'Buy 200 contacts', outcome: 'Plan stopped', tone: 'info', at: ago(10), route: '/plans/p8', count: 1 },
  { key: 'a:7', agent: 'orion', kind: 'plan_created', action: 'Orion planned a mission', detail: 'Qualify the Dallas shortlist', outcome: null, tone: 'info', at: ago(26), route: '/plans/p3', count: 1 },
  { key: 'a:8', agent: 'atlas', kind: 'workflow_completed', action: 'Atlas finished a workflow', detail: 'Qualify the Dallas shortlist', outcome: '9 qualified', tone: 'success', at: ago(25), route: '/plans/p3', count: 1 },
];

// ── the tables Analytics reads itself. Fictional, and only ever shown in this harness. ──
const AG = ['atlas', 'atlas', 'lisa', 'pilot', 'scout', 'lyra', 'atlas', 'lisa'];
const tables = {
  signal_events: Array.from({ length: 46 }, (_, i) => {
    const t = ['hiring_signal', 'funding', 'expansion', 'competitor_launch', 'leadership_change', 'hiring_signal'][(i * 7) % 6], ok = i % 3 !== 0;
    return { id: `ev-${i}`, workspace_id: 'ws', signal_type: t, origin: 'monitoring', subject_type: 'company', subject_key: `preview-${i}`, observed_at: ago(4 + i * 15 + (i % 5) * 9 + (i > 30 ? (i - 30) * 40 : 0)), verification_status: ok ? 'verified' : 'unverified', source_url: `https://${['news', 'jobs', 'press', 'trade'][i % 4]}.example/${i}`, lifecycle_status: 'active', dedupe_key: `k${i}`, normalized_value: { title: `Preview company ${i} ${({ hiring_signal: 'is hiring field technicians', funding: 'raised a round', expansion: 'is opening a second depot', competitor_launch: 'launched a dispatch add-on', leadership_change: 'named a new operations lead' } as Record<string, string>)[t]}`, company_name: `Preview company ${i}`, lisa: { schema: 'lisa.v2', event_instance: `e${i}`, company: { name: `Preview company ${i}` }, verification: { level: ok ? (i % 2 ? 'corroborated' : 'self_reported') : 'unverified' } } } };
  }),
  signal_event_evidence: Array.from({ length: 46 }, (_, i) => i).flatMap((i) => (i % 11 === 5 ? [] : [{ signal_event_id: `ev-${i}`, source_url: `https://${['news', 'jobs', 'press', 'trade'][i % 4]}.example/${i}`, normalized_value: {} }, ...(i % 3 === 1 ? [{ signal_event_id: `ev-${i}`, source_url: `https://company-${i}.example/news`, normalized_value: {} }] : [])])),
  signal_reviews: Array.from({ length: 12 }, (_, i) => ({ id: `rv${i}`, signal_event_id: `ev-${i * 2}`, status: ['saved', 'reviewed', 'actioned', 'ignored'][i % 4] })),
  tasks: Array.from({ length: 58 }, (_, i) => ({ id: `t${i}`, agent_slug: AG[i % 8], status: ['complete', 'completed', 'partial', 'complete', 'failed', 'complete', 'blocked', 'complete', 'pending'][(i * 4) % 9], created_at: ago(2 + i * 11), started_at: ago(2 + i * 11), finished_at: ago(1 + i * 11), completed_at: null, plan_id: `p${(i % 5) + 1}`, task_plan_id: null })),
  agents: [], signals: [],
  credit_transactions: Array.from({ length: 24 }, (_, i) => ({ id: `c${i}`, kind: i === 23 ? 'grant' : i % 3 ? 'provider_call' : 'contact_unlock', status: i === 23 ? 'granted' : i === 0 ? 'reserved' : 'charged', actual_credits: i === 23 ? 500 : i === 0 ? 0 : 2 + (i * 5) % 9, reserved_credits: i === 0 ? 4 : 0, created_at: ago(3 + i * 27), reason: null })),
  content_item: [['First-time fix rates: what the best crews do differently', 640], ['Why Texas contractors are hiring again', 910], ['Three questions before you buy dispatch software', 480]]
    .map(([title, n], i) => ({ id: `ci${i}`, workspace_id: 'ws', status: 'draft', format: 'linkedin_post', title, body: 'x'.repeat(n as number), source_type: 'idea', last_generation_source: 'scribe_generation', metadata: {}, created_at: ago(6 + i * 30), updated_at: ago(6 + i * 30) })),
  workspace_credit_balances: [{ balance_credits: 361, reserved_credits: 4 }],
  lead_execution_calls: [
    ...Array.from({ length: 26 }, (_, i) => ({ id: `pc${i}`, record_kind: 'provider_call', provider_id: ['leadocean', 'apify', 'firecrawl'][i % 3], status: i % 9 === 4 ? 'failed' : 'succeeded', started_at: ago(5 + i * 24), task_id: null, actual_cost_usd: i % 3 === 1 ? 0.011 + (i % 4) * 0.006 : null, estimated_cost_usd: i % 3 === 0 ? 0.02 + (i % 5) * 0.008 : null, accepted_count: i % 3 === 2 ? null : i % 7 })),
    ...Array.from({ length: 40 }, (_, i) => ({ id: `mc${i}`, record_kind: 'model_call', provider_id: 'openai', status: 'succeeded', started_at: ago(4 + i * 16), task_id: null, actual_cost_usd: null, estimated_cost_usd: 0.0021 + (i % 6) * 0.0014, accepted_count: null })),
  ],
  lisa_scan_runs: Array.from({ length: 6 }, (_, i) => ({ run_key: `r${i}`, status: i === 4 ? 'failed' : 'ok', started_at: ago(6 + i * 100), credits: 3, verified: i === 4 ? 0 : 4 - (i % 3), cost: { provider_usd: 0.03, model_usd: 0 } })),
};
const decided = Array.from({ length: 11 }, (_, i) => ({ id: `ad${i}`, workspace_id: 'ws', agent_id: null, agent_slug: ['atlas', 'lyra'][i % 2], plan_id: 'p3', title: i % 2 ? 'Outreach draft' : 'Account search', status: i % 4 === 3 ? 'rejected' : 'approved', created_at: ago(20 + i * 40), resolved_at: ago(17 + i * 38) }));

const visual = (base: string, reason: string) => ({ base, event: null, source: base === 'idle' ? 'none' : 'task', reason });

const conversations = [
  ['Texas HVAC contractors hiring technicians', 'atlas', 3], ['Does Preview company 4 fit?', 'atlas', 27], ['What should I focus on this week?', 'pilot', 30],
  ['Operations directors at the Dallas shortlist', 'atlas', 74], ['First-time fix rates post', 'lyra', 96],
].map(([title, agent_slug, h], i) => ({ id: `cv${i}`, title, agent_slug, status: 'active', created_at: ago(h as number), updated_at: ago(h as number) }));

const full = {
  tables: { ...tables, conversations, task_plans: plansFull, approvals: [...approvals, ...decided] },
  brain: { profile: brainProfile, onboarding_completed: true }, signals, leads, plans: plansFull, approvals,
  briefs: [brief(2)], activity,
  visual: { orion: visual('awaiting', '2 decisions waiting'), atlas: visual('working', 'Searching accounts'), lisa: visual('idle', 'No live work'), lyra: visual('idle', 'No live work') },
  drafts: [{ id: 'd' }, { id: 'e' }], savedOutputs: [{ type: 'linkedin_post' }],
};
const quiet = { orion: visual('idle', 'No live work'), atlas: visual('idle', 'No live work'), lisa: visual('idle', 'No live work'), lyra: visual('idle', 'No live work') };
const none = { tables: {}, signals: [], leads: [], plans: [], approvals: [], briefs: [], activity: [], visual: quiet, drafts: [], savedOutputs: [] };

const SCENES: Record<SceneId, Record<string, unknown>> = {
  empty: { ...none, brain: { profile: { company: { name: '' } }, onboarding_completed: false } },
  configured: { ...none, brain: { profile: brainProfile, onboarding_completed: true } },
  full,
  // every agent free: nothing running, waiting or wrong
  ready: { ...full, visual: quiet },
  'atlas-waiting': { ...full, visual: { ...quiet, atlas: visual('awaiting', '1 decision waiting') } },
  outdated: { ...full, briefs: [brief(76)] },
  failed: { ...full, plans: plansFailed, tables: { ...full.tables, task_plans: plansFailed } },
  loading: { ...none, brain: { profile: brainProfile, onboarding_completed: true }, loading: true },
  pending: { ...full, pending: true }, // Analytics' own reads never answer
  error: { ...full, failing: ['signal_events', 'tasks', 'task_plans', 'approvals', 'credit_transactions', 'lead_execution_calls'], leadsError: true, signalsError: 'unavailable' },
};

export const SCENE = { id, ...(SCENES[id] ?? full) } as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

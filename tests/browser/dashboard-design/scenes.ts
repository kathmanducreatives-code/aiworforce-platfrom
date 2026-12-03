// DASHBOARD DESIGN HARNESS ONLY (development; never part of the app build).
// Fictional scene data for screenshotting the dashboard's states without a backend.
// Pick one with ?scene=empty|configured|full|outdated|failed|loading|error.

const H = 3_600_000;
const NOW = Date.now();
const ago = (h: number) => new Date(NOW - h * H).toISOString();

export type SceneId = 'empty' | 'configured' | 'full' | 'outdated' | 'failed' | 'loading' | 'error';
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

const lead = (lifecycle: string, extra: Record<string, unknown> = {}) => ({
  decision: 'contact', lifecycle, fitBand: 'good', buyerState: 'missing', researchState: 'ready', outreachState: 'none', nextAction: 'none', ...extra,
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

const visual = (base: string, reason: string) => ({ base, event: null, source: base === 'idle' ? 'none' : 'task', reason });

const full = {
  brain: { profile: brainProfile, onboarding_completed: true }, signals, leads, plans: plansFull, approvals,
  briefs: [brief(2)], activity,
  visual: { orion: visual('awaiting', '2 decisions waiting'), atlas: visual('working', 'Searching accounts'), lisa: visual('idle', 'No live work'), lyra: visual('idle', 'No live work') },
  drafts: [{ id: 'd' }, { id: 'e' }], savedOutputs: [{ type: 'linkedin_post' }],
};
const quiet = { orion: visual('idle', 'No live work'), atlas: visual('idle', 'No live work'), lisa: visual('idle', 'No live work'), lyra: visual('idle', 'No live work') };
const none = { signals: [], leads: [], plans: [], approvals: [], briefs: [], activity: [], visual: quiet, drafts: [], savedOutputs: [] };

const SCENES: Record<SceneId, Record<string, unknown>> = {
  empty: { ...none, brain: { profile: { company: { name: '' } }, onboarding_completed: false } },
  configured: { ...none, brain: { profile: brainProfile, onboarding_completed: true } },
  full,
  outdated: { ...full, briefs: [brief(76)] },
  failed: { ...full, plans: plansFailed },
  loading: { ...none, brain: { profile: brainProfile, onboarding_completed: true }, loading: true },
  error: { ...full, leadsError: true, signalsError: 'unavailable' },
};

export const SCENE = { id, ...(SCENES[id] ?? full) } as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

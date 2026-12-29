// CHAT DESIGN HARNESS ONLY — fictional conversations used to compare the chat UI before and after
// the premium redesign. Every company is fictional (.example); nothing here reaches a network.
import { buildMissionConfirmation } from '../../../supabase/functions/_shared/missionConfirmationCard';

type Row = {
  id: string; conversation_id: string; role: 'user' | 'assistant'; content: string; agent_slug: string | null;
  model_used: string | null; tokens_used: number | null; is_error: boolean; created_at: string; metadata?: Record<string, unknown> | null;
};
export interface Scene { id: string; messages: Row[]; loadState?: 'loading' | 'error'; awaiting?: boolean; pending?: string | null; agent?: string; draft?: string; signals?: boolean }

const CONV = 'design-preview-conversation';
let n = 0;
const t = (min: number) => new Date(Date.UTC(2026, 11, 2, 9, min)).toISOString();
const user = (content: string, min: number): Row => ({ id: `m${++n}`, conversation_id: CONV, role: 'user', content, agent_slug: null,
  model_used: null, tokens_used: null, is_error: false, created_at: t(min), metadata: null });
const agent = (slug: string, content: string, min: number, metadata: Record<string, unknown> = {}, is_error = false): Row => ({
  id: `m${++n}`, conversation_id: CONV, role: 'assistant', content, agent_slug: slug, model_used: null, tokens_used: null, is_error,
  created_at: t(min), metadata: { agent_id: slug, ...metadata } });

const ORION = [
  user('What should I focus on this week?', 0),
  agent('orion', `Three things matter most this week.

**1. Kestrel Fabrication is expanding.** Two independent outlets confirm a second plant in Dayton, Ohio. It matches your manufacturing ICP, so it is worth a first conversation while the build-out is fresh.

**2. Your pipeline is thin in the Midwest.** Only 4 of 22 open opportunities are in your target geography.

**3. Two follow-ups are overdue** — Harbor Valve Works and Pinecrest Tooling.

Want me to ask ATLAS to research Kestrel's operations leadership?`, 1),
  user('Yes — and keep it to people in operations.', 2),
  agent('orion', 'Done. I prepared the research request for ATLAS; it needs your approval before anything runs.', 3),
];

const ATLAS_LONG = [
  user('Assess whether Kestrel Fabrication fits our ICP.', 0),
  agent('atlas', `## Qualification assessment — Kestrel Fabrication

Kestrel Fabrication **meets 4 of 5** of your qualification rules. One rule cannot be checked yet.

### What matches

- **Industry:** metal fabrication, within *Manufacturing*.
- **Geography:** headquartered in Ohio, United States.
- **Buying signal:** a second plant was announced on November 3, 2026, confirmed by two independent publishers.
- **Exclusions:** none of your exclusions apply (Consumer retail, Cryptocurrency).

### What is not established

- **Employee count** — no reliable source states it. Your rule is 10–200 employees.

| Rule | Status | Evidence |
| --- | --- | --- |
| Industry: Manufacturing | Met | Company site, trade press |
| Geography: United States | Met | Company site |
| Size: 10–200 employees | Unknown | No source |
| Recent expansion | Met | 2 independent sources |
| Not excluded | Met | Checked against 2 exclusions |

### Recommended next step

1. Confirm headcount from a structured source before outreach.
2. If it fits, identify the plant manager and VP of operations.

The plant was confirmed by \`daytondaily.example\` and \`trade-weekly.example\`; a syndicated wire copy was not counted as independent.`, 1),
];

const MISSION = {
  version: 'lead-mission-v1', mission_type: 'company_research', target_entity: 'company', requested_count: 3,
  requested_output: 'qualified_companies',
  original_user_query: 'Find 3 US manufacturing companies with 10–200 employees that are hiring Account Executives.',
  company_profile: { verticals: ['manufacturing'], locations: ['United States'], stages: [], business_models: [] },
  decision_makers: { roles: [], current_employment_required: false },
  required_signals: [{ type: 'hiring', event: 'hiring', subject: 'company', phrase: 'hiring Account Executives', qualifier: { role_terms: ['Account Executive'] } }],
  directives: {}, hard_constraints: {}, soft_preferences: {}, field_provenance: { requested_count: 'explicit_user_request' },
  required_capabilities: [], prohibited_capabilities: [],
} as never;
const PREVIEW = {
  version: 'mission-preview-v1' as const, summary: '3 companies in manufacturing',
  steps: [
    { capability: 'discover_companies', providers: ['leadocean'], cost_units: 2, describes: 'discover companies by profile' },
    { capability: 'verify_hiring_signal', providers: ['leadocean'], cost_units: 5, describes: 'verify hiring signal' },
  ],
  estimated_cost_units: 7, spends: true, feasible: true, gaps: [], narration: "Here's what I'd run.",
};
const card = buildMissionConfirmation(MISSION, PREVIEW as never, (MISSION as { original_user_query: string }).original_user_query);
const ATLAS_PLAN = [
  user('Find 3 US manufacturing companies with 10–200 employees that are hiring Account Executives.', 0),
  agent('atlas', "Here's the discovery plan. Nothing runs until you approve it, and spending stays within the limits shown.", 1,
    { type: 'workflow_confirmation', workflow_confirmation: card }),
];

const LISA = [
  user('Create a monitoring plan for US manufacturers that are expanding. Do not run it yet.', 0),
  agent('lisa', `Draft monitoring plan saved — nothing is running.

**Monitor United States Manufacturing, Distribution with 10–200 employees**

- **Watching for:** Expansion, Hiring
- **Frequency:** a one-time scan
- **Estimated usage:** 0 credits here (fixture mode). With a real provider, up to 6 searches per scan.
- **Excludes:** Consumer retail, Cryptocurrency

Approve, then Run once. Recurring monitoring is not needed.`, 1),
];

const LYRA = [
  user('Draft a LinkedIn post about Kestrel\'s new plant for our audience of plant managers.', 0),
  agent('lyra', `Here's a draft in your brand voice. It names no customer and makes no claim we can't support.

---

**Expansion is the hardest time to keep a plant running smoothly.**

New lines, new shifts, new people — and the same uptime targets. The teams that scale well do three things early:

1. They standardise maintenance routines before the second site opens.
2. They give supervisors one view of open work across both plants.
3. They measure ramp-up, not just output.

If you're planning an expansion in 2027, what's the one thing you wish you had set up sooner?

---

*Needs your confirmation:* the call to action and whether to mention our maintenance-planning feature.`, 1),
];

const STATES = [
  user('Summarise this week\'s signals for the board.', 0),
  agent('orion', "I couldn't reach the signal store just now, so I can't summarise this week's signals. Nothing was changed. Try again in a moment.", 1, {}, true),
  user('Try again please.', 2),
];

// UI-2: the restyled structured surfaces, together. Fictional workspace data only (.example domains).
// No lead_verification here: its panel calls the verification API on mount.
const step = (id: string, agent: string, title: string, status: string, o: Record<string, unknown> = {}) => ({
  id, agent, capability: 'x', title, depends_on: [], soft_depends_on: [], optional: false, status,
  next: 'Waiting to start.', blocker: null,
  spend: { estimated_usd: null, actual_usd: null, note: null },
  handoff: { signal_ids: [], account_ids: [], lead_ids: [], approval: 'not_needed', authority: [], provider_requirements: [] },
  ...o,
});
const UI2_MISSION = {
  mission_id: 'm-ui2', status: 'awaiting_approval', utterance: 'Find expanding manufacturers, verify them and draft outreach.', unknowns: ['Decision-maker coverage for 2 companies'], result: null,
  understood: [{ id: 'p1', objective: 'find', entity: 'manufacturers', events: ['expansion'] }, { id: 'p2', objective: 'draft', entity: 'outreach', events: [] }],
  tasks: [
    step('t1', 'lisa', 'Find expansion signals', 'completed', { next: '3 expansion signals found.', handoff: { signal_ids: ['s1', 's2', 's3'], account_ids: ['a1', 'a2'], lead_ids: [], approval: 'not_needed', authority: [{ ref: 'E1', level: 'independent_source' }], provider_requirements: [] }, spend: { estimated_usd: 0.04, actual_usd: 0.03, note: null } }),
    step('t2', 'orion', 'Assess commercial fit', 'executing', { next: 'Scoring 2 companies against your ICP.', soft_depends_on: ['t1'] }),
    step('t3', 'atlas', 'Verify company records', 'awaiting_approval', { depends_on: ['t1'], next: 'Plan ready — needs your approval.', handoff: { signal_ids: [], account_ids: ['a1', 'a2'], lead_ids: [], approval: 'required', authority: [], provider_requirements: [] }, spend: { estimated_usd: 0.18, actual_usd: null, note: 'Cap $0.25' } }),
    step('t4', 'atlas', 'Find decision-makers', 'blocked', { depends_on: ['t3'], optional: true, blocker: 'Contact provider is not connected.' }),
    step('t5', 'lyra', 'Draft outreach', 'planned', { depends_on: ['t3'], soft_depends_on: ['t4'], next: 'Drafts only — nothing is sent.' }),
  ],
};
const UI2 = [
  user('What changed with our target accounts this month?', 0),
  agent('orion', `Two accounts moved. **Kestrel Fabrication** confirmed a second plant [E1][E2], and **Harbor Valve Works** posted six operations roles [E3]. One older note about Pinecrest Tooling is stale [E4].`, 1, {
    orion_evidence: { version: 'orion-evidence-context-v1', cited_ids: ['E1', 'E2', 'E3', 'E4'], items: [
      { ref: 'E1', subject: 'Kestrel Fabrication', content: 'Second production plant announced in Dayton, Ohio.', verification: 'verified', verification_label: 'Verified', date: '2026-11-03', age_days: 46, source_type: 'lisa_signal', source_host: 'daytondaily.example', source_url: 'https://daytondaily.example/kestrel' },
      { ref: 'E2', subject: 'Kestrel Fabrication', content: 'Second line shortens lead times.', verification: 'single_source', verification_label: 'Single source', date: '2026-11-05', age_days: 44, source_type: 'web_page', source_host: 'trade-weekly.example' },
      { ref: 'E3', subject: 'Harbor Valve Works', content: 'Six operations roles posted.', verification: 'inference', verification_label: 'Inference', date: '2026-12-01', age_days: 18, source_type: 'lead', source_host: null },
      { ref: 'E4', subject: 'Pinecrest Tooling', content: 'Considering a new warehouse.', verification: 'stale', verification_label: 'Stale', date: '2026-06-10', age_days: 192, source_type: 'company_brain', source_host: null },
    ] },
    ui_actions: [{ label: 'Research Kestrel leadership', message: 'Research Kestrel leadership' }, { label: 'Compare both accounts', message: 'Compare both accounts' }],
  }),
  user('Run the full mission: verify them and draft outreach.', 2),
  agent('orion', 'Here is the mission. LISA has finished; ATLAS is waiting for your approval before it spends anything.', 3, { type: 'workforce_mission', workforce_mission: UI2_MISSION }),
  agent('orion', 'Here is a first email draft for Kestrel. It is text only.', 4, { orion_draft: { text_only: true, kinds: ['cold_email'] } }),
  user('Find people for the Dayton plant.', 5),
  agent('pilot', 'Do you want individual profiles, or companies that are hiring for the plant?', 6, {
    clarification: true, people_action: { tool_name: 'source_people', summary: 'Plant and operations leaders' }, companies_action: { tool_name: 'source_companies', summary: 'Companies hiring in Dayton' },
  }),
  agent('atlas', 'The last search paused at a checkpoint.', 7, { kind: 'run_checkpoint', task_id: 'task-ui2', plan_id: 'plan-ui2', checkpoint_summary: '14 of 25 companies checked; 6 qualified so far.' }),
];

const SCENES: Record<string, Scene> = {
  empty: { id: 'empty', messages: [] },
  orion: { id: 'orion', messages: ORION },
  'atlas-long': { id: 'atlas-long', messages: ATLAS_LONG },
  'atlas-plan': { id: 'atlas-plan', messages: ATLAS_PLAN },
  lisa: { id: 'lisa', messages: LISA, signals: true },
  lyra: { id: 'lyra', messages: LYRA },
  ui2: { id: 'ui2', messages: UI2 },
  'ui2-workbench': { id: 'ui2-workbench', messages: [...UI2, agent('atlas', 'Results are in the Workbench.', 8, { ui_panel: { kind: 'lead_results', plan_id: 'plan-ui2' } })] },
  composer: { id: 'composer', messages: ORION, draft: `Ask ATLAS to research Kestrel Fabrication's operations leadership.
Only people currently in operations roles (plant manager, VP operations, director of manufacturing).
Keep it to the Dayton site and exclude anyone already in our CRM.` },
  states: { id: 'states', messages: STATES, awaiting: true, agent: 'orion' },
  narrow: { id: 'narrow', messages: ORION },
  loading: { id: 'loading', messages: [], loadState: 'loading' },
  'load-error': { id: 'load-error', messages: [], loadState: 'error' },
};

export const SCENE_ID = new URLSearchParams(location.search).get('chat') ?? new URLSearchParams(location.search).get('scene') ?? 'orion';
export const SCENE: Scene = SCENES[SCENE_ID] ?? SCENES.orion;
export const CONVERSATION_ID = CONV;

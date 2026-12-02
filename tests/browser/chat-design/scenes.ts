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

const SCENES: Record<string, Scene> = {
  empty: { id: 'empty', messages: [] },
  orion: { id: 'orion', messages: ORION },
  'atlas-long': { id: 'atlas-long', messages: ATLAS_LONG },
  'atlas-plan': { id: 'atlas-plan', messages: ATLAS_PLAN },
  lisa: { id: 'lisa', messages: LISA, signals: true },
  lyra: { id: 'lyra', messages: LYRA },
  composer: { id: 'composer', messages: ORION, draft: `Ask ATLAS to research Kestrel Fabrication's operations leadership.
Only people currently in operations roles (plant manager, VP operations, director of manufacturing).
Keep it to the Dayton site and exclude anyone already in our CRM.` },
  states: { id: 'states', messages: STATES, awaiting: true, agent: 'orion' },
  narrow: { id: 'narrow', messages: ORION },
  loading: { id: 'loading', messages: [], loadState: 'loading' },
  'load-error': { id: 'load-error', messages: [], loadState: 'error' },
};

export const SCENE_ID = new URLSearchParams(location.search).get('scene') ?? 'orion';
export const SCENE: Scene = SCENES[SCENE_ID] ?? SCENES.orion;
export const CONVERSATION_ID = CONV;

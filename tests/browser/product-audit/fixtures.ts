// Fictional records on .example domains, in the stored column shapes. Nothing here is market evidence.
import { DOSSIER_BRAIN } from '../signals-design/dossierFixtures';
import { SCENE as CHAT } from '../chat-design/scenes';
import { SCENE as SIG } from '../signals-design/scenes';
type R = Record<string, unknown>;
const WS = '00000000-0000-4000-8000-0000000000a5';
import { askBrief, briefRows, decideResult, extraActivity, extraApprovals, extraDrafts, extraPlans, extraTasks } from './briefFixtures';
export const USER = { id: '00000000-0000-4000-8000-0000000000aa', email: 'preview@agentory.example', user_metadata: { full_name: 'Alex Preview' }, created_at: '2026-10-01T09:00:00Z' };
const ago = (h: number) => new Date(Date.now() - h * 3.6e6).toISOString();
const chk = (dimension: string, result: string, reason: string) => ({ criterion_id: `brain:${dimension}`, dimension, result, reason, actor: 'apify_linkedin_company_details', evidence: [] });
const C: [string, string, number | null, string, number, string, string | null, string | null][] = [
  // name, industry, employees, location, fit, qualification, person, title
  ['Kestrel Fabrication', 'Metal fabrication', 120, 'Dayton, Ohio', 91, 'eligible', 'Dana Whitlock', 'VP Operations'],
  ['Cascade Metal Works', 'Metal fabrication', 210, 'Portland, Oregon', 88, 'eligible', 'Miguel Ferrer', 'Director of Manufacturing'],
  ['Ardent Valve & Fittings', 'Industrial valves', 460, 'Fort Wayne, Indiana', 84, 'eligible', 'Priya Nair', 'Plant Manager'],
  ['Brightline Logistics', 'Freight and logistics', null, 'Chicago, Illinois', 76, 'pending', null, null],
  ['Harbor Valve Works', 'Industrial valves', 95, 'Mobile, Alabama', 74, 'pending', 'Tom Okafor', 'Head of Sales'],
  ['Halvorsen Precision Components International', 'Precision machining', 380, 'Rockford, Illinois', 72, 'pending', null, null],
  ['Pell & Rowe Distribution', 'Wholesale distribution', 150, 'Columbus, Ohio', 70, 'eligible', 'Renee Castillo', 'Chief Revenue Officer'],
  ['Lumen Ridge Energy', 'Energy storage', 60, 'Boulder, Colorado', 57, 'pending', null, null],
  ['Pinecrest Tooling', 'Tool and die', 44, 'Grand Rapids, Michigan', 55, 'pending', 'Sam Oduya', 'Owner'],
  ['Osprey Tool Works', 'Machine tools', null, 'Tulsa, Oklahoma', 48, 'pending', null, null],
  ['Meridian Packaging', 'Packaging', 610, 'Memphis, Tennessee', 41, 'pending', null, null],
  ['Fairlane Castings', 'Foundry', 88, 'Toledo, Ohio', 66, 'eligible', 'Jo Hartman', 'Operations Director'],
];
const slug = (s: string) => s.toLowerCase().replace(/[^a-z]+/g, '-').replace(/-$/, '');
const accounts = C.map(([name, industry, employee_count, location, fit, q], i) => ({ stage: q === 'eligible' ? 'qualified' : 'new', id: `acc-${i}`, workspace_id: WS, name, domain: `${slug(name)}.example`, website_url: `https://${slug(name)}.example`, linkedin_url: null,
  industry, employee_count, location, description: `${industry} company serving industrial customers from ${location}.`, fit_score: fit, status: 'new', created_at: ago(30 + i * 9), updated_at: ago(4 + i * 5), raw: {} }));
const lead_candidates = C.map(([name, , emp, , fit, q, person], i) => ({ id: `lead-${i}`, workspace_id: WS, account_id: `acc-${i}`, plan_id: 'plan-1', status: 'new', fit_score: fit, priority: fit > 80 ? 'high' : 'medium', next_action: null, created_at: ago(30 + i * 9), updated_at: ago(4 + i * 5),
  raw: { source_type: 'company_record', source: 'linkedin_company_search', source_url: `https://${slug(name)}.example/about`,
    agentory_pipeline: { statuses: { qualification: q }, provenance: {}, qualification: { checks: [chk('industry', 'pass', 'in the manufacturing family'), chk('company_size', emp ? 'pass' : 'unknown', emp ? `company record states ${emp} employees, inside 10–500` : 'no company record states a headcount'), chk('headquarters', 'pass', 'headquarters in the United States')], gaps: emp ? [] : ['company_size'], disproven: [] }, ...(person ? { contact_verification: { status: i % 2 ? 'requires_role_verification' : 'verified' } } : {}) },
    agentory_workbench: { ...(i < 5 ? { company_research: { status: 'succeeded', succeeded_at: ago(9), attempted_at: ago(9), last_success: { summary: `${name} makes components for industrial customers and runs one main site.`, evidence_urls: [`https://${slug(name)}.example/about`], usable: true } } } : {}),
      ...(i < 2 && person ? { outreach: { status: 'succeeded', last_success: { status: 'succeeded', opener: `Hi ${person.split(' ')[0]}, I saw that ${name} is adding capacity. Teams at your size usually feel it first in scheduling between sites. Is that true for you?`, generated_at: ago(3), sent: false, selected_contact_id: `con-${i}`, selected_recipient_name: person } } } : {}) } } }));
const contacts = C.flatMap(([name, , , , , , person, title], i) => person ? [{ id: `con-${i}`, workspace_id: WS, account_id: `acc-${i}`, full_name: person, title, email: i % 3 ? null : `${person.split(' ')[0].toLowerCase()}@${slug(name)}.example`, phone: null, linkedin_url: null, created_at: ago(20), raw: { agentory_pipeline: { verification: { status: i % 2 ? 'requires_role_verification' : 'verified' } } } }] : []);
// Harder records: a reported-only LeadOcean lead, a full verification, a stale one, a long name, and almost nothing.
{
  const A = accounts as R[], L = lead_candidates as R[], ap = (i: number) => (L[i].raw as R).agentory_pipeline as R;
  const ev = (url: string, h: number) => [{ evidence_id: `e-${h}`, actor: 'apify_linkedin_company_details', url, observed_at: ago(h), occurred_at: null }];
  A[0].linkedin_url = 'https://www.linkedin.com/company/kestrel-fabrication-example';
  ap(0).signals = [{ id: 's0', type: 'expansion', source_url: 'https://kestrel-fabrication.example/news/second-plant', event_date: ago(24 * 15), collected_at: ago(40), provider: 'firecrawl', excerpt: 'Kestrel Fabrication opens a second manufacturing plant in Dayton' }];
  ap(0).company_verification = { version: 'verify-existing-v1', verified_at: ago(20), record: { identity: 'match', observed_at: ago(20), evidence: [] },
    facts: { headquarters: { value: 'Dayton, Ohio, United States', country: 'US', status: 'verified', source: 'apify_linkedin_company_details', observed_at: ago(20) }, company_size: { value: { min: 51, max: 200 }, status: 'provider_reported', source: 'apify_linkedin_company_details', observed_at: ago(20) },
      industry: { value: 'Metal fabrication', provider_value: 'Fabricated metal products', status: 'corroborated', source: 'apify_linkedin_company_details', observed_at: ago(20), reason: 'the LinkedIn record and the website agree' }, business_model: { value: 'B2B', status: 'verified_b2b', quote: 'We supply welded assemblies to equipment makers across the Midwest.', url: 'https://kestrel-fabrication.example/about', observed_at: ago(20), reason: 'names business customers' } },
    checks: [{ ...chk('industry', 'pass', 'metal fabrication is one of your target industries'), evidence: ev('https://kestrel-fabrication.example/about', 20) }, chk('company_size', 'pass', 'the record states 51–200 employees, inside 10–500'), chk('geography', 'pass', 'headquarters in the United States'), { ...chk('business_model', 'pass', 'sells to equipment makers'), actor: 'firecrawl', evidence: [{ actor: 'firecrawl', url: 'https://kestrel-fabrication.example/about', observed_at: ago(20) }] }], remaining_gaps: [], steps: [] };
  (ap(0).qualification as R).decided_at = ago(29);
  A[1].name = 'Cascade Metal Works and Precision Engineering Solutions of the Greater Pacific Northwest, Incorporated';
  ap(2).company_verification = { version: 'verify-existing-v1', verified_at: ago(24 * 60), stale: true, record: null, facts: {}, checks: [chk('industry', 'pass', 'old')], remaining_gaps: [], steps: [] };
  for (const i of [8, 9, 10]) { A[i].source = 'lead_pipeline:leadocean'; A[i].raw = { agentory_pipeline: { company_facts: { industry: { value: C[i][1], status: 'provider_reported', source: 'leadocean' }, employee_count: { value: C[i][2], status: 'provider_reported', source: 'leadocean' } } } };
    (L[i].raw as R).source = 'lead_pipeline:leadocean'; (L[i].raw as R).source_url = null;
    ap(i).qualification = { decided_at: ago(30 + i * 9), checks: [chk('industry', 'pass', `LeadOcean lists it under ${C[i][1].toLowerCase()}`), { ...chk('company_size', 'unknown', 'the size is reported by LeadOcean only'), actor: 'leadocean' }, { ...chk('business_model', 'unknown', 'no evidence of who it sells to'), actor: 'leadocean' }].map((c) => ({ ...c, actor: 'leadocean' })), gaps: ['company_size', 'business_model'], disproven: [] }; }
  ap(3).signals = [{ id: 's3', type: 'job_posting', source_url: 'https://brightline-logistics.example/careers', event_date: ago(24 * 6), collected_at: ago(50), provider: 'apify_linkedin_job_search', excerpt: 'Hiring four Account Executives for its Midwest region' }];
  A.push({ id: 'acc-bare', workspace_id: WS, name: 'Quill & Anvil', domain: null, website_url: null, linkedin_url: null, industry: null, employee_count: null, location: null, description: null, source: null, stage: 'new', status: 'new', created_at: ago(200), updated_at: ago(200), raw: {} });
}
const plan = (id: string, user_instruction: string, status: string, h: number, plan_summary: string | null = null) => ({ id, workspace_id: WS, user_instruction, plan_summary, status, created_by: USER.id, created_at: ago(h), completed_at: ['complete', 'failed'].includes(status) ? ago(h - 0.4) : null });
const agent = (id: string, slugName: string, name: string, department: string, status = 'idle') => ({ id, workspace_id: WS, slug: slugName, name, department, model: 'preview', status, current_task: null, progress: 0, last_active_at: ago(2), is_default: true, role_prompt: '', tools: [], agent_capabilities: [], created_at: ago(900) });
const task = (i: number, agent_id: string, agent_slug: string, description: string, status: string, output: unknown = null) => ({ id: `task-${i}`, plan_id: 'plan-1', workspace_id: WS, agent_id, agent_slug, step_index: i, description, status, input: {}, output, result: null, started_at: ago(2 - i * 0.3), finished_at: status === 'complete' ? ago(1.8 - i * 0.3) : null, created_at: ago(2), updated_at: ago(1) });
const act = (i: number, agent_id: string, event_type: string, title: string, body: string | null, h: number) => ({ id: `act-${i}`, workspace_id: WS, plan_id: 'plan-1', agent_id, event_type, title, body, metadata: {}, created_at: ago(h) });
const draft = (i: number, title: string, body: string, status: string, format = 'linkedin_post') => ({ id: `ci-${i}`, workspace_id: WS, created_by: USER.id, status, format, title, body, source: null, source_type: i === 1 ? 'signal' : 'idea', source_signal_id: null, current_version_id: `v-${i}`, current_asset_id: null, last_generation_source: 'scribe_generation', agent_slug: 'scribe', metadata: {}, created_at: ago(20 * i), updated_at: ago(6 * i) });
const POST = `Expansion is the hardest time to keep a plant running smoothly.\n\nNew lines, new shifts, new people, and the same uptime targets. The teams that scale well do three things early:\n\n1. They standardise maintenance before the second site opens.\n2. They give supervisors one view of open work.\n3. They measure ramp-up, not just output.\n\nWhat do you wish you had set up sooner?`;
export const ROWS: Record<string, unknown[]> = {
  profiles: [{ id: 'p', user_id: USER.id, full_name: 'Alex Preview', logo_url: null, client_id: null, role: 'owner' }],
  workspace_members: [{ workspace_id: WS, user_id: USER.id, role: 'owner', created_at: ago(900), workspaces: { name: 'Northwind (preview)', created_by: USER.id } }],
  company_brain: [{ workspace_id: WS, onboarding_completed: !new URLSearchParams(location.search).has('fresh'), onboarding_completed_at: new URLSearchParams(location.search).has('fresh') ? null : ago(700), updated_at: ago(40), profile: { schema_version: 2, ...(new URLSearchParams(location.search).has('tour') ? {} : { onboarding_meta: { product_tour_completed: true } }), ...(DOSSIER_BRAIN as R), company: { name: 'Northwind (preview)', website_url: 'https://northwind.example', description: 'Scheduling and maintenance-planning software for multi-site manufacturers.' }, competitors: ['Fieldgate', 'Shiftwise'], content_angles: ['Running a plant through an expansion'], brand_voice: { tone: ['Plain', 'Practical'] } } }],
  workspace_credit_balances: [{ workspace_id: WS, balance_credits: 36, reserved_credits: 0, plan_id: 'free_trial' }],
  credit_transactions: [{ id: 't1', workspace_id: WS, kind: 'grant', status: 'granted', estimated_credits: 0, reserved_credits: 0, actual_credits: 50, refunded_credits: 0, task_id: null, company_key: null, reason: 'Trial credits', created_at: ago(700) }, { id: 't2', workspace_id: WS, kind: 'founder_unlock', status: 'charged', estimated_credits: 14, reserved_credits: 0, actual_credits: 14, refunded_credits: 0, task_id: null, company_key: 'kestrel', reason: null, created_at: ago(200) }],
  accounts, lead_candidates, contacts, outreach_drafts: [],
  approvals: [
    { id: 'a1', workspace_id: WS, plan_id: 'plan-2', agent_id: 'ag-atlas', task_id: null, title: 'Approve company search (up to $0.18)', description: 'Search the LinkedIn company directory for up to 25 manufacturers with 10–500 employees in the United States. Apify is charged to your own account, up to $0.18.', status: 'pending', created_at: ago(1.5) },
    { id: 'a2', workspace_id: WS, plan_id: 'plan-3', agent_id: 'ag-lyra', task_id: null, title: 'Review the message to Dana Whitlock', description: 'A first message to the VP Operations at Kestrel Fabrication. Approving saves it as final; nothing is sent.', status: 'pending', created_at: ago(5) },
    { id: 'a3', workspace_id: WS, plan_id: null, agent_id: 'ag-lisa', task_id: null, title: 'Start weekly monitoring for new facilities', description: 'One search a week for US manufacturers opening or expanding a site.', status: 'pending', created_at: ago(27) }, ...extraApprovals(WS) ],
  saved_outputs: briefRows(WS),
  task_plans: [...extraPlans(WS), plan('plan-1', 'Find US manufacturers with 10–500 employees that opened a new facility this year', 'executing', 2, 'Search for new-facility news, check each company against your profile, then list the qualified ones.'), plan('plan-2', 'Find 25 more manufacturers in Ohio and Indiana', 'awaiting_approval', 3), plan('plan-3', 'Write a first message to Dana Whitlock at Kestrel Fabrication', 'awaiting_approval', 6), plan('plan-4', 'Qualify the Midwest shortlist', 'complete', 30), plan('plan-5', 'Check competitor pricing pages', 'failed', 52)],
  tasks: [...extraTasks(WS), task(0, 'ag-lisa', 'lisa', 'Search for new-facility announcements', 'complete', { summary: '14 announcements found; 9 name a company.' }), task(1, 'ag-atlas', 'atlas', 'Check 9 companies against your customer profile', 'running'), task(2, 'ag-atlas', 'atlas', 'Find an operations contact at each qualified company', 'pending'), task(3, 'ag-orion', 'pilot', 'Summarise what changed and what to do next', 'pending')],
  tool_calls: [],
  activity_feed: [...extraActivity(WS), act(1, 'ag-orion', 'plan_created', 'Plan created', 'Find US manufacturers that opened a new facility', 2), act(2, 'ag-lisa', 'agent_started', 'LISA started searching', null, 1.9), act(3, 'ag-lisa', 'handoff', 'LISA passed 9 companies to ATLAS', null, 1.2), act(4, 'ag-atlas', 'agent_started', 'ATLAS is checking companies', null, 1.1), act(5, 'ag-lyra', 'awaiting_approval', 'Message ready for your review', 'Kestrel Fabrication', 5)],
  agents: [agent('ag-orion', 'pilot', 'Orion', 'operations'), agent('ag-atlas', 'atlas', 'Atlas', 'growth', 'running'), agent('ag-lisa', 'lisa', 'Lisa', 'intelligence'), agent('ag-lyra', 'scribe', 'Lyra', 'content', 'awaiting_approval')],
  content_item: [draft(1, 'Expansion without the downtime', POST, 'draft'), draft(2, 'Three signs a second site is running ahead of its schedule', POST, 'approved'), draft(3, 'Reply to Fieldgate’s uptime report', 'Good data. We see the same gap in the first 90 days after a site opens.', 'draft', 'linkedin_comment')],
  conversations: ['Focus for this week', 'Kestrel Fabrication: does it fit?', 'Monitoring plan for new facilities'].map((title, i) => ({ id: i ? `conv-${i}` : 'design-preview-conversation', user_id: USER.id, agent_slug: ['pilot', 'atlas', 'lisa'][i], channel: null, title, status: 'active', created_at: ago(40 * i + 3), updated_at: ago(30 * i + 1) })),
  messages: CHAT.messages,
  monitoring_plans: extraDrafts(SIG.plans) as never, lisa_scan_runs: SIG.runs as never,
  scheduled_emails: Array.from({ length: 12 }, (_, i) => ({ id: `se-${i}`, sequence_name: i < 8 ? 'Plant expansion intro' : 'Q4 follow-up', folder_name: 'Manufacturing', candidate_name: C[i % 4][6] ?? 'Unknown contact', candidate_email: `contact${i}@company.example`, step_number: (i % 4) + 1, subject: ['Scheduling across two sites', 'A note on ramp-up', 'Worth a short call?', 'Closing the loop'][i % 4], status: i % 3 ? 'pending' : 'sent', send_time_utc: ago(48 - i * 12), sequence_created_at: ago(i < 8 ? 100 : 300), created_at: ago(100) })),
  email_tracking: [{ scheduled_email_id: 'se-0', event_type: 'open' }, { scheduled_email_id: 'se-3', event_type: 'open' }, { scheduled_email_id: 'se-3', event_type: 'click' }],
  clients: [{ id: 'cl-1', name: 'Fairlane Castings', company_name: 'Fairlane Castings', created_at: ago(900) }],
};
export function FUNCTIONS(name: string, body: R): { data: unknown; error: unknown } | Promise<{ data: unknown; error: unknown }> {
  if (name === 'daily-brief') return askBrief(WS);
  if (name === 'approve-and-continue') return decideResult();
  if (name === 'provider-connections') return { data: { connections: [
    { provider: 'leadocean', label: 'LeadOcean', status: 'connected', enabled: true, commercialTermsConfirmed: true, capabilities: ['company_search', 'people_search'], keyFingerprint: '…4f2a', usage: { plan: 'Trial', used: 40, limit: 200, remaining: 160, resetsAt: null, checkedAt: ago(2) }, lastVerifiedAt: ago(2), lastError: null },
    { provider: 'apify', label: 'Apify', status: 'connected', enabled: true, commercialTermsConfirmed: true, capabilities: ['web_research', 'signal_verification'], keyFingerprint: '…91bc', usage: null, lastVerifiedAt: ago(30), lastError: null },
    { provider: 'apollo', label: 'Apollo', status: 'invalid', enabled: false, commercialTermsConfirmed: false, capabilities: [], keyFingerprint: null, usage: null, lastVerifiedAt: null, lastError: 'The key was rejected.' } ] }, error: null };
  if (name === 'lisa-monitor' && body.action === 'status') return { data: { ok: true, ...(SIG.status as unknown as R ?? {}) }, error: null };
  return { data: { ok: false, error: 'offline preview' }, error: null };
}

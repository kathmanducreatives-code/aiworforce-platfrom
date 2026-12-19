// NORTHWIND FIXTURE DATA — fictional, for the UI-1 intelligence chat prototype only.
// Every company, person, address, amount and source below is invented; domains use the reserved
// `.example` TLD. Nothing here was produced by an agent, a provider or the database.
import type { IntelligenceData, Message, MissionTask } from '@/components/intelligence/contract';

const e = (ref: string, o: Omit<IntelligenceData['evidence'][string], 'ref'>) => ({ ref, ...o });

export const DATA: IntelligenceData = {
  evidence: Object.fromEntries([
    e('E1', { title: 'Kestrel Fabrication to open second Dayton plant', organization: 'Kestrel Fabrication', host: 'kestrel-fab.example', url: 'https://kestrel-fab.example/news/dayton-plant', published: '2026-11-03', facts: ['Second manufacturing plant in Dayton, Ohio', '$48M investment', 'About 210 new jobs', 'Production start planned for Q3 2027'], limitation: 'Company announcement; the jobs figure is a plan, not a hiring record.', verification: 'corroborated', sourceType: 'company_site' }),
    e('E2', { title: 'State approves job-creation tax credit for Kestrel Fabrication', organization: 'Ohio Tax Credit Authority (fixture)', host: 'development.ohio.example', url: 'https://development.ohio.example/tca/2026-11', published: '2026-11-17', facts: ['Tax credit tied to 210 new full-time jobs', 'Dayton site confirmed'], limitation: 'Does not state the production start date.', verification: 'verified', sourceType: 'government' }),
    e('E3', { title: 'Kestrel Fabrication — company record', organization: 'ATLAS lead record', host: null, url: null, published: '2026-10-12', facts: ['Metal fabrication and welded assemblies', 'Headquarters Dayton, Ohio', '200–500 employees (declared band)'], limitation: 'Size is a self-declared band.', verification: 'verified', sourceType: 'lead_record' }),
    e('E4', { title: 'Ridgeline Components careers: 14 open welding roles', organization: 'Ridgeline Components', host: 'ridgeline-components.example', url: 'https://ridgeline-components.example/careers', published: '2026-12-08', facts: ['14 open welder / fabricator postings', 'Second shift being added in Greenville'], limitation: 'Postings show demand, not budget or intent to automate.', verification: 'single_source', sourceType: 'company_site' }),
    e('E5', { title: 'Ridgeline Components — company record', organization: 'ATLAS lead record', host: null, url: null, published: '2026-09-30', facts: ['Precision machining', 'Greenville, South Carolina'], limitation: 'Employee band not confirmed; record predates the hiring push.', verification: 'single_source', sourceType: 'lead_record' }),
    e('E6', { title: 'Copperleaf Motors raises $60M Series C', organization: 'Industry Wire (fixture)', host: 'industrywire.example', url: 'https://industrywire.example/copperleaf-series-c', published: '2026-11-21', facts: ['$60M Series C', 'Funds to scale motor assembly'], limitation: 'Single trade-press report; amount not confirmed by the company.', verification: 'single_source', sourceType: 'news' }),
    e('E7', { title: 'Stillwater Castings — company record', organization: 'ATLAS lead record', host: null, url: null, published: '2026-10-02', facts: ['Grey and ductile iron foundry', 'Milwaukee, Wisconsin', '200–500 employees'], limitation: null, verification: 'verified', sourceType: 'lead_record' }),
    e('E8', { title: 'Stillwater Castings names new VP of Manufacturing', organization: 'Stillwater Castings', host: 'stillwater-castings.example', url: 'https://stillwater-castings.example/news/leadership', published: '2026-10-28', facts: ['Priya Raman appointed VP of Manufacturing'], limitation: 'Does not mention automation plans.', verification: 'single_source', sourceType: 'press' }),
    e('E9', { title: 'Bluepine Packaging opens Savannah distribution center', organization: 'Bluepine Packaging', host: 'bluepine-pack.example', url: 'https://bluepine-pack.example/news/savannah', published: '2026-11-09', facts: ['Distribution-only facility', 'No production lines at the site'], limitation: null, verification: 'verified', sourceType: 'company_site' }),
    e('E10', { title: 'Harbor Point Plastics — company record', organization: 'ATLAS lead record', host: null, url: null, published: '2026-08-14', facts: ['Injection molding', 'Grand Rapids, Michigan', '100–200 employees'], limitation: 'Record older than 90 days.', verification: 'stale', sourceType: 'lead_record' }),
    e('E11', { title: 'Northwind Robotics ideal customer profile', organization: 'Company Brain', host: null, url: null, published: '2026-12-01', facts: ['US manufacturers, 100–1,000 employees', 'Welding or fabrication in production', 'Buyer: VP Operations / Plant Manager'], limitation: null, verification: 'verified', sourceType: 'company_brain' }),
    e('E12', { title: 'Corvid Aerostructures expands Wichita composite line', organization: 'Wichita Business Journal (fixture)', host: 'wbj.example', url: 'https://wbj.example/corvid-composites', published: '2026-12-02', facts: ['New composite layup line', 'Timing "in 2027"'], limitation: 'No month or investment figure given.', verification: 'single_source', sourceType: 'news' }),
  ].map((x) => [x.ref, x])),

  companies: {
    acct_nw_01: { account_id: 'acct_nw_01', lead_id: 'lead_7f21', name: 'Kestrel Fabrication', domain: 'kestrel-fab.example',
      description: { value: 'Contract metal fabricator producing welded frames and assemblies for agricultural and material-handling OEMs.', status: 'verified', evidence: ['E3'] },
      industry: { value: 'Metal fabrication', status: 'verified', evidence: ['E3'] }, location: { value: 'Dayton, OH', status: 'verified', evidence: ['E3'] },
      employees: { value: '200–500', status: 'single_source', evidence: ['E3'] }, qualification: 'qualified', score: { value: 86, basis: 'verified', scale: 100 },
      why: 'A funded second plant with 210 planned jobs puts welding capacity decisions on the table in the next two quarters.',
      signal_ids: ['sig_01'], contact_ids: ['ct_01', 'ct_02'], missing: ['Named plant manager for the new site'], evidence: ['E1', 'E2', 'E3'],
      activity: [{ at: '2026-10-12', text: 'Discovered by ATLAS (fabrication, Ohio)', agent: 'atlas' }, { at: '2026-11-04', text: 'Expansion signal recorded', agent: 'lisa' }, { at: '2026-11-18', text: 'Verified: identity, size, industry', agent: 'atlas' }] },
    acct_nw_02: { account_id: 'acct_nw_02', lead_id: 'lead_7f22', name: 'Ridgeline Components', domain: 'ridgeline-components.example',
      description: { value: 'Precision machining and welded sub-assemblies.', status: 'single_source', evidence: ['E5'] },
      industry: { value: 'Precision machining', status: 'single_source', evidence: ['E5'] }, location: { value: 'Greenville, SC', status: 'single_source', evidence: ['E5'] },
      employees: null, qualification: 'pending', score: { value: 81, basis: 'stored', scale: 100 },
      why: 'Hiring 14 welders at once suggests a capacity gap that automation could close.',
      signal_ids: ['sig_02'], contact_ids: [], missing: ['Company size', 'Decision-maker', 'Second source for the hiring push'], evidence: ['E4', 'E5'],
      activity: [{ at: '2026-09-30', text: 'Discovered by ATLAS', agent: 'atlas' }, { at: '2026-12-08', text: 'Hiring signal recorded', agent: 'lisa' }] },
    acct_nw_03: { account_id: 'acct_nw_03', lead_id: 'lead_7f23', name: 'Harbor Point Plastics', domain: 'harborpoint-plastics.example',
      description: { value: 'Custom injection molding.', status: 'stale', evidence: ['E10'] },
      industry: { value: 'Injection molding', status: 'stale', evidence: ['E10'] }, location: { value: 'Grand Rapids, MI', status: 'stale', evidence: ['E10'] },
      employees: { value: '100–200', status: 'stale', evidence: ['E10'] }, qualification: 'pending', score: { value: 77, basis: 'stored', scale: 100 },
      why: null, signal_ids: [], contact_ids: [], missing: ['Fresh company record (current one is 127 days old)', 'Whether welding is part of production'], evidence: ['E10'],
      activity: [{ at: '2026-08-14', text: 'Discovered by ATLAS', agent: 'atlas' }] },
    acct_nw_04: { account_id: 'acct_nw_04', lead_id: 'lead_7f24', name: 'Copperleaf Motors', domain: 'copperleaf-motors.example',
      description: null, industry: { value: 'EV motor components', status: 'single_source', evidence: ['E6'] }, location: { value: 'Austin, TX', status: 'unverified' },
      employees: null, qualification: 'not_assessed', score: { value: 74, basis: 'stored', scale: 100 },
      why: 'New funding earmarked for assembly scale-up — but size and process are unknown.', signal_ids: ['sig_03'], contact_ids: [],
      missing: ['Company size', 'Headquarters confirmation', 'Whether they weld in-house'], evidence: ['E6'],
      activity: [{ at: '2026-11-22', text: 'Funding signal recorded', agent: 'lisa' }] },
    acct_nw_05: { account_id: 'acct_nw_05', lead_id: 'lead_7f25', name: 'Stillwater Castings', domain: 'stillwater-castings.example',
      description: { value: 'Grey and ductile iron foundry supplying pump and valve housings.', status: 'verified', evidence: ['E7'] },
      industry: { value: 'Foundry', status: 'verified', evidence: ['E7'] }, location: { value: 'Milwaukee, WI', status: 'verified', evidence: ['E7'] },
      employees: { value: '200–500', status: 'verified', evidence: ['E7'] }, qualification: 'qualified', score: { value: 72, basis: 'verified', scale: 100 },
      why: 'A new VP of Manufacturing often re-opens capital plans in the first six months.', signal_ids: ['sig_04'], contact_ids: ['ct_03'], missing: [], evidence: ['E7', 'E8'],
      activity: [{ at: '2026-10-02', text: 'Discovered by ATLAS', agent: 'atlas' }, { at: '2026-10-29', text: 'Leadership change recorded', agent: 'lisa' }, { at: '2026-11-18', text: 'Verified', agent: 'atlas' }] },
    acct_nw_06: { account_id: 'acct_nw_06', lead_id: 'lead_7f26', name: 'Bluepine Packaging', domain: 'bluepine-pack.example',
      description: { value: 'Corrugated packaging; new Savannah site is distribution only.', status: 'verified', evidence: ['E9'] },
      industry: { value: 'Packaging', status: 'single_source' }, location: { value: 'Atlanta, GA', status: 'single_source' }, employees: { value: '500–1,000', status: 'single_source' },
      qualification: 'rejected', score: { value: 68, basis: 'stored', scale: 100 }, why: null, signal_ids: [], contact_ids: [],
      missing: [], evidence: ['E9'], activity: [{ at: '2026-11-18', text: 'Rejected: expansion is distribution-only', agent: 'atlas' }] },
    acct_nw_07: { account_id: 'acct_nw_07', lead_id: 'lead_7f27', name: 'Ironvale Tooling', domain: 'ironvale-tooling.example', description: null,
      industry: { value: 'Tool and die', status: 'single_source' }, location: { value: 'Toledo, OH', status: 'single_source' }, employees: { value: '50–100', status: 'single_source' },
      qualification: 'pending', score: { value: 66, basis: 'stored', scale: 100 }, why: null, signal_ids: [], contact_ids: [],
      missing: ['Size may be below the 100-employee ICP floor'], evidence: [], activity: [] },
    acct_nw_08: { account_id: 'acct_nw_08', lead_id: 'lead_7f28', name: 'Marrow & Finch Industrial', domain: null, description: null,
      industry: { value: 'HVAC equipment', status: 'unverified' }, location: { value: 'Columbus, OH', status: 'unverified' }, employees: null,
      qualification: 'pending', score: { value: 63, basis: 'stored', scale: 100 }, why: null, signal_ids: [], contact_ids: [],
      missing: ['Website', 'Company size', 'Industry confirmation'], evidence: [], activity: [] },
    acct_nw_09: { account_id: 'acct_nw_09', lead_id: 'lead_7f29', name: 'Sablewood Furniture Works', domain: 'sablewood.example', description: null,
      industry: { value: 'Furniture manufacturing', status: 'single_source' }, location: { value: 'Hickory, NC', status: 'single_source' }, employees: { value: '200–500', status: 'single_source' },
      qualification: 'not_assessed', score: { value: 58, basis: 'stored', scale: 100 }, why: null, signal_ids: [], contact_ids: [], missing: ['Whether metal frames are welded in-house'], evidence: [], activity: [] },
    acct_nw_10: { account_id: 'acct_nw_10', lead_id: 'lead_7f30', name: 'Corvid Aerostructures', domain: 'corvid-aero.example', description: null,
      industry: { value: 'Aerospace structures', status: 'single_source', evidence: ['E12'] }, location: { value: 'Wichita, KS', status: 'single_source', evidence: ['E12'] }, employees: { value: '1,000–5,000', status: 'unverified' },
      qualification: 'pending', score: null, why: null, signal_ids: ['sig_05'], contact_ids: [], missing: ['Size above ICP ceiling?', 'Fit score not calculated'], evidence: ['E12'], activity: [] },
  },

  contacts: {
    ct_01: { id: 'ct_01', account_id: 'acct_nw_01', name: 'Dana Whitfield', role: 'VP Operations', relevance: 'Owns plant capacity planning and the Dayton build-out budget.', verification: 'corroborated', profile_url: 'https://profiles.example/dana-whitfield', email: { value: 'd.whitfield@kestrel-fab.example', status: 'single_source' }, phone: null, evidence: ['E1'] },
    ct_02: { id: 'ct_02', account_id: 'acct_nw_01', name: null, role: 'Plant Manager, Dayton site 2', relevance: 'Will run the new line; not yet named publicly.', verification: 'unverified', profile_url: null, email: null, phone: null, evidence: [] },
    ct_03: { id: 'ct_03', account_id: 'acct_nw_05', name: 'Priya Raman', role: 'VP of Manufacturing', relevance: 'New in role; likely reviewing capital plans.', verification: 'single_source', profile_url: null, email: null, phone: null, evidence: ['E8'] },
  },

  signals: {
    sig_01: { id: 'sig_01', account_id: 'acct_nw_01', type: 'expansion', title: 'Second manufacturing plant in Dayton, Ohio', announced: '2026-11-03', event_date: { value: '2027-Q3', kind: 'planned' },
      investment_usd: { value: 48_000_000, status: 'corroborated', evidence: ['E1', 'E2'] }, planned_jobs: { value: 210, status: 'verified', evidence: ['E2'] },
      implication: 'New welding lines are being specified now; equipment decisions usually land 6–9 months before production start.', confidence: 'high', verification: 'corroborated', evidence: ['E1', 'E2'] },
    sig_02: { id: 'sig_02', account_id: 'acct_nw_02', type: 'hiring', title: '14 open welder and fabricator roles; second shift', announced: '2026-12-08', event_date: null,
      investment_usd: null, planned_jobs: { value: 14, status: 'single_source', evidence: ['E4'] }, implication: 'Labour-constrained welding capacity — a common automation trigger.', confidence: 'medium', verification: 'single_source', evidence: ['E4'] },
    sig_03: { id: 'sig_03', account_id: 'acct_nw_04', type: 'funding', title: '$60M Series C to scale motor assembly', announced: '2026-11-21', event_date: { value: '2026-11-21', kind: 'confirmed' },
      investment_usd: { value: 60_000_000, status: 'single_source', evidence: ['E6'] }, planned_jobs: null, implication: 'Capital for assembly; unclear whether welding is involved.', confidence: null, verification: 'single_source', evidence: ['E6'] },
    sig_04: { id: 'sig_04', account_id: 'acct_nw_05', type: 'leadership_change', title: 'Priya Raman appointed VP of Manufacturing', announced: '2026-10-28', event_date: { value: '2026-10-28', kind: 'confirmed' },
      investment_usd: null, planned_jobs: null, implication: 'New manufacturing leadership often reviews automation within two quarters.', confidence: 'medium', verification: 'single_source', evidence: ['E8'] },
    sig_05: { id: 'sig_05', account_id: 'acct_nw_10', type: 'expansion', title: 'New composite layup line in Wichita', announced: '2026-12-02', event_date: { value: '2027', kind: 'uncertain' },
      investment_usd: null, planned_jobs: null, implication: 'Composites, not welding — weak fit for robotic welding cells.', confidence: 'low', verification: 'single_source', evidence: ['E12'] },
  },
};

export const ALL_IDS = Object.keys(DATA.companies);
const T = (h: number, m = 0) => `2026-12-19T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00Z`;

const missionTasks: MissionTask[] = [
  { id: 't1', agent: 'lisa', title: 'Find US manufacturing expansions (last 90 days)', depends_on: [], soft_depends_on: [], optional: false, status: 'completed', next: '', blocker: null, approval: 'granted', spend: { estimated_usd: 0.42, actual_usd: 0.37 }, result: '5 expansions found, 2 excluded as distribution-only.' },
  { id: 't2', agent: 'atlas', title: 'Resolve each company to one workspace record', depends_on: ['t1'], soft_depends_on: [], optional: false, status: 'completed', next: '', blocker: null, approval: 'none', spend: { estimated_usd: 0, actual_usd: 0 }, result: '3 matched existing records, 0 duplicates created.' },
  { id: 't3', agent: 'atlas', title: 'Verify size, HQ and welding operations', depends_on: ['t2'], soft_depends_on: [], optional: true, status: 'awaiting_approval', next: 'Reads 3 company records and 3 websites.', blocker: null, approval: 'required', spend: { estimated_usd: 0.18, actual_usd: null }, result: null },
  { id: 't4', agent: 'atlas', title: 'Identify operations decision-makers', depends_on: ['t2'], soft_depends_on: [], optional: true, status: 'blocked', next: '', blocker: 'People search provider unavailable on this plan (403).', approval: 'required', spend: { estimated_usd: null, actual_usd: null }, result: null },
  { id: 't5', agent: 'orion', title: 'Commercial assessment and priority order', depends_on: ['t2'], soft_depends_on: ['t3', 't4'], optional: false, status: 'waiting', next: 'Starts now with current evidence; refines if verification completes.', blocker: null, approval: 'none', spend: { estimated_usd: 0.02, actual_usd: null }, result: null },
];

export interface Scenario { id: string; title: string; agent: string; summary: string; messages: Message[] }

export const SCENARIOS: Scenario[] = [
  { id: 'A', title: 'Which companies to prioritize', agent: 'ORION', summary: 'Executive intelligence over existing companies', messages: [
    { id: 'a1', role: 'user', text: 'Which of our existing companies should we prioritize?', ts: T(9, 2) },
    { id: 'a2', role: 'agent', agent: 'orion', ts: T(9, 2),
      text: '**Start with Kestrel Fabrication.** It is the only company with a verified buying trigger — a funded second plant — and a named operations buyer. Stillwater Castings is the second verified fit. The next three are promising but rest on preliminary scores.',
      blocks: [
        { type: 'company_comparison', title: 'Your 10 companies, ranked by commercial priority', ranked: true, account_ids: ['acct_nw_01', 'acct_nw_05', 'acct_nw_02', 'acct_nw_04', 'acct_nw_03', 'acct_nw_07', 'acct_nw_08', 'acct_nw_09', 'acct_nw_10', 'acct_nw_06'], basis: 'Ranked by verified fit, then trigger strength' },
        { type: 'commercial_assessment', account_id: 'acct_nw_01', relevance: 'Strong, time-bound opportunity: welding capacity for a new plant is being specified now.',
          trigger: { text: '$48M second plant in Dayton with 210 planned jobs; production planned for Q3 2027.', evidence: ['E1', 'E2'] },
          icp: [{ criterion: 'US manufacturer', met: 'yes', evidence: ['E3'] }, { criterion: '100–1,000 employees', met: 'yes', evidence: ['E3'] }, { criterion: 'Welding in production', met: 'yes', evidence: ['E3'] }, { criterion: 'Buyer identified', met: 'yes', evidence: ['E1'] }],
          facts: [{ text: 'Investment of $48M in a second Dayton plant', evidence: ['E1', 'E2'] }, { text: '210 new jobs tied to a state tax credit', evidence: ['E2'] }],
          interpretations: ['Equipment for the new lines is likely to be chosen in Q1–Q2 2027.', 'Labour for 210 roles in Dayton will be hard to fill, which favours automation.'],
          uncertainties: ['Whether welding cells are already contracted', 'Who manages the new site'],
          next: 'Ask LYRA to draft an introduction to Dana Whitfield referencing the Dayton plant.' },
      ],
      followUps: ['Draft outreach to Kestrel', 'Verify the 5 pending companies', 'Why is Bluepine last?'] },
  ] },
  { id: 'B', title: 'Verify ten existing companies', agent: 'ATLAS', summary: 'Verification plan for companies already in the workspace', messages: [
    { id: 'b1', role: 'user', text: 'Verify these ten existing companies.', ts: T(10, 14) },
    { id: 'b2', role: 'agent', agent: 'atlas', ts: T(10, 14),
      text: 'Two of the ten are already verified and one was rejected, so **seven need work**. Here is what I would check and what it could cost. Nothing runs until you approve.',
      blocks: [
        { type: 'verification_plan', plan: {
          account_ids: ['acct_nw_02', 'acct_nw_03', 'acct_nw_04', 'acct_nw_07', 'acct_nw_08', 'acct_nw_09', 'acct_nw_10'],
          objectives: ['Confirm headquarters and company size against your ICP (100–1,000 employees)', 'Confirm welding or fabrication in production', 'Refresh records older than 90 days'],
          existing: [{ account_id: 'acct_nw_02', facts: ['Industry', 'Location'] }, { account_id: 'acct_nw_03', facts: ['Industry', 'Location', 'Size (stale)'] }, { account_id: 'acct_nw_04', facts: ['Industry'] }, { account_id: 'acct_nw_07', facts: ['Industry', 'Location', 'Size'] }, { account_id: 'acct_nw_09', facts: ['Industry', 'Location', 'Size'] }, { account_id: 'acct_nw_10', facts: ['Industry', 'Location'] }],
          gaps: [{ account_id: 'acct_nw_02', missing: ['Size'] }, { account_id: 'acct_nw_03', missing: ['Fresh record', 'Welding'] }, { account_id: 'acct_nw_04', missing: ['Size', 'HQ', 'Welding'] }, { account_id: 'acct_nw_07', missing: ['Size vs ICP floor'] }, { account_id: 'acct_nw_08', missing: ['Website', 'Size', 'Industry'] }, { account_id: 'acct_nw_09', missing: ['Welding'] }, { account_id: 'acct_nw_10', missing: ['Size vs ICP ceiling'] }],
          research: [{ step: 'Company records', detail: '7 LinkedIn company records (2 reused from October)' }, { step: 'Websites', detail: 'Up to 7 pages, only when identity matches' }],
          never: ['Search for new companies', 'Contact anyone', 'Change your ICP or scores without showing you'],
          cost: { estimated_usd: 0.21, cap_usd: 0.35, lines: ['5 records to buy', '≤ 7 pages to read'] }, approval: 'required', availability: { ok: true, reason: null } } },
      ] },
  ] },
  { id: 'C', title: 'Monitor manufacturing expansions', agent: 'LISA', summary: 'Monitoring scope, exclusions, limits, approval', messages: [
    { id: 'c1', role: 'user', text: 'Find manufacturing expansions in the US, excluding warehouse-only and distribution-only facilities.', ts: T(11, 5) },
    { id: 'c2', role: 'agent', agent: 'lisa', ts: T(11, 5),
      text: 'Here is the monitoring plan. Warehouse-only and distribution-only sites are **excluded**, and an expansion only counts when a source names a production facility.',
      blocks: [{ type: 'monitoring_plan', plan: {
        objective: 'US manufacturing expansions with new production capacity', scope: 'New plants, production-line additions and site expansions announced by US manufacturers.',
        categories: ['New manufacturing plants', 'Production-line additions', 'Site expansions with new production capacity'],
        exclusions: ['Warehouse-only facilities', 'Distribution-only centres', 'Office or headquarters moves', 'Retail locations'],
        geography: ['United States'], industry: ['Discrete manufacturing', 'Metal fabrication', 'Industrial equipment'], companySize: '100–1,000 employees',
        evidence: ['A named production facility', 'An announcement date', 'An official or reputable source (company, government, trade press)'],
        window: 'Announced in the last 90 days', frequency: 'Weekly, Monday 07:00 ET', limits: { searches: 12, reads: 40, results: 25 },
        cost: { estimated_usd: 0.38, cap_usd: 0.60, basis: 'Estimate from 12 searches and up to 40 page reads at current provider prices. The cap stops the run.' }, state: 'draft' } }],
    },
  ] },
  { id: 'D', title: 'Expansion signals found', agent: 'LISA', summary: 'Signal cards, timeline, sources, interpretation', messages: [
    { id: 'd1', role: 'user', text: 'What did the expansion monitor find this week?', ts: T(8, 30) },
    { id: 'd2', role: 'agent', agent: 'lisa', ts: T(8, 30),
      text: '**Three expansions match your plan; two were excluded** as distribution-only. Kestrel Fabrication is the strongest — corroborated by a state tax-credit filing. Corvid’s timing is vague and the work is composites, not welding.',
      blocks: [
        { type: 'signal_summary', signal_ids: ['sig_01', 'sig_02', 'sig_05'] },
        { type: 'event_timeline', title: 'Kestrel Fabrication · Dayton expansion', events: [
          { id: 'ev1', date: '2026-10-12', label: 'Added to your workspace by ATLAS', kind: 'confirmed' },
          { id: 'ev2', date: '2026-11-03', label: 'Second plant announced ($48M, ~210 jobs)', kind: 'confirmed', evidence: ['E1'] },
          { id: 'ev3', date: '2026-11-17', label: 'State job-creation tax credit approved', kind: 'confirmed', evidence: ['E2'] },
          { id: 'ev4', date: '2027-Q1', label: 'Equipment selection (typical for this timeline)', kind: 'uncertain' },
          { id: 'ev5', date: '2027-Q3', label: 'Production start', kind: 'planned', evidence: ['E1'] },
        ] },
        { type: 'evidence_list', refs: ['E1', 'E2', 'E4', 'E12'] },
      ],
      followUps: ['Ask ATLAS to verify Ridgeline', 'Ask ORION to assess Kestrel'] },
  ] },
  { id: 'E', title: 'Collaborative mission', agent: 'Workforce', summary: 'LISA → ATLAS → ORION with optional, parallel steps', messages: [
    { id: 'e1', role: 'user', text: 'Find expanding manufacturers, check they fit, and tell me who to call first.', ts: T(13, 40) },
    { id: 'e2', role: 'agent', agent: 'brain', ts: T(13, 41),
      text: 'This needs three agents. LISA and ATLAS have finished their first steps. **Verification is waiting for your approval**, decision-maker research is blocked by a provider, and ORION can assess now with what we have.',
      blocks: [
        { type: 'workforce_mission', title: 'Mission · expanding manufacturers to call', tasks: missionTasks, unknowns: ['Whether you want ORION to wait for verification'] },
        { type: 'execution_progress', stage: 'awaiting_approval', detail: 'ATLAS verification · 3 companies · est. $0.18', since: 'since 13:41' },
      ] },
  ] },
  { id: 'F', title: 'Outreach draft', agent: 'LYRA', summary: 'Evidence-informed draft with separate review steps', messages: [
    { id: 'f1', role: 'user', text: 'Draft an intro email to Kestrel about the Dayton plant.', ts: T(14, 10) },
    { id: 'f2', role: 'agent', agent: 'lyra', ts: T(14, 10),
      text: 'A short first-touch email to Dana Whitfield, grounded in the Dayton announcement and the state filing. It avoids claims we cannot support.',
      blocks: [{ type: 'draft_preview', draft: { channel: 'email', account_id: 'acct_nw_01', contact_id: 'ct_01', subject: 'Welding capacity for Dayton site 2',
        body: 'Hi Dana,\n\nCongratulations on the second Dayton plant — 210 new roles is a big build-out, and welding is usually the hardest capacity to staff.\n\nNorthwind Robotics installs collaborative welding cells that a single operator can run across two shifts. Plants of your size typically have them producing within eight weeks.\n\nWould a 20-minute call in January be useful, before equipment for the new lines is locked in?\n\nBest,\nAlex',
        evidence: ['E1', 'E2'], state: 'draft', notes: ['Email address is single-source — confirm before sending', '“Eight weeks” comes from your Company Brain case studies'] } }] },
  ] },
  { id: 'G', title: 'Commercial overview', agent: 'ORION', summary: 'Goals, qualification, signals, bottleneck', messages: [
    { id: 'g1', role: 'user', text: 'Give me a commercial overview.', ts: T(8, 0) },
    { id: 'g2', role: 'agent', agent: 'orion', ts: T(8, 0),
      text: '**The bottleneck is verification, not discovery.** You have 10 companies but only 2 are verified fits; 5 sit in “needs verification”. Customer progress cannot be measured yet because no closed-won data is connected.',
      blocks: [
        { type: 'goal_progress', objective: 'Win 6 new manufacturing customers this fiscal year', target: { value: 6, unit: 'customers', by: 'Jun 30, 2027' }, measured: null,
          leading: [{ label: 'Verified fits', value: 2, unit: 'companies' }, { label: 'Decision-makers identified', value: 2, unit: 'people', note: '1 with email' }, { label: 'Outreach drafted', value: 0, unit: 'drafts' }, { label: 'Meetings booked', value: null, unit: '', note: 'no calendar connected' }],
          bottleneck: '5 companies are waiting on verification. Approving ATLAS’s plan (est. $0.21) would move most of them to a decision.' },
        { type: 'chart', chart: { kind: 'states', title: 'Lead qualification', states: [{ label: 'Qualified', count: 2, tone: 'positive' }, { label: 'Needs verification', count: 5, tone: 'attention' }, { label: 'Not assessed', count: 2, tone: 'neutral' }, { label: 'Not a fit', count: 1, tone: 'muted' }] } },
        { type: 'chart', chart: { kind: 'activity', title: 'Buying signals recorded', unit: 'signals', series: [{ label: 'Jul', value: null }, { label: 'Aug', value: null }, { label: 'Sep', value: null }, { label: 'Oct', value: 1 }, { label: 'Nov', value: 2 }, { label: 'Dec', value: 2 }], note: 'Monitoring started in October. Hatched months were not monitored — that is unknown, not zero.' } },
        { type: 'chart', chart: { kind: 'distribution', title: 'Fit score distribution', unit: 'companies', bins: [{ label: '<50', count: 0 }, { label: '50–59', count: 1 }, { label: '60–69', count: 3 }, { label: '70–79', count: 3 }, { label: '80–89', count: 2 }, { label: '90+', count: 0 }], note: '9 of 10 scored; 7 of those scores are preliminary (stored), 2 verified.' } },
      ],
      followUps: ['Approve the verification plan', 'Show workflow outcomes'] },
  ] },
  { id: 'H', title: 'Missing capability and evidence', agent: 'Mixed', summary: 'Unknowns, blocked, missing sources, credits, providers', messages: [
    { id: 'h1', role: 'user', text: 'Find the plant manager at Copperleaf Motors and their phone number.', ts: T(15, 20) },
    { id: 'h2', role: 'agent', agent: 'atlas', ts: T(15, 20),
      text: 'I could not do this. Here is exactly what is missing — nothing was charged.',
      blocks: [
        { type: 'company_summary', account_id: 'acct_nw_04' },
        { type: 'notice', tone: 'unavailable', title: 'People search is unavailable', body: 'The decision-maker provider returned “not permitted on this plan” (403) on Dec 19. No search was attempted.', action: 'See provider status' },
        { type: 'notice', tone: 'missing', title: 'No source for a phone number', body: 'Agentory only shows contact details that a source supports. None exists for this company, so none is shown.' },
        { type: 'notice', tone: 'credits', title: 'Not enough credits to verify', body: 'Verifying Copperleaf needs 4 credits; the workspace has 1. Verification was not started.', action: 'View billing' },
        { type: 'execution_progress', stage: 'blocked', detail: 'ATLAS · decision-maker research · provider unavailable', since: '15:20' },
      ] },
    { id: 'h3', role: 'user', text: 'Summarise last month’s pipeline notes.', ts: T(15, 24) },
    { id: 'h4', role: 'agent', agent: 'orion', ts: T(15, 24), legacy: true,
      text: '### November pipeline notes\n\nThis is a **legacy Markdown reply** — shown exactly as before, with no structured components.\n\n- 3 companies added by ATLAS\n- 2 expansion signals from LISA\n- No meetings recorded\n\n| Week | Added | Verified |\n|---|---|---|\n| 45 | 1 | 0 |\n| 46 | 2 | 2 |' },
  ] },
];

export const HISTORY = [
  { id: 'A', title: 'Which companies to prioritize', when: 'Today' }, { id: 'D', title: 'Expansion signals found', when: 'Today' },
  { id: 'E', title: 'Collaborative mission', when: 'Today' }, { id: 'F', title: 'Outreach draft — Kestrel', when: 'Today' },
  { id: 'G', title: 'Commercial overview', when: 'Today' }, { id: 'B', title: 'Verify ten existing companies', when: 'Yesterday' },
  { id: 'C', title: 'Monitor manufacturing expansions', when: 'Yesterday' }, { id: 'H', title: 'Missing capability and evidence', when: 'This week' },
];

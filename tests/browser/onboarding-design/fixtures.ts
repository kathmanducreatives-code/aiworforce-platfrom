// SAMPLE DATA. "Fieldnote" is fictional: none of this was read from a real website or LinkedIn page.
// The shapes follow the plan (docs/design/RESEARCH_LED_ONBOARDING_PLAN.md §5): a value is a fact only with a source.
export type SourceKind = 'website' | 'linkedin';
export interface Evidence { source: SourceKind; page: string; quote: string }
export interface Fact { id: string; group: 'Company' | 'Product' | 'Presence'; label: string; value: string; evidence: Evidence[] }
export interface Conflict { id: string; label: string; why: string; options: { value: string; evidence: Evidence }[]; allowBoth?: boolean }
export interface Suggestion { value: string; on: boolean }
export interface Topic {
  id: 'goals' | 'customers' | 'signals' | 'exclusions'; nav: string; title: string; helper: string; basis: string; required: boolean;
  groups: { id: string; label: string; items: Suggestion[]; single?: boolean }[];
}
export interface Question { id: string; label: string; why: string; placeholder: string; missingFrom?: SourceKind }

export const SITE = 'fieldnote.example';
export const LINKEDIN = 'linkedin.com/company/fieldnote-example';
const web = (page: string, quote: string): Evidence => ({ source: 'website', page: `${SITE}${page}`, quote });
const li = (quote: string): Evidence => ({ source: 'linkedin', page: LINKEDIN, quote });

export const FACTS: Fact[] = [
  { id: 'name', group: 'Company', label: 'Name', value: 'Fieldnote', evidence: [web('/', 'Fieldnote'), li('Fieldnote')] },
  { id: 'description', group: 'Company', label: 'What you do', value: 'Maintenance scheduling software for teams that look after buildings.', evidence: [web('/', 'Plan, assign and prove every maintenance visit in one place.'), li('Fieldnote is maintenance scheduling software.')] },
  { id: 'model', group: 'Company', label: 'Business model', value: 'B2B software, monthly subscription', evidence: [web('/pricing', 'From £49 per month, per site.')] },
  { id: 'size', group: 'Company', label: 'Company size', value: '11–50 people', evidence: [li('Company size: 11–50 employees')] },
  { id: 'industry', group: 'Company', label: 'LinkedIn industry', value: 'Software Development', evidence: [li('Industry: Software Development')] },
  { id: 'features', group: 'Product', label: 'Main features', value: 'Visit scheduling, photo proof of work, compliance reminders', evidence: [web('/features', 'Schedule visits, collect photo proof and never miss a compliance date.')] },
  { id: 'pricing', group: 'Product', label: 'Pricing', value: 'From £49 per month, per site', evidence: [web('/pricing', 'From £49 per month, per site.')] },
  { id: 'integrations', group: 'Product', label: 'Works with', value: 'Xero, Google Calendar', evidence: [web('/integrations', 'Fieldnote integrates with Xero and Google Calendar.')] },
  { id: 'proof', group: 'Product', label: 'Customer proof', value: '“Cut missed visits by 38% in one quarter.”', evidence: [web('/customers', 'Cut missed visits by 38% in one quarter.')] },
  { id: 'founded', group: 'Presence', label: 'Founded', value: '2019', evidence: [li('Founded: 2019')] },
  { id: 'specialties', group: 'Presence', label: 'Specialties', value: 'Preventive maintenance, property compliance', evidence: [li('Specialties: preventive maintenance, property compliance')] },
];

export const CONFLICTS: Conflict[] = [
  { id: 'serves', label: 'Who do you mainly serve?', why: 'This shapes who Agentory looks for, so it matters most.', allowBoth: true, options: [
    { value: 'Property managers', evidence: web('/', 'Built for property managers with more buildings than hours.') },
    { value: 'Facilities teams in schools', evidence: li('We help facilities teams in schools stay on top of maintenance.') },
  ] },
  { id: 'hq', label: 'Where is your headquarters?', why: 'Used for time zones and local references in messages.', options: [
    { value: 'Leeds, UK', evidence: web('/contact', 'Visit us: Wellington Street, Leeds.') },
    { value: 'Manchester, UK', evidence: li('Headquarters: Manchester, England') },
  ] },
];

const on = (...v: string[]) => v.map((value) => ({ value, on: true }));
const off = (...v: string[]) => v.map((value) => ({ value, on: false }));
export const TOPICS: Topic[] = [
  { id: 'goals', nav: 'Goal', required: true, title: 'What should Agentory help with first?', helper: 'This sets the first piece of work your team suggests.', basis: 'Your website’s main button is “Book a demo”.',
    groups: [{ id: 'goal', label: 'First goal', single: true, items: [...on('Find qualified leads'), ...off('Draft outreach', 'Create content', 'Watch the market')] }] },
  { id: 'customers', nav: 'Customers', required: true, title: 'Who is a good customer?', helper: 'Agentory looks for companies and people like these.', basis: 'Your homepage, features page and one customer story.',
    groups: [
      { id: 'industries', label: 'Industries', items: [...on('Property management', 'Housing associations'), ...off('Student accommodation', 'Private schools')] },
      { id: 'buyers', label: 'People to reach', items: [...on('Head of Property', 'Operations Director'), ...off('Compliance Manager', 'Facilities Manager')] },
      { id: 'size', label: 'Company size', items: [...on('51–200 people', '201–500 people'), ...off('11–50 people')] },
      { id: 'where', label: 'Where', items: on('United Kingdom') },
    ] },
  { id: 'signals', nav: 'Signals', required: true, title: 'What tells you they may be ready to buy?', helper: 'Agentory watches for these and shows the evidence when it finds one.', basis: 'The problems your website says you solve.',
    groups: [
      { id: 'events', label: 'Events', items: [...on('Took on a new property portfolio', 'New Head of Property or Operations'), ...off('Failed a safety inspection', 'Opened a new region')] },
      { id: 'jobs', label: 'Job adverts to watch', items: [...on('Maintenance coordinator', 'Compliance manager'), ...off('Property administrator')] },
    ] },
  { id: 'exclusions', nav: 'Exclusions', required: true, title: 'Who should we leave out?', helper: 'Anything here is never suggested as a lead.', basis: 'Inferred from who your website speaks to. Nothing on it says this directly.',
    groups: [
      { id: 'types', label: 'Types of company', items: [...on('Other maintenance software companies', 'Solo landlords'), ...off('Recruitment agencies', 'Construction firms')] },
      { id: 'names', label: 'Named companies', items: [] },
    ] },
];

export const QUESTIONS: Question[] = [
  { id: 'best', label: 'Name two or three of your best customers', why: 'Real examples improve matching more than any description.', placeholder: 'For example, companies you would like ten more of' },
  { id: 'why', label: 'Why do customers pick you over the alternative?', why: 'Your website lists features but does not compare you with anyone.', placeholder: 'One sentence is enough' },
];
export const GAP_QUESTIONS: Question[] = [
  { id: 'size', label: 'How many people work at your company?', why: 'We could not read this.', placeholder: 'For example, 11–50', missingFrom: 'linkedin' },
  { id: 'product', label: 'What are the main things your product does?', why: 'We could not read your website.', placeholder: 'For example, schedules visits and collects proof of work', missingFrom: 'website' },
];

export type ScenarioId = 'full' | 'linkedin_failed' | 'website_failed' | 'thin' | 'wrong_company' | 'both_failed' | 'no_credits';
export const SCENARIOS: { id: ScenarioId; label: string }[] = [
  { id: 'full', label: 'Both sources read' }, { id: 'linkedin_failed', label: 'LinkedIn fails' }, { id: 'website_failed', label: 'Website fails' },
  { id: 'thin', label: 'Thin website' }, { id: 'wrong_company', label: 'LinkedIn is another company' }, { id: 'both_failed', label: 'Both fail' }, { id: 'no_credits', label: 'No credits' },
];
/** Which sources gave something usable in this scenario. */
export function readable(s: ScenarioId, hasLinkedIn: boolean): SourceKind[] {
  if (s === 'both_failed') return [];
  const out: SourceKind[] = s === 'website_failed' ? [] : ['website'];
  if (hasLinkedIn && s !== 'linkedin_failed') out.push('linkedin');
  return out;
}
/** Facts keep only evidence from sources that were read; a fact with none left is not a fact. */
export function factsFor(s: ScenarioId, sources: SourceKind[]): Fact[] {
  // Nothing to disagree with when one source was read: its value is then an ordinary fact.
  const single: Fact[] = sources.length === 1 || s === 'thin' ? CONFLICTS.filter((c) => !conflictsFor(s, sources).includes(c)).map((c) => ({
    id: c.id, group: 'Company', label: c.id === 'hq' ? 'Headquarters' : 'Who you serve', value: '', evidence: c.options.map((o) => o.evidence),
  })) : [];
  return [...FACTS, ...single].map((f) => ({ ...f, evidence: f.evidence.filter((e) => sources.includes(e.source) && !(s === 'thin' && e.source === 'website' && !/example\/$/.test(e.page))) }))
    .filter((f) => f.evidence.length > 0)
    .map((f) => ({ ...f, value: f.value || (CONFLICTS.find((c) => c.id === f.id)?.options.find((o) => o.evidence === f.evidence[0])?.value ?? '') }));
}
export function conflictsFor(s: ScenarioId, sources: SourceKind[]): Conflict[] {
  return sources.length === 2 ? CONFLICTS.filter((c) => s !== 'thin' || c.id === 'serves') : [];
}

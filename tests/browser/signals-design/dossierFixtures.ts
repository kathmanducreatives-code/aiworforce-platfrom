// SIGNALS DESIGN HARNESS ONLY · the dossier's test signals. FICTIONAL companies on .example domains, shaped
// exactly like stored rows. LISA's fit findings are produced by her REAL assess() from the fictional facts, and
// the ATLAS answers have lead-pipeline's real response shape. Nothing here is market evidence; nothing is sent.
import { normalizeSignalEventRow } from '@/lib/signalEventProjection';
import type { FeedSignal } from '@/lib/signalFeedModel';
import simulation from '@/lib/__fixtures__/strategyDiscoverySimulation.json';
import { assess } from '../../../supabase/functions/_shared/lisa/assessment';

const uid = (n: number) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`;
type Ev = { url: string; domain: string; source_type: string; excerpt: string; attributes?: Record<string, unknown> };
type Fact = [field: string, value: string | number, excerpt: string, extra?: Record<string, unknown>];
interface Spec {
  n: number; type: string; company: string; title: string; description?: string; occurred: string | null; observed: string; level: string; independent: number; confidence: string;
  band: string; score: number; reasons: string[]; matters?: string; now?: string; suggested?: string; evidence: Ev[]; facts?: Fact[]; facility?: string; subject?: string; status?: string;
}
const TARGET = { size: { min: 10, max: 500 }, geographies: ['United States'], facility_types: null };
function build(o: Spec): FeedSignal {
  const url = o.evidence[0].url;
  const facts = o.facts && { source_url: url, source_domain: o.evidence[0].domain, source_class: 'official_announcement', read_at: o.observed,
    facts: o.facts.map(([field, value, excerpt, extra]) => ({ field, value, unit: null, scope: null, qualifier: 'exact', precision: null, what: null, entity: null, excerpt, source_url: url, ...extra })) };
  const verification = { level: o.level, independent_sources: o.independent, contradictions: [] };
  const assessment = o.subject === 'competitor' ? undefined : assess({
    company: o.company, verification: verification as never, facts: (facts ?? null) as never, facility: (o.facility ?? null) as never, target: TARGET as never,
    timing: { status: 'no_window', window: null, announced_on: o.occurred, date_precision: null, date_source: null, planned_milestones: [], explanation: '' } as never,
  });
  return normalizeSignalEventRow({
    id: uid(o.n), workspace_id: '00000000-0000-4000-8000-0000000000ws', signal_type: o.type, signal_category: 'growth', origin: 'lisa_monitor', subject_type: o.subject ?? 'company',
    subject_key: o.evidence[0].domain, occurred_at: o.occurred ? `${o.occurred}T00:00:00Z` : null, occurred_at_basis: o.occurred ? 'source_reported' : 'unknown', observed_at: o.observed,
    verification_status: o.status ?? 'provider_verified', confidence: o.confidence, provider: 'firecrawl', source_url: url, legacy_signal_id: null, lifecycle_status: 'active',
    normalized_value: { lisa: { company: { name: o.company }, title: o.title, description: o.description ?? null, event_date: o.occurred, verification, evidence: o.evidence, facts, assessment,
      relevance: { band: o.band, score: o.score, reasons: o.reasons, why_it_matters: o.matters, why_now: o.now, suggested_action: o.suggested } } },
  } as never);
}
const ev = (domain: string, path: string, source_type: string, excerpt: string, attributes?: Record<string, unknown>): Ev => ({ url: `https://${domain}/${path}`, domain, source_type, excerpt: excerpt.slice(0, 400), ...(attributes ? { attributes } : {}) });
/** LISA stores a goal as its first 60 characters (lisa/relevance.ts), a title at 200 and a description at 600. */
const GOAL = 'Win multi-site manufacturers in the Midwest that are adding a second or third facility in 2027';

export const DOSSIER_SIGNALS: FeedSignal[] = [
  // 11–14: what stored web text really looks like. Page Markdown, share links cut at 400 characters, a title the
  // search provider shortened, a snippet of fragments, a goal cut at 60 characters, and a record with almost nothing.
  build({ n: 11, type: 'geographic_expansion', company: 'Ardent Valve & Fittings', occurred: '2026-12-17', observed: '2026-12-18T07:45:00Z', confidence: 'high', level: 'corroborated', independent: 1, band: 'high', score: 86,
    title: 'Ardent Valve & Fittings opens a 180,000-square-foot plant in Fort Wayne to bring ...',
    description: 'FORT WAYNE, Ind., Dec. 17, 2026 /WireExample/ -- Ardent Valve &amp; Fittings has opened a 180,000-square-foot plant in Fort Wayne, Indiana. The site brings casting, machining and assembly together for the first time and will supply water utilities in eleven states. The company expects to hire **210 people** by the end of 2027, starting with maintenance and quality roles. Its original plant in Toledo stays open. Production of the first valves begins in February. ... of the largest industrial investments in the county this year, according to'.slice(0, 600),
    reasons: ['Matches your target industry: Manufacturing (+30)', 'In your target geography: United States (+20)', `Relates to your goal: ${GOAL.slice(0, 60)} (+15)`, 'Happened in the last two weeks (+12)', 'Corroborated by an independent source (+9)'],
    matters: `Relevant because it is in Manufacturing, an industry you sell to, and it is in United States, where you sell, and it relates to your goal "${GOAL.slice(0, 60)}".`, now: 'The plant opened this month and hiring runs through 2027.', suggested: 'Qualify Ardent, then look at who runs operations across Toledo and Fort Wayne.',
    facility: 'plant', facts: [['publication_date', '2026-12-17', 'Dec. 17, 2026'], ['facility_city', 'Fort Wayne', 'plant in Fort Wayne, Indiana'], ['facility_region', 'Indiana', 'plant in Fort Wayne, Indiana'], ['facility_country', 'United States', 'Fort Wayne, Indiana, United States'], ['investment', 64000000, 'a $64 million investment', { unit: 'USD' }], ['planned_jobs', 210, 'expects to hire 210 people', { qualifier: 'approximate' }], ['employee_count', 460, 'employs about 460 people', { scope: 'company', qualifier: 'approximate' }]],
    evidence: [ev('ardent-valve.example', 'newsroom/2026/12/fort-wayne-plant-opening', 'press_release', '# Ardent Valve & Fittings opens a 180,000-square-foot plant in Fort Wayne to bring casting in-house\n\nDecember 17, 2026\n\nThe **$64 million investment** brings _casting, machining and assembly_ under one roof for the first time. [Share on Facebook](https://www.facebook.com/sharer/sharer.php?u=https%3A%2F%2Fardent-valve.example%2Fnewsroom) [Share on LinkedIn](https://www.linkedin.com/shareArticle?mini=true&url=https%3A%2F%2Fardent-valve.example%2Fnewsroom%2F2026'),
      ev('summit-ledger.example', 'business/ardent-valve-fort-wayne', 'news', 'Dec 18, 2026 | Updated: Dec 18, 2026 9:12 AM\n\nArdent Valve &amp; Fittings, which employs about 460 people, will keep its Toledo plant open. ## Related stories ### Subscribe to our [newsletter](https://summit-ledger.example/newslet')] }),
  build({ n: 12, type: 'recent_funding', company: 'Lumen Ridge Energy', occurred: '2026-12-16', observed: '2026-12-16T19:05:00Z', confidence: 'medium', level: 'self_reported', independent: 0, band: 'medium', score: 57,
    title: 'Lumen Ridge Energy Closes $38M Series B Led By ...', description: '... the round, which was oversubscribed, brings total funding to ...', reasons: ['In your target geography: United States (+20)', 'Funding round in the last 60 days (+10)'],
    matters: 'Relevant because it is in United States, where you sell.', evidence: [ev('lumenridge.example', 'blog/series-b', 'company_site', '**Lumen Ridge Energy** closes $38M Series B', { amount_m: 38, currency: 'USD', round: 'series_b' })] }),
  build({ n: 13, type: 'new_revenue_leader', company: 'Pell & Rowe Distribution', occurred: '2026-12-14', observed: '2026-12-15T12:30:00Z', confidence: 'high', level: 'corroborated', independent: 1, band: 'medium', score: 64,
    title: 'Pell &amp; Rowe Distribution names a chief revenue officer | Freight Ledger', description: 'Pell &amp; Rowe Distribution named a chief revenue officer on Monday, a new role at the company. The appointment follows the opening of its third warehouse.',
    reasons: ['Matches your target industry: Distribution (+30)', 'New revenue leader (+14)'], matters: 'Relevant because it is in Distribution, an industry you sell to.', now: 'New revenue leaders often review their tools in the first quarter.', suggested: 'Confirm the role, then qualify the company.',
    evidence: [ev('freightledger.example', 'people/pell-rowe-cro', 'news', '* Pell &amp; Rowe Distribution named a **chief revenue officer** on Monday.\n* The role is new.', { role: 'cro', change: 'appointment' }), ev('pell-rowe.example', 'news', 'company_site', '![Team photo](https://pell-rowe.example/team.jpg) We are pleased to welcome our first chief revenue officer.')] }),
  build({ n: 14, type: 'sales_hiring', company: 'Osprey Tool Works', occurred: null, observed: '2026-12-19T06:15:00Z', confidence: 'medium', level: 'single_source', independent: 0, band: 'low', score: 34,
    title: 'Regional Sales Manager', reasons: ['Matches your target industry: Manufacturing (+30)'], evidence: [ev('jobs-board.example', 'osprey/regional-sales-manager', 'job_board', '', { job_title: 'Regional Sales Manager', count: 2, location: 'Tulsa, Oklahoma' })] }),
  build({ n: 1, type: 'geographic_expansion', company: 'Kestrel Fabrication', title: 'Kestrel Fabrication opens a second manufacturing plant in Dayton, Ohio', occurred: '2026-12-11', observed: '2026-12-12T09:00:00Z',
    description: 'Kestrel Fabrication opened a second manufacturing plant in Dayton, Ohio, adding a production line and about 150 jobs over two years.', level: 'corroborated', independent: 2, confidence: 'high', band: 'high', score: 82,
    reasons: ['Matches your target industry: Manufacturing (+30)', 'In your target geography: United States (+20)', 'Relates to your goal: win multi-site manufacturers (+15)', 'Happened in the last two weeks (+12)', 'Corroborated by 2 independent sources (+5)'],
    matters: 'A second plant means new operations staff, new suppliers and a second site to coordinate. That is the point where manufacturers like yours usually review how they work.', now: 'The plant opened two weeks ago and hiring is still under way.',
    suggested: 'Qualify Kestrel, then research operations leadership at the Dayton site.', facility: 'plant',
    facts: [['publication_date', '2026-12-11', 'December 11, 2026'], ['facility_city', 'Dayton', 'its new manufacturing plant in Dayton, Ohio'], ['facility_region', 'Ohio', 'its new manufacturing plant in Dayton, Ohio'], ['facility_country', 'United States', 'Dayton, Ohio, United States'], ['planned_jobs', 150, 'adds 150 jobs over two years', { qualifier: 'approximate' }], ['investment', 22000000, 'a $22 million investment', { unit: 'USD' }], ['industry', 'Metal fabrication', 'a metal fabrication company']],
    evidence: [ev('kestrel-fab.example', 'news/dayton', 'company_site', 'Kestrel Fabrication today opened its new manufacturing plant in Dayton, Ohio, adding a second production line. The $22 million investment brings laser cutting, forming and finishing under one roof, and lets the company serve customers across the Midwest from two sites. Hiring for production, maintenance and logistics roles is under way and will continue through next year.'),
      ev('daytondaily.example', 'business/kestrel-plant', 'news', 'Local officials said the site adds 150 jobs over two years.'), ev('trade-weekly.example', 'kestrel', 'news', 'A second production line shortens lead times for Midwest customers.'), ev('wire-copy.example', 'kestrel-dayton', 'syndicated', 'Kestrel Fabrication today opened its new manufacturing plant in Dayton, Ohio.')] }),
  build({ n: 2, type: 'market_expansion', company: 'Halvorsen Precision Components & Assembly Group', occurred: '2026-12-04', observed: '2026-12-05T14:20:00Z', confidence: 'high', level: 'corroborated', independent: 2, band: 'medium', score: 58,
    title: 'Halvorsen Precision Components & Assembly Group to consolidate three regional machining, assembly and finishing sites into a single 240,000-square-foot advanced manufacturing campus near Greenville, South Carolina, by the third quarter of 2027',
    description: 'The company will move three sites into one campus near Greenville, South Carolina.', reasons: ['Matches your target industry: Manufacturing (+30)', 'In your target geography: United States (+20)'], matters: 'A site consolidation usually replaces systems that three separate sites ran on their own.',
    facility: 'plant', facts: [['facility_country', 'United States', 'Greenville, South Carolina, United States'], ['employee_count', 340, 'approximately 340 employees company-wide', { scope: 'company', qualifier: 'approximate' }], ['planned_milestone', '2027-Q3', 'by the third quarter of 2027', { what: 'operational' }]],
    evidence: [ev('halvorsen-precision.example', 'press/greenville-campus', 'press_release', 'Halvorsen will consolidate three regional sites into a single campus near Greenville.'), ev('upstate-business.example', 'halvorsen', 'news', 'The campus is expected to be operational by the third quarter of 2027.'), ev('carolina-industry.example', 'halvorsen', 'news', 'The campus replaces three sites.')] }),
  build({ n: 3, type: 'geographic_expansion', company: 'Tessera Global Industries', title: 'Tessera Global Industries breaks ground on a components plant in Columbus, Ohio', occurred: '2026-12-15', observed: '2026-12-16T08:00:00Z', confidence: 'high', level: 'corroborated', independent: 2, band: 'high', score: 88,
    description: 'Tessera broke ground on a components plant in Columbus, Ohio.', reasons: ['Matches your target industry: Manufacturing (+30)', 'In your target geography: United States (+20)', 'Happened in the last two weeks (+12)'], matters: 'A large new plant in one of your target states.', facility: 'plant',
    facts: [['facility_country', 'United States', 'Columbus, Ohio, United States'], ['employee_count', 88000, 'more than 88,000 employees worldwide', { scope: 'global', qualifier: 'at_least' }]],
    evidence: [ev('tessera-global.example', 'news/columbus', 'company_site', 'Tessera, with more than 88,000 employees worldwide, broke ground in Columbus, Ohio.'), ev('columbus-ledger.example', 'tessera', 'news', 'Tessera broke ground on the site on Tuesday.'), ev('ohio-trade.example', 'tessera', 'news', 'Construction starts this month.')] }),
  build({ n: 4, type: 'sales_hiring', company: 'Brightline Logistics', title: 'Brightline Logistics is hiring four Account Executives for its Midwest region', occurred: '2026-12-09', observed: '2026-12-10T14:20:00Z', confidence: 'high', level: 'corroborated', independent: 2, band: 'high', score: 76,
    reasons: ['Matches your target industry: Distribution (+30)', 'In your target geography: United States (+20)', 'Hiring for a role you sell to (+14)'], matters: 'Four new sales hires in one region points to a growth push.', suggested: 'Verify the company’s headcount before outreach.',
    evidence: [ev('brightline-logistics.example', 'careers/ae-midwest', 'job_posting', 'Account Executive, Midwest. Four open positions, Chicago or Indianapolis.'), ev('freight-news.example', 'brightline-midwest', 'news', 'Brightline is building a Midwest sales team.'), ev('midwest-commerce.example', 'brightline', 'news', 'The carrier is adding four sales roles.')] }),
  build({ n: 5, type: 'sales_hiring', company: 'Cascade Metalworks', title: 'Cascade Metalworks appoints its first Head of Business Development', occurred: '2026-12-02', observed: '2026-12-03T09:30:00Z', confidence: 'high', level: 'corroborated', independent: 2, band: 'medium', score: 63,
    description: 'Cascade Metalworks appointed a Head of Business Development to build its first outbound team.', reasons: ['Matches your target industry: Manufacturing (+30)', 'New revenue leader (+14)'], matters: 'New sales leaders often choose their tools in the first 90 days.', suggested: 'Confirm the contact’s role, then add the company to ORION’s brief.',
    evidence: [ev('cascade-metal.example', 'news/bd', 'company_site', 'We are building our first outbound team.'), ev('metal-trade.example', 'cascade', 'news', 'Cascade named a Head of Business Development this week.'), ev('portland-business.example', 'cascade', 'news', 'The appointment is effective immediately.')] }),
  build({ n: 6, type: 'recent_funding', company: 'Halden Robotics', title: 'Halden Robotics raises a $22M Series B to expand production', occurred: '2026-12-01', observed: '2026-12-02T11:40:00Z', confidence: 'high', level: 'corroborated', independent: 2, band: 'medium', score: 61,
    description: 'Halden Robotics raised a $22 million Series B to fund a second assembly line.', reasons: ['Matches your target industry: Manufacturing (+30)', 'Funding round in the last 60 days (+10)'], matters: 'New funding for production capacity.', suggested: 'Ask ATLAS whether Halden fits your size band.',
    evidence: [ev('halden-robotics.example', 'press/series-b', 'company_site', 'Halden Robotics today announced a $22 million Series B.'), ev('venturewire.example', 'halden', 'news', 'The round will fund a second assembly line.'), ev('robotics-weekly.example', 'halden', 'news', 'Halden plans to double output.')] }),
  build({ n: 7, type: 'new_revenue_leader', company: 'Meridian Supply Co.', title: 'Meridian Supply Co. appoints a new VP of Sales', occurred: '2026-12-08', observed: '2026-12-09T16:00:00Z', confidence: 'high', level: 'corroborated', independent: 2, band: 'medium', score: 54,
    description: 'Meridian Supply Co. appointed a new Vice President of Sales.', reasons: ['Matches your target industry: Distribution (+30)', 'New revenue leader (+12)'], matters: 'New sales leaders often review tooling early.',
    evidence: [ev('meridian-supply.example', 'news/vp-sales', 'company_site', 'Meridian welcomes a new Vice President of Sales.'), ev('supply-daily.example', 'meridian', 'news', 'Meridian named a new sales chief on Tuesday.'), ev('trade-moves.example', 'meridian', 'news', 'The appointment takes effect in January.')] }),
  build({ n: 8, type: 'geographic_expansion', company: 'Corvane Plastics', title: 'Corvane Plastics leases a distribution hub outside Reno, Nevada', occurred: '2026-12-13', observed: '2026-12-14T10:00:00Z', confidence: 'high', level: 'corroborated', independent: 2, band: 'high', score: 74,
    description: 'Corvane leased a distribution hub outside Reno.', reasons: ['Matches your target industry: Manufacturing (+30)', 'In your target geography: United States (+20)'], matters: 'A new hub in your target geography.',
    evidence: [ev('corvane-plastics.example', 'news/reno', 'company_site', 'Corvane has leased a distribution hub outside Reno, Nevada.'), ev('nevada-logistics.example', 'corvane', 'news', 'The lease covers 90,000 square feet.'), ev('reno-business.example', 'corvane', 'news', 'Corvane will move in this spring.')] }),
  build({ n: 9, type: 'market_expansion', company: 'Northpeak Packaging', title: 'Northpeak Packaging may be entering the Texas market', occurred: null, observed: '2026-12-15T10:10:00Z', confidence: 'low', level: 'unverified', independent: 0, band: 'low', score: 31, status: 'unverified', reasons: ['Matches your target industry: Manufacturing (+30)'],
    evidence: [ev('forum-industry.example', 't/northpeak', 'forum', 'Heard Northpeak is scouting a site near Austin.')] }),
  build({ n: 10, type: 'product_launch', company: 'Orchard Systems', subject: 'competitor', title: 'Orchard Systems launches a usage-based pricing tier for mid-market teams', occurred: '2026-12-10', observed: '2026-12-11T08:05:00Z', confidence: 'medium', level: 'self_reported', independent: 0, band: 'medium', score: 58,
    reasons: ['Named competitor in your Company Brain (+25)', 'Pricing change in your category (+18)'], matters: 'A competitor moved to usage-based pricing in your segment.', suggested: 'Review your pricing page against Orchard Flex.',
    evidence: [ev('orchard-systems.example', 'blog/pricing', 'company_site', 'Today we are introducing Orchard Flex, priced per active seat.')] }),
];
export const DOSSIER_REVIEWS: Record<string, string> = { [uid(2)]: 'saved', [uid(5)]: 'reviewed', [uid(10)]: 'ignored' };
export const DOSSIER_BRAIN = { company_name: 'Northwind (preview)', target_customer: { industries: ['Manufacturing', 'Distribution'], geography: ['United States'], company_size: { min: 10, max: 500, label: '' }, disqualifiers: { industries: ['Consumer retail', 'Cryptocurrency'], company_types: ['Staffing agencies'] }, must_have: ['More than one site'] },
  buyer_personas: ['VP Operations', 'Head of Sales'], pain_points: ['Coordinating several sites'], triggers: ['New facility', 'New revenue leader', 'Hiring sales roles'], goals: { gtm: GOAL } };

const chk = (dimension: string, result: string, reason: string, url?: string) => ({ criterion_id: `brain:${dimension}`, dimension, result, reason, actor: 'apify_linkedin_company_details', evidence: [{ evidence_id: `ev_${dimension}`, url: url ?? null }] });
const PASS = (c: string) => [chk('company_size', 'pass', 'company record states 120 employees, inside 10–500'), chk('headquarters', 'pass', 'headquarters in the United States'), chk('industry', 'pass', 'metal fabrication is in the manufacturing family'), chk('excluded_company_types', 'pass', 'no excluded industry or company type found'), chk('business_model', 'pass', 'sells to other businesses', `https://${c}/`)];
const lead = (n: number, qualification: string, checks: unknown[], gaps: string[], contact?: string) => ({ id: `lead-${n}`, signal_id: null, updated_at: '2026-12-20T10:00:00Z', raw: { agentory_pipeline: { provenance: { source_signal_id: uid(n) }, statuses: { qualification }, qualification: { checks, gaps, disproven: [] }, ...(contact ? { contact_verification: { status: contact } } : {}) } } });
/** What `lead_candidates` holds: a pending company and a qualified one. A rejected company is never saved. */
export const DOSSIER_LEADS = [
  lead(4, 'pending', [chk('headquarters', 'pass', 'headquarters in Chicago, United States'), chk('industry', 'pass', 'freight and logistics is in the distribution family'), chk('company_size', 'unknown', 'no company record states a headcount')], ['company_size']),
  lead(5, 'eligible', PASS('cascade-metal.example'), [], 'requires_role_verification'),
];

// ── lead-pipeline, offline ──
type Answer = { status: number; body: Record<string, unknown> };
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
const route = (label: string, dimension: string, by: string | null) => ({ criterionId: `brain:${dimension}`, label, necessity: 'required', dimension, needs: [dimension], route: by ? 'checked' : 'not_checkable', checkedBy: by ? [by] : [], explanation: '' });
const REC = 'apify.linkedin_company_record';
const ROUTES = [route('Employees: 10–500', 'company_size', REC), route('Headquarters: United States', 'geography', REC), route('Industry: Manufacturing or Distribution', 'industry', REC), route('Business model: B2B', 'business_model', 'apify.website_business_model')];
const EST = { leadoceanRecords: 0, apifyUsd: 0.0214 };
function planFor(n: number, mode: string, reviewOnly: boolean): Answer {
  const blocked = n === 6 && !reviewOnly;
  const a = clone(blocked ? simulation.blockedPlan : simulation.plan) as unknown as Answer;
  const p = a.body.plan as Record<string, unknown>;
  Object.assign(p, { requirementRoutes: n === 6 ? [...ROUTES, route('Runs more than one site', 'custom', null)] : ROUTES,
    rationale: blocked ? [] : ['Apify’s company record proves identity, headquarters and size for this one company', 'LeadOcean: disabled in this workspace', 'Apollo: disabled until its access is validated'],
    questions: blocked ? ['“Runs more than one site” is required, and no approved tool can prove it. Run it as review-only, make it a preference, or cancel.'] : [],
    blockedReason: blocked ? 'No strategy can satisfy the request: Apify cannot establish “Runs more than one site”. LeadOcean is disabled in this workspace.' : null });
  if (!blocked) {
    Object.assign(p, { estimate: EST, steps: [
      { capability: REC, provider: 'apify', role: 'verify_company', maxItems: 1, estimate: { leadoceanRecords: 0, apifyUsd: 0.008 }, why: 'identity, headquarters, industry and declared size of this company' },
      { capability: 'apify.website_business_model', provider: 'apify', role: 'verify_company', maxItems: 3, estimate: { leadoceanRecords: 0, apifyUsd: 0.0134 }, why: 'who the company sells to, from up to 3 of its own pages' }] });
    a.body.worstCase = EST;
  }
  delete a.body.interpretation; a.body.discoveryMode = mode;
  return a;
}
const COMPANY: Record<number, [string, string]> = { 11: ['Ardent Valve & Fittings', 'ardent-valve.example'], 13: ['Pell & Rowe Distribution', 'pell-rowe.example'], 1: ['Kestrel Fabrication', 'kestrel-fab.example'], 2: ['Halvorsen Precision Components & Assembly Group', 'halvorsen-precision.example'], 6: ['Halden Robotics', 'halden-robotics.example'], 8: ['Corvane Plastics', 'corvane-plastics.example'], 4: ['Brightline Logistics', 'brightline-logistics.example'], 5: ['Cascade Metalworks', 'cascade-metal.example'] };
function runFor(n: number): Answer {
  if (n === 7) return { status: 502, body: { error: 'The provider stopped responding after the company record was bought. The spend is kept; no verdict was reached.', stage: 'execution', code: 'execution_failed' } };
  const a = clone(simulation.run) as unknown as Answer, b = a.body;
  const [name, domain] = COMPANY[n] ?? COMPANY[1], rejected = n === 8, spend = { leadoceanRecords: 0, apifyUsd: 0.0131, basis: 'estimate' };
  const q = clone((b.queue as Array<Record<string, unknown>>)[0]);
  Object.assign(q, { company: { ...(q.company as object), key: `domain:${domain}`, name, domain, linkedinUrl: null, employeeCount: 120, industry: ['Metal fabrication'], hq: { country: 'United States', region: null, city: null, source: 'apify_linkedin_company_details' } }, qualification: { checks: PASS(domain), gaps: [], disproven: [], evidence_sources: {} }, businessModel: null, signals: [], hiring: [], conflicts: [] });
  Object.assign(b, { queue: rejected ? [] : [q], review: [], excludedCount: rejected ? 1 : 0, excluded: rejected ? [{ name, domain, reasons: ['company record states 2,400 employees, outside 10–500'] }] : [], rejected: rejected ? [{ name, domain, reasons: ['company record states 2,400 employees, outside 10–500'] }] : [],
    written: rejected ? 0 : 1, providerSummary: null, mergedCompanies: [], spend, workbench: null,
    outcome: { requested: 1, qualified: rejected ? 0 : 1, needsVerification: 0, rejected: rejected ? 1 : 0, spend, status: rejected ? 'no_results' : 'completed', shortfall: rejected ? 1 : 0, summary: rejected ? `${name} was ruled out by your requirements.` : `${name} qualified on every required criterion.`, nextStep: rejected ? null : 'Verify the buyer before any outreach.' } });
  return a;
}
/** Every call, for the check that opening a dossier or its qualification sends nothing. */
const calls: string[] = ((window as unknown as { __atlasCalls?: string[] }).__atlasCalls ??= []);
export async function dossierLeadPipeline(body: Record<string, unknown>): Promise<{ data: unknown; error: unknown }> {
  calls.push(String(body.action));
  await new Promise((r) => setTimeout(r, body.action === 'strategy_run' ? 1600 : 700));
  const n = Number(String(body.signal_id ?? '').slice(-2)) || 1;
  const a = body.action === 'strategy_plan' ? planFor(n, String(body.mode ?? body.discovery_mode ?? 'strict'), !!body.allow_review_only) : runFor(n);
  return a.status < 300 ? { data: a.body, error: null } : { data: null, error: Object.assign(new Error(`HTTP ${a.status}`), { context: new Response(JSON.stringify(a.body), { status: a.status }) }) };
}

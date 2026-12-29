// SIGNALS DESIGN HARNESS ONLY (development; never part of the app build). Fictional companies on
// .example domains, shaped exactly like stored rows (signal_events → normalizeSignalEventRow,
// monitoring_plans, lisa_scan_runs, lisa-monitor `status`). Nothing here is market evidence.
import { normalizeSignalEventRow } from '@/lib/signalEventProjection';
import type { FeedSignal } from '@/lib/signalFeedModel';
import type { MonitoringPlanRow } from '@/hooks/useMonitoringPlans';
import type { ProviderStatus } from '@/lib/lisaRealView';
import { DOSSIER_REVIEWS, DOSSIER_SIGNALS } from './dossierFixtures';

export interface ScanRun { run_key: string; subject_key: string; trigger: string; status: string; counts: Record<string, unknown>; credits: number; error: string | null; started_at: string; finished_at: string | null }
export interface Scene {
  id: string;
  signals: FeedSignal[];
  reviews: Record<string, string>;
  plans: MonitoringPlanRow[];
  plansAvailable: boolean | null;
  runs: ScanRun[];
  status: ProviderStatus | null;
  loading?: boolean;
  error?: string | null;
}

type Ev = { url: string; domain: string; source_type: string; excerpt: string };
function sig(id: string, o: {
  type: string; company: string; domain: string; title: string; occurred: string | null; observed: string; basis?: string;
  level?: string; confidence?: string; band?: string; score?: number; reasons?: string[]; action?: string; evidence?: Ev[];
  subject_type?: string; status?: string; provider?: string;
}): FeedSignal {
  return normalizeSignalEventRow({
    id, workspace_id: 'ws', signal_type: o.type, signal_category: 'growth', origin: 'lisa_monitor',
    subject_type: o.subject_type ?? 'company', subject_key: o.domain, occurred_at: o.occurred ? `${o.occurred}T00:00:00Z` : null,
    occurred_at_basis: o.basis ?? (o.occurred ? 'source_reported' : 'unknown'), observed_at: o.observed,
    verification_status: o.status ?? 'provider_verified', confidence: o.confidence ?? 'medium', provider: o.provider ?? 'firecrawl',
    source_url: o.evidence?.[0]?.url ?? null, legacy_signal_id: null, lifecycle_status: 'active',
    normalized_value: { lisa: {
      company: { name: o.company }, title: o.title, event_date: o.occurred,
      verification: { level: o.level ?? 'corroborated', independent_sources: o.evidence?.length ?? 0 },
      relevance: { band: o.band ?? null, score: o.score, reasons: o.reasons ?? [], recommended_action: o.action ?? null },
      evidence: o.evidence ?? [],
    } },
  } as never);
}

const KESTREL = sig('5e9a1c00-0000-4000-8000-000000000001', {
  type: 'geographic_expansion', company: 'Kestrel Fabrication', domain: 'kestrel-fab.example',
  title: 'Kestrel Fabrication opens a second manufacturing plant in Dayton, Ohio', occurred: '2026-11-03', observed: '2026-11-04T09:00:00Z',
  confidence: 'high', band: 'high', score: 82,
  reasons: ['Matches your target industry: Manufacturing (+30)', 'In your target geography: United States (+20)', 'Company size in range: 120 employees (+15)', 'Recent: 17 days old (+12)', 'Corroborated by 2 independent sources (+5)'],
  action: 'Ask ATLAS to research operations leadership at the Dayton site.',
  evidence: [
    { url: 'https://kestrel-fab.example/news/dayton', domain: 'kestrel-fab.example', source_type: 'company_site', excerpt: 'Kestrel Fabrication opens its new manufacturing plant in Dayton, Ohio, adding a second production line.' },
    { url: 'https://daytondaily.example/kestrel', domain: 'daytondaily.example', source_type: 'news', excerpt: 'Local officials said the site adds 150 jobs over two years.' },
    { url: 'https://trade-weekly.example/kestrel', domain: 'trade-weekly.example', source_type: 'news', excerpt: 'A second production line shortens lead times for Midwest customers.' },
  ],
});
const BRIGHTLINE = sig('sig-brightline', {
  type: 'sales_hiring', company: 'Brightline Logistics', domain: 'brightline-logistics.example',
  title: 'Brightline Logistics is hiring 4 Account Executives for its Midwest region', occurred: '2026-11-12', observed: '2026-11-13T14:20:00Z',
  confidence: 'high', band: 'high', score: 76,
  reasons: ['Matches your target industry: Distribution (+30)', 'In your target geography: United States (+20)', 'Hiring for a role you sell to (+14)'],
  action: 'Include in ORION’s weekly brief as a growth account.',
  evidence: [
    { url: 'https://jobs.brightline-logistics.example/ae-midwest', domain: 'jobs.brightline-logistics.example', source_type: 'job_posting', excerpt: 'Account Executive, Midwest — four open positions, Chicago or Indianapolis.' },
    { url: 'https://hiringboard.example/brightline', domain: 'hiringboard.example', source_type: 'job_board', excerpt: 'Brightline Logistics: 4 sales openings posted this month.' },
  ],
});
const ORCHARD = sig('sig-orchard', {
  type: 'product_launch', company: 'Orchard Systems', domain: 'orchard-systems.example', subject_type: 'competitor',
  title: 'Orchard Systems launches a usage-based pricing tier for mid-market teams', occurred: '2026-11-18', observed: '2026-11-19T08:05:00Z',
  confidence: 'medium', band: 'medium', score: 58,
  reasons: ['Named competitor in your Company Brain (+25)', 'Pricing change in your category (+18)'],
  action: 'Ask LYRA to draft a comparison note for the sales team.',
  evidence: [{ url: 'https://orchard-systems.example/blog/pricing', domain: 'orchard-systems.example', source_type: 'company_site', excerpt: 'Today we are introducing Orchard Flex, priced per active seat.' }],
  level: 'self_reported',
});
const HALDEN = sig('sig-halden', {
  type: 'recent_funding', company: 'Halden Robotics', domain: 'halden-robotics.example',
  title: 'Halden Robotics raises a $22M Series B to expand production', occurred: '2026-10-28', observed: '2026-11-02T11:40:00Z',
  confidence: 'high', band: 'medium', score: 61,
  reasons: ['Matches your target industry: Manufacturing (+30)', 'Funding round in the last 60 days (+10)'],
  action: 'Ask ATLAS to check whether Halden fits your ICP size band.',
  evidence: [
    { url: 'https://halden-robotics.example/press/series-b', domain: 'halden-robotics.example', source_type: 'company_site', excerpt: 'Halden Robotics today announced a $22 million Series B.' },
    { url: 'https://venturewire.example/halden', domain: 'venturewire.example', source_type: 'news', excerpt: 'The round will fund a second assembly line.' },
  ],
});
const MERIDIAN = sig('sig-meridian', {
  type: 'new_revenue_leader', company: 'Meridian Supply Co.', domain: 'meridian-supply.example',
  title: 'Meridian Supply Co. appoints a new VP of Sales', occurred: '2026-11-09', observed: '2026-11-10T16:00:00Z',
  confidence: 'medium', band: 'medium', score: 54,
  reasons: ['Matches your target industry: Distribution (+30)', 'New revenue leader (+12)'],
  action: 'Include in ORION’s brief: new sales leaders often review tooling in their first 90 days.',
  evidence: [{ url: 'https://meridian-supply.example/news/vp-sales', domain: 'meridian-supply.example', source_type: 'company_site', excerpt: 'Meridian welcomes Dana Ortiz as Vice President of Sales.' }],
  level: 'self_reported',
});
const NORTHPEAK = sig('sig-northpeak', {
  type: 'market_expansion', company: 'Northpeak Packaging', domain: 'northpeak-pack.example',
  title: 'Northpeak Packaging may be entering the Texas market', occurred: null, observed: '2026-11-15T10:10:00Z',
  level: 'single_source', confidence: 'low', band: 'low', score: 31, status: 'unverified',
  reasons: ['Matches your target industry: Manufacturing (+30)'],
  evidence: [{ url: 'https://forum-industry.example/t/northpeak', domain: 'forum-industry.example', source_type: 'forum', excerpt: 'Heard Northpeak is scouting a site near Austin.' }],
});
const VANTA = sig('sig-vanta', {
  type: 'new_integration', company: 'Vantage Freight', domain: 'vantage-freight.example',
  title: 'Vantage Freight adds a Salesforce integration to its customer portal', occurred: '2026-11-06', observed: '2026-11-08T13:00:00Z',
  confidence: 'medium', band: 'low', score: 38,
  reasons: ['Matches your target industry: Distribution (+30)'],
  evidence: [{ url: 'https://vantage-freight.example/changelog', domain: 'vantage-freight.example', source_type: 'company_site', excerpt: 'Portal now syncs shipments to Salesforce.' }],
  level: 'self_reported',
});
const CASCADE = sig('sig-cascade', {
  type: 'sales_hiring', company: 'Cascade Metalworks', domain: 'cascade-metal.example',
  title: 'Cascade Metalworks is hiring a Head of Business Development', occurred: '2026-11-14', observed: '2026-11-16T09:30:00Z',
  confidence: 'high', band: 'medium', score: 63,
  reasons: ['Matches your target industry: Manufacturing (+30)', 'Hiring for a role you sell to (+14)'],
  action: 'Ask ATLAS to qualify Cascade against your ICP.',
  evidence: [
    { url: 'https://cascade-metal.example/careers/bd', domain: 'cascade-metal.example', source_type: 'job_posting', excerpt: 'Head of Business Development — build our first outbound team.' },
    { url: 'https://hiringboard.example/cascade', domain: 'hiringboard.example', source_type: 'job_board', excerpt: 'Cascade Metalworks — Head of BD, Portland OR.' },
  ],
});

// The explicit-instruction scope pilot-chat stores in target.scope (monitoringPlan.ts; lisa-monitor
// run_plan refuses a draft without it). Synthetic values, current contract version.
const instructions = (o: Record<string, unknown> = {}) => ({
  instructions_version: 'lisa-instructions-2', category_basis: 'brain', window_days: 90, facility_types: null, ...o,
});
const at = (d: string) => `${d}:00Z`;
const plan = (id: string, o: Partial<MonitoringPlanRow> & { title: string }): MonitoringPlanRow => ({
  id, kind: 'icp', status: 'draft', target: { label: o.title.replace(/^Monitor /, ''), industries: ['Manufacturing', 'Distribution'], locations: ['United States'], company_size: { min: 10, max: 200 }, scope: instructions() },
  signal_categories: ['expansion', 'hiring'], sources: ['news_web_search', 'job_postings'], frequency: 'once',
  estimated_usage: { scans_per_week: 1, max_searches_per_scan: 6, credits_per_search: 1, max_credits_per_scan: 6, max_credits_per_week: 6, max_source_reads_per_scan: 6, max_provider_usd_per_scan: 0.12, max_model_usd_per_scan: 0.03 },
  constraints: { requires_approval: true, provider_calls_before_approval: 0, respects_exclusions: ['Consumer retail', 'Cryptocurrency'], evidence_requirements: ['source_url', 'event_date'], execution: 'Nothing runs until an owner, admin or editor approves this plan and presses Run once (a single scan). It never repeats on its own.' },
  created_at: '2026-11-20T10:00:00Z', ...o,
} as MonitoringPlanRow);

const PLANS: MonitoringPlanRow[] = [
  plan('p-draft-1', { title: 'Monitor United States Manufacturing, Distribution with 10–200 employees', created_at: '2026-12-18T09:12:00Z' }),
  // Deliberately drafted before the instruction contract: shows the "cannot be approved" state.
  plan('p-draft-2', { title: 'Monitor United States Manufacturing, Distribution with 10–200 employees', created_at: '2026-12-17T15:40:00Z', signal_categories: ['expansion'],
    target: { label: 'United States Manufacturing, Distribution with 10–200 employees', industries: ['Manufacturing', 'Distribution'], locations: ['United States'], company_size: { min: 10, max: 200 } } }),
  plan('p-draft-3', { title: 'Monitor United States Manufacturing with 50–500 employees', created_at: '2026-12-16T11:02:00Z', frequency: 'weekly',
    target: { label: 'United States Manufacturing with 50–500 employees', industries: ['Manufacturing'], locations: ['United States'], company_size: { min: 50, max: 500 },
      scope: instructions({ category_basis: 'asked', facility_types: ['plant', 'distribution_center'], excluded_categories: ['funding'], max_searches: 8, max_source_reads: 6 }) },
    estimated_usage: { scans_per_week: 1, max_searches_per_scan: 8, max_credits_per_scan: 8, max_credits_per_week: 8, max_source_reads_per_scan: 6, max_provider_usd_per_scan: 0.16, max_model_usd_per_scan: 0.03 },
    constraints: { requires_approval: true, provider_calls_before_approval: 0, respects_exclusions: ['Consumer retail'], evidence_requirements: ['source_url', 'event_date'], execution: 'Nothing runs until an owner, admin or editor approves this plan. Run once tries it; Activate starts weekly monitoring, and is the only step that does.' },
  }),
  plan('p-draft-4', { title: 'Watch Orchard Systems', kind: 'company', created_at: '2026-12-15T08:30:00Z', signal_categories: ['product_launch', 'pricing', 'competitor'],
    target: { label: 'Orchard Systems', identifier: 'orchard-systems.example', scope: instructions({ category_basis: 'asked', window_days: 60 }) } }),
  plan('p-draft-bad', { title: 'Watch Consumer retail', kind: 'company', created_at: '2026-12-14T12:00:00Z', target: { label: 'Consumer retail', identifier: 'consumer retail', scope: instructions() } }),
  plan('p-approved', { title: 'Monitor Ohio Manufacturing with 10–200 employees', status: 'approved', created_at: '2026-12-10T10:00:00Z',
    target: { label: 'Ohio Manufacturing with 10–200 employees', industries: ['Manufacturing'], locations: ['Ohio'], company_size: { min: 10, max: 200 }, scope: instructions({ facility_types: ['plant'], mixed_use_policy: 'manufacturing_confirmed', mixed_use_requires_manufacturing: true }) } }),
  plan('p-active', { title: 'Monitor United States Distribution with 20–300 employees', status: 'active', frequency: 'weekly', created_at: '2026-12-01T10:00:00Z',
    estimated_usage: { scans_per_week: 1, max_searches_per_scan: 6, max_credits_per_scan: 6, max_credits_per_week: 6, max_source_reads_per_scan: 6, max_provider_usd_per_scan: 0.12, max_model_usd_per_scan: 0.03 },
    last_run_at: at('2026-12-15T06:00'), last_success_at: at('2026-12-15T06:00'), next_run_at: at('2026-12-22T06:00'), consecutive_failures: 0 }),
  plan('p-paused', { title: 'Watch Halden Robotics', kind: 'company', status: 'paused', frequency: 'weekly', created_at: '2026-11-25T10:00:00Z',
    target: { label: 'Halden Robotics', identifier: 'halden-robotics.example', scope: instructions() }, signal_categories: ['funding', 'expansion', 'hiring'],
    last_run_at: at('2026-12-08T06:00'), last_success_at: at('2026-12-08T06:00') }),
  plan('p-degraded', { title: 'Monitor Midwest Packaging with 10–100 employees', status: 'degraded', frequency: 'daily', created_at: '2026-11-22T10:00:00Z',
    estimated_usage: { scans_per_week: 7, max_searches_per_scan: 4, max_credits_per_scan: 4, max_credits_per_week: 28, max_source_reads_per_scan: 4 },
    last_run_at: at('2026-12-12T06:00'), last_failure_at: at('2026-12-12T06:00'), consecutive_failures: 3, last_error: 'provider_timeout' }),
];

const RUNS: ScanRun[] = [
  { run_key: 'r1', subject_key: 'plan:Monitor United States Distribution with 20–300 employees', trigger: 'schedule', status: 'ok', credits: 6, error: null, started_at: at('2026-12-15T06:00'), finished_at: at('2026-12-15T06:02'),
    counts: { events: 5, stored: 3, new: 2, duplicate: 1, verified: 2, cost: { provider_requests: 6, firecrawl_credits: 24, pages_read: 4, provider_usd: 0.12, model_usd: 0.021 } } },
  { run_key: 'r2', subject_key: 'market:United States Manufacturing', trigger: 'run_once', status: 'partial', credits: 5, error: 'source_read_timeout (2 of 6 pages)', started_at: at('2026-12-13T16:21'), finished_at: at('2026-12-13T16:24'),
    counts: { events: 3, stored: 2, new: 2, duplicate: 0, verified: 1, cost: { provider_requests: 5, firecrawl_credits: 20, pages_read: 4, provider_usd: 0.1, model_usd: 0.018 } } },
  { run_key: 'r3', subject_key: 'plan:Monitor Midwest Packaging with 10–100 employees', trigger: 'schedule', status: 'failed', credits: 0, error: 'provider_timeout', started_at: at('2026-12-12T06:00'), finished_at: at('2026-12-12T06:01'),
    counts: { events: 0, cost: { provider_requests: 1, firecrawl_credits: 0, provider_usd: 0, model_usd: 0 } } },
  { run_key: 'r4', subject_key: 'plan:Watch Halden Robotics', trigger: 'schedule', status: 'empty', credits: 4, error: null, started_at: at('2026-12-08T06:00'), finished_at: at('2026-12-08T06:01'),
    counts: { events: 0, stored: 0, new: 0, duplicate: 0, verified: 0, cost: { provider_requests: 4, firecrawl_credits: 16, provider_usd: 0.08, model_usd: 0.006 } } },
  { run_key: 'r5', subject_key: 'market:Ohio Manufacturing', trigger: 'run_once', status: 'ok', credits: 3, error: null, started_at: at('2026-12-05T10:45'), finished_at: at('2026-12-05T10:47'),
    counts: { events: 2, stored: 2, verified: 1 } },
];

const STATUS: ProviderStatus = { mode: 'provider', emergency_stop: false, schedule_enabled: true,
  providers: { search: { state: 'available' }, jobs: { state: 'available' } }, caps: { max_requests: 12, max_usd: 0.5 } };

const ALL = [KESTREL, BRIGHTLINE, CASCADE, HALDEN, ORCHARD, MERIDIAN, VANTA, NORTHPEAK];
const SCENES: Record<string, Scene> = {
  many: { id: 'many', signals: ALL, reviews: { 'sig-halden': 'reviewed', 'sig-meridian': 'saved' }, plans: PLANS, plansAvailable: true, runs: RUNS, status: STATUS },
  // The intelligence dossier's test signals (dossierFixtures.ts).
  dossier: { id: 'dossier', signals: DOSSIER_SIGNALS, reviews: DOSSIER_REVIEWS, plans: PLANS, plansAvailable: true, runs: RUNS, status: STATUS },
  two: { id: 'two', signals: [KESTREL, ORCHARD], reviews: {}, plans: PLANS.slice(5, 7), plansAvailable: true, runs: RUNS.slice(0, 2), status: STATUS },
  empty: { id: 'empty', signals: [], reviews: {}, plans: [], plansAvailable: true, runs: [], status: { ...STATUS, schedule_enabled: false } },
  unavailable: { id: 'unavailable', signals: [], reviews: {}, plans: [], plansAvailable: false, runs: [], status: null },
  loading: { id: 'loading', signals: [], reviews: {}, plans: [], plansAvailable: null, runs: [], status: null, loading: true },
  error: { id: 'error', signals: [], reviews: {}, plans: PLANS.slice(5, 7), plansAvailable: true, runs: [], status: STATUS, error: 'The signal feed could not be loaded.' },
};

const params = new URLSearchParams(typeof window !== 'undefined' ? window.location.search : '');
export const SCENE: Scene = SCENES[params.get('scene') ?? 'many'] ?? SCENES.many;

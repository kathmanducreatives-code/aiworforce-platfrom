// Research-led onboarding: the decisions behind the screens. Pure: no React, no
// network. The server decides what is a fact and what a value rests on; this
// decides what to ask, what is still needed, and what is sent to be saved.

export type ResearchSource = 'website' | 'linkedin';
export interface Evidence { source: ResearchSource; url: string; quote: string; run_id: string }
export interface Fact { id: string; path: string | null; group: 'Company' | 'Product' | 'Background'; label: string; value: string; evidence: Evidence[] }
export interface Conflict { id: string; path: string | null; label: string; why: string; allow_both: boolean; options: { value: string; evidence: Evidence }[] }
export interface Identity { name: string; host: string; summary: string }
export interface Reconciliation { identity: { status: 'same' | 'different' | 'unknown'; website: Identity | null; linkedin: Identity | null }; facts: Fact[]; conflicts: Conflict[]; missing: string[] }
export interface SourceOutcome { source: ResearchSource; status: 'completed' | 'failed' | 'in_progress' | 'refused'; run_id: string | null; pages_fetched: number | null; reason: string | null; retryable: boolean; reused: boolean; credits: number | null }

/** VITE_RESEARCH_ONBOARDING=true shows these screens instead of the six manual steps. Off by default. */
export function researchOnboarding(): boolean {
  return (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_RESEARCH_ONBOARDING === 'true';
}

/** Mirrors SOURCE_MAX_CREDITS in _shared/companyBrainResearch/authorizedResearch.ts (a test compares them). */
export const SOURCE_MAX_CREDITS: Record<ResearchSource, number> = { website: 9, linkedin: 1 };
export const maxCredits = (hasLinkedIn: boolean) => SOURCE_MAX_CREDITS.website + (hasLinkedIn ? SOURCE_MAX_CREDITS.linkedin : 0);

// ── Addresses ────────────────────────────────────────────────────────────────
export const normalizeUrl = (v: string) => { const t = v.trim(); return t && !/^https?:\/\//i.test(t) ? `https://${t}` : t; };
export function validSite(v: string): boolean {
  try { const u = new URL(normalizeUrl(v)); return !u.username && !u.port && /\.[a-z][a-z0-9-]*[a-z0-9]$/i.test(u.hostname) && !/(^|\.)linkedin\.com$/i.test(u.hostname); } catch { return false; }
}
export function validLinkedIn(v: string): boolean {
  try { const u = new URL(normalizeUrl(v)); return /(^|\.)linkedin\.com$/i.test(u.hostname) && /^\/company\/[^/]+/i.test(u.pathname); } catch { return false; }
}
export const shortUrl = (v: string) => v.replace(/^https?:\/\/(www\.)?/i, '').replace(/[?#].*$/, '').replace(/\/$/, '');

// ── What there is to confirm ─────────────────────────────────────────────────
export type TopicId = 'goals' | 'customers' | 'signals' | 'exclusions';
export interface Group { id: string; label: string; items: { value: string; on: boolean }[]; single?: boolean }
export interface Topic { id: TopicId; nav: string; title: string; helper: string; groups: Group[]; needs: { label: string; anyOf: string[] }[] }

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {});
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const list = (v: unknown): string[] => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);
const uniq = (xs: string[]) => xs.filter((x, i) => x && xs.findIndex((y) => y.toLowerCase() === x.toLowerCase()) === i);

export const GOALS = ['Find qualified leads', 'Draft outreach', 'Create content', 'Watch the market'];
export const SIZES = ['1–10 people', '11–50 people', '51–200 people', '201–1,000 people', 'Over 1,000 people'];
const SIZE_RANGE: Record<string, [number, number | null]> = { [SIZES[0]]: [1, 10], [SIZES[1]]: [11, 50], [SIZES[2]]: [51, 200], [SIZES[3]]: [201, 1000], [SIZES[4]]: [1001, null] };
const BUCKETS = ['company_types', 'industries', 'keywords', 'titles'] as const;
const SHOWN_FIRST = 4;

/** The bands a drafted company size overlaps. */
export function sizeBands(size: unknown): string[] {
  const o = rec(size); const nums = [...str(o.label).replace(/(\d),(\d{3})/g, '$1$2').matchAll(/\d+/g)].map((m) => Number(m[0]));
  const min = typeof o.min === 'number' ? o.min : nums[0]; const max = typeof o.max === 'number' ? o.max : nums[1] ?? (/\+|over|more/i.test(str(o.label)) ? Infinity : nums[0]);
  if (min === undefined) return [];
  return SIZES.filter((s) => { const [a, b] = SIZE_RANGE[s]; return a <= (max ?? Infinity) && (b ?? Infinity) >= min; });
}

/** Turn the AI draft into things to check. Only what the draft holds is offered; the rest is the person's to add. */
export function topicsFrom(draft: Record<string, unknown> | null): Topic[] {
  const d = rec(draft), tc = rec(d.target_customer), dq = rec(tc.disqualifiers), bands = sizeBands(tc.company_size);
  // The strongest few start selected. A long list with everything ticked is not a check.
  const some = (xs: string[]) => uniq(xs).map((value, i) => ({ value, on: i < SHOWN_FIRST }));
  return [
    { id: 'goals', nav: 'Goal', title: 'What should Agentory help with first?', helper: 'This sets the first piece of work your team suggests.', needs: [{ label: 'a goal', anyOf: ['goal'] }],
      groups: [{ id: 'goal', label: 'First goal', single: true, items: GOALS.map((value, i) => ({ value, on: i === 0 })) }] },
    { id: 'customers', nav: 'Customers', title: 'Who is a good customer?', helper: 'Agentory looks for companies and people like these.',
      needs: [{ label: 'an industry or type of business', anyOf: ['industries', 'models'] }, { label: 'a person to reach', anyOf: ['buyers'] }, { label: 'a problem you solve', anyOf: ['pains'] }],
      groups: [
        { id: 'industries', label: 'Industries', items: some(list(tc.industries)) },
        { id: 'models', label: 'Types of business', items: some(list(tc.business_models)) },
        { id: 'buyers', label: 'People to reach', items: some(list(d.buyer_personas)) },
        { id: 'pains', label: 'Problems you solve for them', items: some(list(d.pain_points)) },
        { id: 'size', label: 'Company size', items: SIZES.map((value) => ({ value, on: bands.includes(value) })) },
        { id: 'where', label: 'Where', items: some(list(tc.geography)) },
      ] },
    { id: 'signals', nav: 'Signals', title: 'What tells you they may be ready to buy?', helper: 'Agentory watches for these and shows the evidence when it finds one.', needs: [{ label: 'an event or a job advert', anyOf: ['events', 'jobs'] }],
      groups: [{ id: 'events', label: 'Events', items: some(list(d.triggers)) }, { id: 'jobs', label: 'Job adverts to watch', items: some(list(d.jobs_to_watch)) }] },
    { id: 'exclusions', nav: 'Exclusions', title: 'Who should we leave out?', helper: 'Anything here is never suggested as a lead.', needs: [{ label: 'a type of company to leave out', anyOf: ['types'] }],
      groups: [{ id: 'types', label: 'Types of company', items: some(BUCKETS.flatMap((b) => list(dq[b]))) }, { id: 'names', label: 'Named companies', items: [...list(dq.domains), ...list(d.negative_examples)].map((value) => ({ value, on: true })) }] },
  ];
}
export type Picks = Record<string, string[]>;
export const picksFrom = (topics: Topic[]): Picks => Object.fromEntries(topics.flatMap((t) => t.groups.map((g) => [g.id, g.items.filter((i) => i.on).map((i) => i.value)])));
export const unmet = (t: Topic, picks: Picks): string[] => t.needs.filter((n) => !n.anyOf.some((g) => picks[g]?.length)).map((n) => n.label);

// ── Questions ────────────────────────────────────────────────────────────────
export interface Question { id: string; label: string; why: string; placeholder: string; required?: boolean; short: string; suggested?: string }
/** What neither source stated, plus the few things no public page says. */
export function questionsFor(r: Reconciliation | null, draft: Record<string, unknown> | null, manual: boolean, typed: { name: string }): Question[] {
  const miss = new Set(r ? r.missing : ['name', 'business_model', 'size', 'features']);
  const co = rec(rec(draft).company); const unread = manual ? 'Nothing was read, so this is yours to answer.' : 'We could not find this on the pages we read.';
  const out: Question[] = [];
  if (miss.has('name') && !typed.name) out.push({ id: 'name', label: 'What is your company called?', why: unread, placeholder: 'Company name', required: true, short: 'Company name' });
  if (miss.has('business_model')) out.push({ id: 'business_model', label: 'How does your company make money?', why: str(co.business_model) ? manual ? 'Suggested by Agentory from your description. Please check it.' : 'Suggested by Agentory. No page states it, so please check it.' : unread, placeholder: 'For example, software sold by monthly subscription', required: true, short: 'Business model', suggested: str(co.business_model) });
  if (miss.has('size')) out.push({ id: 'size', label: 'How many people work at your company?', why: unread, placeholder: 'For example, 11–50', short: 'Company size' });
  if (miss.has('features')) out.push({ id: 'features', label: 'What are the main things your product does?', why: unread, placeholder: 'For example, schedules visits and collects proof of work', short: 'Main features' });
  out.push(
    { id: 'best', label: 'Name two or three of your best customers', why: 'Real examples improve matching more than any description.', placeholder: 'For example, companies you would like ten more of', short: 'Best customers' },
    { id: 'why', label: 'Why do customers pick you over the alternative?', why: 'Public pages rarely say this plainly.', placeholder: 'One sentence is enough', short: 'Why customers pick you' },
    { id: 'you', label: 'Whose name should drafts be written from?', why: 'Used when your team drafts outreach.', placeholder: 'Your name', short: 'Name on outreach' },
  );
  return out;
}

// ── Saving ───────────────────────────────────────────────────────────────────
export interface Answers { edits: Record<string, string>; settled: Record<string, string>; own: Record<string, string>; questions: Record<string, string> }
export const settledValue = (a: Pick<Answers, 'settled' | 'own'>, id: string): string => (a.settled[id] === '__own' ? a.own[id]?.trim() ?? '' : a.settled[id] ?? '');
/** The settled answers as the draft step receives them: "Both" is spelled out. */
export function settledForDraft(r: Reconciliation | null, a: Pick<Answers, 'settled' | 'own'>): Record<string, string> {
  return Object.fromEntries((r?.conflicts ?? []).map((c) => { const v = settledValue(a, c.id); return [c.id, v === 'Both' ? c.options.map((o) => o.value).join(' and ') : v]; }).filter(([, v]) => v));
}

export interface SaveInput { site: string; linkedin: string; description: string; name: string; reconciliation: Reconciliation | null; draft: Record<string, unknown> | null; topics: Topic[]; picks: Picks; answers: Answers; keepExtras: boolean }

/**
 * Everything the person saw and confirmed, in the shape the existing save takes.
 * Values the draft holds but no screen showed are left out: nobody confirmed them.
 */
export function buildResearchPatch(i: SaveInput): Record<string, unknown> {
  const { reconciliation: r, answers: a, picks } = i;
  const d = rec(i.draft), co = rec(d.company), tc = rec(d.target_customer), dq = rec(tc.disqualifiers), pos = rec(d.positioning), ev = rec(d.evidence);
  const settled = settledForDraft(r, a); const q = (id: string) => a.questions[id]?.trim() ?? '';
  const known = (id: string) => a.edits[id]?.trim() || settled[id] || (r?.facts.find((f) => f.id === id)?.value ?? '');
  const pick = (g: string) => picks[g] ?? [];
  const drop = <T extends Record<string, unknown>>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => !(v === '' || v === undefined || v === null || (Array.isArray(v) && !v.length))));

  const bucketOf = (v: string) => BUCKETS.find((b) => list(dq[b]).some((x) => x.toLowerCase() === v.toLowerCase())) ?? 'company_types';
  const disqualifiers: Record<string, string[]> = { industries: [], company_types: [], domains: [], keywords: [], titles: [] };
  for (const v of pick('types')) disqualifiers[bucketOf(v)].push(v);
  const isDomain = (v: string) => /^(?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}\/?$/i.test(v);
  disqualifiers.domains = pick('names').filter(isDomain).map((v) => shortUrl(v).toLowerCase());

  const ranges = pick('size').map((s) => SIZE_RANGE[s]).filter(Boolean);
  const custom = pick('size').filter((s) => !SIZE_RANGE[s]);
  const company_size = { label: pick('size').join(', '), min: ranges.length && !custom.length ? Math.min(...ranges.map((x) => x[0])) : null, max: ranges.length && !custom.length && ranges.every((x) => x[1] !== null) ? Math.max(...ranges.map((x) => x[1]!)) : null };
  const features = known('features') || q('features'), proof = known('proof');
  const kept = i.keepExtras;

  return {
    company: drop({
      name: known('name') || i.name.trim() || q('name'), website_url: i.site ? normalizeUrl(i.site) : '', linkedin_url: i.linkedin ? normalizeUrl(i.linkedin) : '',
      description: known('description') || i.description.trim(), business_model: known('business_model') || q('business_model'),
      team_size: known('size') || q('size'), location: known('hq'), founded: known('founded'), category: kept ? str(co.category) : '',
    }),
    founder: drop({ first_help_goal: pick('goal')[0], name: q('you') }),
    target_customer: { industries: pick('industries'), business_models: pick('models'), company_size, geography: pick('where'), disqualifiers },
    buyer_personas: pick('buyers'), pain_points: pick('pains'), triggers: pick('events'), jobs_to_watch: pick('jobs'),
    negative_examples: pick('names').filter((v) => !isDomain(v)),
    ...(q('best') ? { positive_examples: uniq(q('best').split(/[,;\n]| and /).map((x) => x.trim())) } : {}),
    positioning: drop({ use_cases: features ? [features] : [], pricing: known('pricing'), proof_points: proof ? [proof] : [], differentiators: q('why') ? [q('why')] : [], promise: kept ? str(pos.promise) : '' }),
    ...(kept ? { content_angles: list(d.content_angles), qualification_rules: rec(d.qualification_rules), brand_voice: rec(d.brand_voice) } : {}),
    evidence: { source_pages: list(ev.source_pages), linkedin_sources: list(ev.linkedin_sources), confidence_notes: list(ev.confidence_notes) },
  };
}

/** Suggestions that have no step of their own, shown together on the review page. */
export function extraSuggestions(draft: Record<string, unknown> | null): { label: string; value: string }[] {
  const d = rec(draft); const rules = rec(d.qualification_rules);
  return [
    { label: 'Category', value: str(rec(d.company).category) },
    { label: 'Main promise', value: str(rec(d.positioning).promise) },
    { label: 'Tone of voice', value: str(rec(d.brand_voice).tone) },
    { label: 'Content ideas', value: list(d.content_angles).slice(0, 3).join('; ') },
    { label: 'Evidence needed before a lead counts', value: list(rules.required_evidence).slice(0, 3).join('; ') },
  ].filter((x) => x.value);
}

/** Why a read or a draft did not happen, in words. */
export function explainResearch(reason: string | null | undefined, source?: ResearchSource): string {
  const r = reason ?? '';
  if (/insufficient_credits/.test(r)) return 'This workspace does not have enough credits';
  if (/not_configured/.test(r)) return `${source === 'linkedin' ? 'LinkedIn' : 'Website'} reading is not available in this workspace`;
  if (/no_pages_fetched/.test(r)) return 'The site did not answer';
  if (/no_company_returned|sparse_company_data/.test(r)) return 'No usable profile was returned for this address';
  if (/timeout|timed_out|interrupted/.test(r)) return 'It took too long, so it was stopped';
  if (/uncertain/.test(r)) return 'The reader did not confirm it started. The credit is held until that is known';
  if (/invalid_/.test(r)) return 'This address cannot be read';
  return 'It could not be read this time';
}

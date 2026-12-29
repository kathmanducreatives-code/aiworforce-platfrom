// SIGNAL DOSSIER · VIEW MODEL. PURE: no React, no network.
//
// Everything the intelligence dossier says about one signal, read from what is already stored:
//   * the canonical signal row (signalCardView / lisaRealView: the same readers as the feed);
//   * LISA's V2.2 assessment and quoted facts (`raw.lisa.assessment`, `raw.lisa.facts`);
//   * the Company Brain's saved criteria (normalizeCompanyBrain);
//   * ATLAS's own verdict, from the lead that names this signal or from a run made in this session.
//
// Three questions stay apart: does the event matter to your market, is the event real, and is the
// company a suitable prospect. None is derived from another. What nobody assessed says so: a missing
// value is never filled in, and market-relevance points are never read as a qualification.
import type { FeedSignal } from './signalFeedModel';
import { asCanonicalRow, isCompetitorSignal, signalView, type SignalView } from './signalCardView';
import { evidenceSources, prospectView, qualificationGaps, timingView, verificationExplanation, type SourceRow } from './lisaRealView';
import type { CompanyBrainV2 } from './normalizeCompanyBrain';
import type { StrategyRunView } from './strategyDiscovery';
import { completeBrainQuotes, editorialHeadline, factualSummary, headlineWithoutCompany, type Headline } from './editorialText';
import { buildSignalAtlasHandoff } from '../../supabase/functions/_shared/signalHandoff';

type Raw = Record<string, unknown>;
const words = (d: string) => d.replace(/_/g, ' ');
const obj = (v: unknown): Raw => (v && typeof v === 'object' && !Array.isArray(v) ? v as Raw : {});
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && !!x.trim()) : []);
const http = (u: string | null): string | null => (u && /^https?:\/\//i.test(u) ? u : null);
const lisaOf = (s: FeedSignal): Raw => obj(obj(s.raw).lisa);

export type DossierTone = 'positive' | 'attention' | 'negative' | 'neutral' | 'muted';

// ── ATLAS's verdict on this signal's company ────────────────────────────────────────────────
export type AtlasVerdict = 'qualified' | 'pending' | 'rejected';
export interface AtlasCheck { dimension: string; result: string; reason: string; url: string | null }
export interface AtlasRecord {
  /** `stored`: the lead ATLAS saved for this signal. `session`: a run made from this dossier. */
  from: 'stored' | 'session';
  verdict: AtlasVerdict;
  checks: AtlasCheck[];
  gaps: string[];
  /** The contact's role check, when ATLAS found a person. */
  contact: 'verified' | 'requires_role_verification' | 'employment_mismatch' | null;
  at: string | null;
  /** When the verdict itself was made, if that was stored. `at` moves with every later change to the lead. */
  decidedAt?: string | null;
}

function readChecks(v: unknown): AtlasCheck[] {
  return (Array.isArray(v) ? v : []).map(obj).filter((c) => str(c.dimension)).map((c) => ({
    dimension: String(c.dimension), result: String(c.result ?? ''), reason: str(c.reason) ?? '',
    url: http((Array.isArray(c.evidence) ? c.evidence.map((e) => str(obj(e).url)) : []).find(Boolean) ?? null),
  }));
}
const VERDICT_OF: Record<string, AtlasVerdict> = { eligible: 'qualified', pending: 'pending', ineligible: 'rejected' };
const CONTACT = ['verified', 'requires_role_verification', 'employment_mismatch'] as const;

/** One `lead_candidates` row → ATLAS's verdict; null when ATLAS never recorded one on it. */
/**
 * The PostgREST filter for the leads that name ONE signal. A hand-off lead keeps its canonical signal in its
 * provenance (leadPipeline/leadSignal.ts); `signal_id` has a foreign key to the legacy table and holds only
 * legacy signals. Null for anything but a uuid, so nothing else is ever written into a filter.
 */
export const atlasLeadFilter = (signalId: string): string | null =>
  /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(signalId)
    ? `signal_id.eq.${signalId},raw->agentory_pipeline->provenance->>source_signal_id.eq.${signalId}` : null;

export function readAtlasLead(row: { raw?: unknown; updated_at?: string | null; created_at?: string | null } | null | undefined): AtlasRecord | null {
  const p = obj(obj(row?.raw).agentory_pipeline);
  const verdict = VERDICT_OF[String(obj(p.statuses).qualification ?? '')];
  if (!verdict) return null;
  // The later company verification replaces the discovery run's checks unless it is stale (ORION's rule).
  const v = obj(p.company_verification);
  const later = v.stale === true ? [] : readChecks(v.checks);
  const q = obj(p.qualification);
  const contact = str(obj(p.contact_verification).status);
  return {
    from: 'stored', verdict, checks: later.length ? later : readChecks(q.checks), gaps: strs(q.gaps),
    contact: CONTACT.find((c) => c === contact) ?? null, at: row?.updated_at ?? row?.created_at ?? null, decidedAt: str(q.decided_at),
  };
}

const nameKey = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/\b(inc|llc|ltd|corp|co|company|gmbh|plc)\b/g, ' ').replace(/\s+/g, ' ').trim();

/** The verdict a run returned FOR THIS COMPANY; null when the run did not name it. */
export function atlasFromRun(run: StrategyRunView, company: string | null, at: string | null = null): AtlasRecord | null {
  if (!company) return null;
  const key = nameKey(company);
  const hit = run.companies.find((c) => nameKey(c.name) === key);
  if (hit) {
    return { from: 'session', verdict: hit.verdict, gaps: hit.gaps, contact: null, at,
      checks: hit.checks.map((c) => ({ ...c, url: null })) };
  }
  const out = run.rejected.find((c) => nameKey(c.name) === key);
  return out ? { from: 'session', verdict: 'rejected', gaps: [], contact: null, at, checks: out.reasons.map((reason) => ({ dimension: 'rejection', result: 'fail', reason, url: null })) } : null;
}

// ── the three indicators ────────────────────────────────────────────────────────────────────
export interface MarketRelevance { score: number | null; /** The score's maximum, only when the scale is known. */ max: number | null; label: string; tone: DossierTone; detail: string }

/** LISA clamps its score to 0–100 (lisa/relevance.ts). A row without a LISA score has no known scale. */
export function marketRelevance(s: FeedSignal, v: SignalView = signalView(s)): MarketRelevance {
  const { band, score } = v.relevance;
  if (band === 'excluded') return { score, max: score == null ? null : 100, label: 'Excluded', tone: 'negative', detail: v.relevance.reasons[0] ?? 'Excluded by your Company Brain' };
  if (!band && score == null) return { score: null, max: null, label: 'Not scored', tone: 'muted', detail: 'No relevance score was stored for this signal.' };
  return {
    score, max: score == null ? null : 100, label: band ? band.charAt(0).toUpperCase() + band.slice(1) : 'Scored',
    // Never the positive tone: that is for what was verified or qualified, and relevance is neither.
    tone: 'neutral', detail: 'How much this event matters to your market',
  };
}

export interface EventConfidence { label: string; tone: DossierTone; sources: number; independent: number; sourceText: string; basis: string }
export function eventConfidence(s: FeedSignal, v: SignalView = signalView(s)): EventConfidence {
  const sources = evidenceSources(s);
  const independent = sources.filter((x) => x.independent).length;
  const n = sources.length;
  const level = v.confidence;
  return {
    label: v.isFixture ? 'Test fixture' : level ? level.charAt(0).toUpperCase() + level.slice(1) : 'Not stated',
    tone: v.isFixture || !level ? 'muted' : v.verification.tone === 'verified' ? (level === 'high' ? 'positive' : 'neutral') : 'attention',
    sources: n, independent,
    sourceText: n === 0 ? 'No source stored' : `${n} source${n === 1 ? '' : 's'}${independent ? ` · ${independent} independent` : ''}`,
    basis: verificationExplanation(s) ?? v.verification.label,
  };
}

export interface ProspectFit { label: string; tone: DossierTone; detail: string; by: 'atlas' | 'lisa' | null }
export function prospectFit(s: FeedSignal, atlas: AtlasRecord | null): ProspectFit {
  if (atlas) {
    if (atlas.verdict === 'qualified') return { label: 'Qualified', tone: 'positive', by: 'atlas', detail: 'ATLAS: the company meets your required criteria' };
    if (atlas.verdict === 'rejected') return { label: 'Rejected', tone: 'negative', by: 'atlas', detail: `ATLAS: ${atlas.checks.find((c) => c.result === 'fail')?.reason || 'a required criterion failed'}` };
    return { label: 'Pending', tone: 'attention', by: 'atlas', detail: atlas.gaps.length ? `ATLAS could not confirm: ${atlas.gaps.map(words).join(', ')}` : 'ATLAS could not confirm every criterion' };
  }
  const p = signalView(s).store === 'signal_events' ? prospectView(s) : null;
  // LISA screens a source against hard criteria. Its mismatch is real, but it is not ATLAS's verdict.
  if (p?.tone === 'mismatch') return { label: 'Does not fit', tone: 'negative', by: 'lisa', detail: `LISA’s screening: ${p.detail ?? 'a confirmed mismatch'}` };
  if (isCompetitorSignal(s)) return { label: 'Not assessed', tone: 'muted', by: null, detail: 'A tracked competitor, not a prospect' };
  if (p?.tone === 'pending') return { label: 'Pending', tone: 'attention', by: 'lisa', detail: 'Not qualified by ATLAS yet' };
  return { label: 'Not assessed', tone: 'muted', by: null, detail: 'ATLAS has not qualified this company' };
}

// ── evidence ────────────────────────────────────────────────────────────────────────────────
/** Who is speaking, in the reader's words. Only an independent publisher is called independent. */
const STANDING_LABEL: Record<SourceRow['cls'], string> = {
  official_announcement: 'First-party announcement', independent_reporting: 'Independent evidence', provider_structured_data: 'Data provider record',
  job_board_posting: 'Job posting', syndicated_copy: 'Syndicated copy', synthetic_fixture: 'Test fixture', other: 'Unverified source',
};
export type SourceStanding = 'first_party' | 'independent' | 'other';
export interface DossierSource {
  key: string; host: string; url: string | null; standing: SourceStanding; standingLabel: string; typeLabel: string;
  /** Not stored per source today; the event's own headline is never passed off as the article's. */
  title: string | null;
  publishedAt: string | null; excerpt: string | null; basis: string;
  /** LISA opened and read this page (facts were quoted from it), rather than only a search snippet. */
  read: boolean;
}
const standingOf = (c: SourceRow['cls']): SourceStanding => (c === 'official_announcement' ? 'first_party' : c === 'independent_reporting' ? 'independent' : 'other');
const BASIS: Record<SourceRow['cls'], string> = {
  official_announcement: 'The company’s own statement. Not independent confirmation.',
  independent_reporting: 'Reported by a publisher other than the company.',
  provider_structured_data: 'A record returned by a data provider. Nothing beyond the record is claimed.',
  job_board_posting: 'A job posting. It shows a vacancy, nothing more.',
  syndicated_copy: 'A copy of another article. Not counted as a separate source.',
  synthetic_fixture: 'Synthetic test data. No real source was checked.',
  other: 'Not a news publisher or the company. Not counted as independent confirmation.',
};
const sameUrl = (a: string | null, b: string | null) => !!a && !!b && a.replace(/[#?].*$/, '').replace(/\/$/, '') === b.replace(/[#?].*$/, '').replace(/\/$/, '');

export function dossierSources(s: FeedSignal): DossierSource[] {
  const l = lisaOf(s);
  const ev = (Array.isArray(l.evidence) ? l.evidence : []).map(obj);
  const facts = obj(l.facts);
  const readUrl = str(facts.source_url);
  const pub = (Array.isArray(facts.facts) ? facts.facts : []).map(obj).find((f) => f.field === 'publication_date');
  const rows = evidenceSources(s).map((r, i): DossierSource => {
    const e = ev.find((x) => (r.url ? str(x.url) === r.url : str(x.domain) === r.host));
    return {
      key: `${r.url ?? r.host}-${i}`, host: r.host, url: http(r.url), standing: standingOf(r.cls), standingLabel: STANDING_LABEL[r.cls], typeLabel: r.label, title: str(e?.title),
      publishedAt: sameUrl(r.url, str(pub?.source_url) ?? readUrl) ? str(pub?.value) : null,
      excerpt: str(e?.excerpt), basis: BASIS[r.cls], read: sameUrl(r.url, readUrl),
    };
  });
  if (rows.length) return rows;
  // A row stored without evidence rows still has its one source link.
  const v = signalView(s);
  if (!v.sourceUrl) return [];
  return [{ key: v.sourceUrl, host: v.sourceHost ?? 'source', url: http(v.sourceUrl), standing: 'other', standingLabel: STANDING_LABEL.other, typeLabel: 'Source type not recorded', title: null, publishedAt: null, excerpt: v.excerpt, basis: 'Only the link was stored, so its type was not classified.', read: false }];
}

/** What the set of sources amounts to. One company announcement is never "independently verified". */
export function sourceStandingLine(src: readonly DossierSource[]): string {
  const first = src.filter((x) => x.standing === 'first_party').length, ind = src.filter((x) => x.standing === 'independent').length;
  if (!src.length) return 'No source was stored with this signal.';
  if (ind >= 2) return `${ind} independent publishers${first ? ', plus the company’s own announcement' : ''}.`;
  if (ind === 1) return first ? 'The company’s own announcement and one independent publisher.' : 'One independent publisher. Nothing else confirms it yet.';
  if (first) return 'The company’s own announcement only. No independent publisher confirms it.';
  return 'No company announcement and no independent publisher.';
}

export interface DossierFact { field: string; label: string; value: string; excerpt: string | null; url: string | null }
const FACT_LABEL: Record<string, string> = {
  facility_city: 'City', facility_region: 'Region', facility_country: 'Country', planned_jobs: 'Planned jobs', investment: 'Investment',
  employee_count: 'Employees', industry: 'Industry', implementation_start: 'Start', planned_milestone: 'Milestone', operating_partner: 'Operating partner', parent_company: 'Parent company',
};
const QUALIFIER: Record<string, string> = { approximate: 'about ', at_least: 'at least ', less_than: 'under ' };
/** Facts LISA quoted word for word from the page it read (at most eight, in reading order). */
export function quotedFacts(s: FeedSignal): DossierFact[] {
  const f = obj(lisaOf(s).facts);
  const seen = new Set<string>();
  return (Array.isArray(f.facts) ? f.facts : []).map(obj).flatMap((x): DossierFact[] => {
    const field = str(x.field), raw = typeof x.value === 'number' ? x.value.toLocaleString('en-US') : str(x.value);
    if (!field || !raw || !FACT_LABEL[field] || !str(x.excerpt)) return [];
    const scope = str(x.scope), unit = str(x.unit);
    const money = field === 'investment' && unit ? (unit === 'USD' ? `$${raw}` : `${raw} ${unit}`) : raw;
    const value = `${QUALIFIER[String(x.qualifier)] ?? ''}${money}${field === 'employee_count' && scope && scope !== 'unspecified' ? ` (${scope})` : ''}${field === 'planned_milestone' && str(x.what) ? ` · ${str(x.what)}` : ''}`;
    const k = `${field}|${value}`;
    if (seen.has(k)) return [];
    seen.add(k);
    return [{ field, label: FACT_LABEL[field], value, excerpt: str(x.excerpt), url: http(str(x.source_url) ?? str(f.source_url)) }];
  }).slice(0, 8);
}

// ── overview ────────────────────────────────────────────────────────────────────────────────
export interface Brief {
  /** What the sources say. */
  happened: string | null;
  /** LISA's reading, never a stated fact. */
  whyItMatters: string | null; whyNow: string | null;
  brainLinks: string[]; limits: string[]; nextAction: string | null;
}
const same = (a: string, b: string) => nameKey(a) === nameKey(b);
export function dossierBrief(s: FeedSignal, v: SignalView = signalView(s)): Brief {
  const l = lisaOf(s), rel = obj(l.relevance), raw = obj(s.raw);
  const description = str(l.description) ?? str(raw.description) ?? str(raw.summary) ?? s.description;
  const contradictions = strs(obj(l.verification).contradictions);
  const limits = [
    ...(v.verification.tone === 'verified' ? [] : [verificationExplanation(s) ?? v.verification.label]),
    ...contradictions.map((c) => `Sources disagree: ${c}`),
    ...(!v.eventDate ? ['The source does not give an event date.'] : []),
    ...v.gaps.filter((g) => g !== 'event date unknown').map((g) => `${g.charAt(0).toUpperCase()}${g.slice(1)}.`),
    ...(() => { const t = v.store === 'signal_events' ? timingView(s) : null; return t && !t.inWindow ? [`Timing: ${t.detail ?? t.label}`] : []; })(),
  ];
  return {
    happened: description && !same(description, v.title) ? description : v.excerpt && !same(v.excerpt, v.title) ? v.excerpt : null,
    whyItMatters: str(rel.why_it_matters) ?? str(raw.why_it_matters), whyNow: str(rel.why_now),
    // Only links LISA itself recorded as relevance reasons.
    brainLinks: v.relevance.contributions.map((c) => c.label).filter((x) => /target|goal|company brain|competitor/i.test(x)),
    limits: [...new Set(limits)], nextAction: v.recommendedAction ?? str(rel.suggested_action),
  };
}

// ── the report: the same stored words, edited for reading ───────────────────────────────────
export interface SignalHeadline extends Headline { /** Without the company's name, for use under or beside it. */ short: string }
/** Words that cannot open a headline once the company's name is gone ("Halvorsen is moving …"). */
const NEEDS_SUBJECT = /^(is|are|was|were|has|have|had|will|may|might|could|and|&|or|of|in|on|at|for|with|says?|said)\b/i;
export function signalHeadline(s: FeedSignal, v: SignalView = signalView(s)): SignalHeadline {
  const l = lisaOf(s), raw = obj(s.raw);
  const ev = (Array.isArray(l.evidence) ? l.evidence : []).map(obj);
  const h = editorialHeadline(v.title, {
    company: v.company, hosts: [v.sourceHost, ...ev.map((e) => str(e.domain))].filter((x): x is string => !!x),
    stored: [str(l.description), str(raw.description), str(raw.summary), ...ev.map((e) => str(e.excerpt))],
  });
  const short = headlineWithoutCompany(h.text, v.company);
  return { ...h, short: short !== h.text && !NEEDS_SUBJECT.test(short) ? short : h.text };
}

export interface KeyFigure { label: string; value: string; host: string | null }
const hostOf = (u: string | null) => { try { return u ? new URL(u).hostname.replace(/^www\./, '') : null; } catch { return null; } };
const money = (n: number, unit: string) => {
  const t = n >= 1e9 && n % 1e7 === 0 ? `${n / 1e9} billion` : n >= 1e6 && n % 1e4 === 0 ? `${n / 1e6} million` : n.toLocaleString('en-US');
  return unit === 'USD' ? `$${t}` : `${t} ${unit}`;
};
const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);
/**
 * The figures worth printing beside the summary, each with the site that states it. Facts LISA quoted word for
 * word come first; without them, what she recorded from the evidence when she classified it. Nothing is derived.
 */
export function keyFigures(s: FeedSignal, v: SignalView = signalView(s)): KeyFigure[] {
  const facts = quotedFacts(s);
  const one = (f: string) => facts.find((x) => x.field === f);
  if (facts.length) {
    const place = ['facility_city', 'facility_region', 'facility_country'].map(one).filter((x): x is DossierFact => !!x);
    // Each amount is shortened from its own fact: an article often states several, and they are not the same money.
    const amounts = new Map((Array.isArray(obj(lisaOf(s).facts).facts) ? obj(lisaOf(s).facts).facts as unknown[] : []).map(obj).flatMap((x): Array<[string, string]> => {
      const unit = str(x.unit), q = QUALIFIER[String(x.qualifier)] ?? '';
      if (x.field !== 'investment' || typeof x.value !== 'number' || !unit) return [];
      const full = x.value.toLocaleString('en-US');
      return [[`${q}${unit === 'USD' ? `$${full}` : `${full} ${unit}`}`, `${q}${money(x.value, unit)}`]];
    }));
    return [
      ...(place.length ? [{ label: 'Location', value: place.map((x) => x.value).join(', '), host: hostOf(place[0].url) }] : []),
      ...facts.filter((x) => !x.field.startsWith('facility_')).map((x) => ({ label: x.label, host: hostOf(x.url),
        value: (x.field === 'investment' ? amounts.get(x.value) : undefined) ?? x.value.replace(/ \(company\)$/, '') })),
    ];
  }
  for (const e of (Array.isArray(lisaOf(s).evidence) ? lisaOf(s).evidence as unknown[] : []).map(obj)) {
    const a = obj(e.attributes), host = str(e.domain) ?? hostOf(str(e.url));
    const row = (label: string, value: string | null) => (value ? [{ label, value, host }] : []);
    const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x > 0 ? x : null);
    const amount = (n: number | null, ccy: string | null) => (n && ccy ? money(n * 1e6, ccy) : null);
    const rows = v.category === 'funding' ? [...row('Amount', amount(num(a.amount_m), str(a.currency))), ...row('Round', str(a.round) && cap(words(str(a.round)!)).replace(/^(Series) ([a-z])\b/, (_x, w: string, c: string) => `${w} ${c.toUpperCase()}`))]
      : v.category === 'hiring' ? [...row('Roles', num(a.count)?.toLocaleString('en-US') ?? null), ...row('Job title', str(a.job_title)), ...row('Location', str(a.location))]
      : v.category === 'expansion' ? [...row('Location', str(a.location)), ...row('Investment', amount(num(a.investment_m), str(a.investment_currency)))]
      : v.category === 'leadership' ? [...row('Role', str(a.role) && (str(a.role)!.length <= 4 ? str(a.role)!.toUpperCase() : cap(str(a.role)!))), ...row('Change', str(a.change) && cap(str(a.change)!))]
      : v.category === 'technology' ? row('Technology', str(a.technology)) : [];
    if (rows.length) return rows;
  }
  return [];
}

/** What the summary is about, so a plant, a round and a job ad do not all read alike. */
const EVENT_HEADING: Record<string, string> = { expansion: 'The expansion', hiring: 'The hiring', funding: 'The funding', leadership: 'The appointment', technology: 'The adoption', launch: 'The launch', competitor: 'The competitor’s move' };
const ALIGN: Array<[RegExp, string]> = [
  [/^Matches your target industry:\s*/i, 'Target industry'], [/^In your target geography:\s*/i, 'Target geography'], [/^Relates to your goal:\s*/i, 'Goal'],
];
/** LISA's template sentence (lisa/relevance.ts) that only repeats the links listed right below it. Anything she
 *  says beyond them keeps the sentence. */
const onlyListsLinks = (x: string) => /^Relevant because /i.test(x) && x.replace(/^Relevant because /i, '')
  .replace(/it relates to your goal "[^"]*"/gi, '').replace(/it is in [^"]*?, (an industry you sell to|where you sell)/gi, '').replace(/[^,"]+ is a competitor you track/gi, '')
  .replace(/\band\b|[\s,.]/gi, '') === '';
export interface Report {
  heading: string;
  summary: string | null; shortened: boolean;
  figures: KeyFigure[];
  /** LISA's words, with the Company Brain's quotes restored in full. */
  interpretation: string[];
  alignment: Array<{ label: string; value: string }>;
  limits: string[]; nextAction: string | null;
}
export function signalReport(s: FeedSignal, savedBrain: readonly string[], v: SignalView = signalView(s), h: SignalHeadline = signalHeadline(s, v)): Report {
  const b = dossierBrief(s, v), l = lisaOf(s), raw = obj(s.raw);
  const whole = [str(l.description), str(raw.description), str(raw.summary), s.description, v.excerpt];
  const found = whole.map((t) => factualSummary(t, { headline: h.text })).find(Boolean) ?? null;
  return {
    heading: v.category === 'leadership' && keyFigures(s, v).some((f) => f.value === 'Departure') ? 'The departure' : EVENT_HEADING[v.category] ?? 'The event',
    summary: found?.text ?? null, shortened: !!found?.shortened, figures: keyFigures(s, v),
    interpretation: [b.whyItMatters && b.brainLinks.length > 0 && onlyListsLinks(b.whyItMatters) ? null : b.whyItMatters, b.whyNow].filter((x): x is string => !!x).map((x) => completeBrainQuotes(x, savedBrain)),
    alignment: b.brainLinks.map((x) => {
      const t = completeBrainQuotes(x, savedBrain), m = ALIGN.find(([re]) => re.test(t));
      return m ? { label: m[1], value: t.replace(m[0], '') } : { label: /competitor/i.test(t) ? 'Competitor' : 'Company Brain', value: t };
    }),
    limits: [...b.limits, ...(h.complete ? [] : ['The headline was stored incomplete. The full wording is at the source.'])],
    nextAction: b.nextAction,
  };
}

/** "Company announcement and 2 independent publishers", for the report's header. */
export function sourceTypeLine(src: readonly DossierSource[]): string {
  const n = (k: SourceStanding) => src.filter((x) => x.standing === k).length;
  const i = n('independent'), rest = src.filter((x) => x.standing === 'other');
  const parts = [n('first_party') ? 'Company announcement' : null, i ? `${i} independent ${i === 1 ? 'publisher' : 'publishers'}` : null].filter((x): x is string => !!x);
  if (!parts.length) return rest.length ? rest[0].standingLabel : 'No source stored';
  return parts.join(' and ');
}

// ── company fit ─────────────────────────────────────────────────────────────────────────────
export type FitStatus = 'matched' | 'failed' | 'unknown' | 'not_assessed';
export const FIT_LABEL: Record<FitStatus, string> = { matched: 'Matched', failed: 'Failed', unknown: 'Unknown', not_assessed: 'Not assessed' };
export type FitId = 'industry' | 'geography' | 'size' | 'exclusions' | 'buyer' | 'product' | 'trigger';
export interface FitRow { id: FitId; label: string; /** What the Company Brain asks for. */ criterion: string | null; status: FitStatus; finding: string; by: 'ATLAS' | 'LISA' | null; url: string | null }


const ATLAS_DIMENSION: Record<string, FitId> = {
  industry: 'industry', geography: 'geography', headquarters: 'geography', presence: 'geography',
  company_size: 'size', company_size_band: 'size', exclusion: 'exclusions', excluded_company_types: 'exclusions',
  hiring: 'trigger', signal: 'trigger', funding: 'trigger',
};
/** The sentences lisa/assessment.ts writes, by the criterion each one is about (pinned by a test on assess()). */
function lisaCriterion(line: string): FitId | null {
  if (/headcount|employee count|target company size/i.test(line)) return 'size';
  if (/^facility (in|geography|country)/i.test(line)) return 'geography';
  if (/industry/i.test(line)) return 'industry';
  if (/buyer|decision-maker/i.test(line)) return 'buyer';
  if (/product fit/i.test(line)) return 'product';
  return null;
}
const sentence = (x: string) => { const t = x.charAt(0).toUpperCase() + x.slice(1); return /[.!?]$/.test(t) ? t : `${t}.`; };
const listed = (xs: readonly string[], max = 6) => (xs.length ? `${xs.slice(0, max).join(', ')}${xs.length > max ? ` and ${xs.length - max} more` : ''}` : null);

export function brainCriteria(b: CompanyBrainV2 | null): Record<FitId, string | null> {
  if (!b) return { industry: null, geography: null, size: null, exclusions: null, buyer: null, product: null, trigger: null };
  const t = b.target_customer, z = t.company_size, d = t.disqualifiers;
  return {
    industry: listed(t.industries), geography: listed(t.geography),
    size: z.min != null || z.max != null ? (z.min != null && z.max != null ? `${z.min}–${z.max} employees` : z.min != null ? `${z.min} employees or more` : `Up to ${z.max} employees`) : z.label || null,
    exclusions: listed([...d.industries, ...d.company_types, ...d.domains, ...d.keywords]),
    buyer: listed(b.buyer_personas), product: listed([...t.must_have, ...b.pain_points], 4), trigger: listed(b.triggers),
  };
}

const FIT_ROWS: Array<[FitId, string]> = [
  ['industry', 'Industry'], ['geography', 'Geography'], ['size', 'Employee size'], ['exclusions', 'Exclusions'],
  ['buyer', 'Buyer or decision-maker'], ['product', 'Product fit'], ['trigger', 'Buying trigger'],
];

/**
 * One row per criterion. ATLAS's stored check wins; otherwise what LISA's assessment says about it;
 * otherwise "not assessed". A quoted industry is reported as stated, never as matched: LISA does not
 * compare it with the target, and a market-relevance point is not a qualification.
 */
export function companyFit(s: FeedSignal, brain: CompanyBrainV2 | null, atlas: AtlasRecord | null): FitRow[] {
  const v = signalView(s), crit = brainCriteria(brain);
  const a = obj(obj(lisaOf(s).assessment).icp_fit);
  const lines = [...strs(a.mismatches).map((t) => ({ t, k: 'failed' as const })), ...strs(a.confirmed).map((t) => ({ t, k: 'matched' as const })), ...strs(a.gaps).map((t) => ({ t, k: 'unknown' as const }))];
  return FIT_ROWS.map(([id, label]): FitRow => {
    const base = { id, label, criterion: crit[id] };
    const checks = (atlas?.checks ?? []).filter((c) => ATLAS_DIMENSION[c.dimension] === id);
    if (checks.length) {
      const status: FitStatus = checks.some((c) => c.result === 'fail') ? 'failed' : checks.every((c) => c.result === 'pass') ? 'matched' : 'unknown';
      const lead = checks.find((c) => (status === 'failed' ? c.result === 'fail' : status === 'matched' ? c.result === 'pass' : c.result !== 'pass')) ?? checks[0];
      return { ...base, status, by: 'ATLAS', finding: sentence(lead.reason || `${words(lead.dimension)}: ${lead.result}`), url: checks.find((c) => c.url)?.url ?? null };
    }
    if (id === 'buyer' && atlas?.contact) {
      return { ...base, by: 'ATLAS', url: null, status: atlas.contact === 'verified' ? 'matched' : atlas.contact === 'employment_mismatch' ? 'failed' : 'unknown',
        finding: atlas.contact === 'verified' ? 'A contact in a target role was confirmed.' : atlas.contact === 'employment_mismatch' ? 'The contact found no longer works there.' : 'A contact was found; their role still needs verification.' };
    }
    if (id === 'exclusions' && v.relevance.band === 'excluded') return { ...base, status: 'failed', by: 'LISA', finding: sentence(v.relevance.reasons[0] ?? 'Excluded by your Company Brain'), url: null };
    const said = lines.find((x) => lisaCriterion(x.t) === id);
    if (said) {
      const stated = id === 'industry' && said.k === 'matched';
      const none = id === 'product' && said.k === 'unknown';
      const all = lines.filter((x) => lisaCriterion(x.t) === id).map((x) => sentence(x.t)).join(' ');
      return { ...base, by: none ? null : 'LISA', url: null, status: none ? 'not_assessed' : stated ? 'unknown' : said.k,
        finding: none ? 'Nobody has assessed whether your product fits this company.' : stated ? `${all} Not compared with your target industries yet.` : all };
    }
    if (id === 'trigger') return { ...base, status: 'not_assessed', by: null, finding: `This signal is a ${v.typeLabel.toLowerCase()} event. It has not been checked against your triggers.`, url: null };
    return { ...base, status: 'not_assessed', by: null, finding: 'Not assessed yet.', url: null };
  });
}

/** ATLAS checks and LISA findings that belong to none of the seven criteria, and anything still unread. */
export function otherFindings(s: FeedSignal, atlas: AtlasRecord | null): Array<{ text: string; result: FitStatus; by: 'ATLAS' | 'LISA' }> {
  const a = obj(obj(lisaOf(s).assessment).icp_fit);
  const at = (atlas?.checks ?? []).filter((c) => !ATLAS_DIMENSION[c.dimension]).map((c) => ({
    text: c.dimension === 'rejection' ? sentence(c.reason) : `${sentence(words(c.dimension)).slice(0, -1)}: ${c.reason || c.result}`,
    result: (c.result === 'pass' ? 'matched' : c.result === 'fail' ? 'failed' : 'unknown') as FitStatus, by: 'ATLAS' as const,
  }));
  const li = ([['failed', a.mismatches], ['matched', a.confirmed], ['unknown', a.gaps]] as const).flatMap(([result, xs]) =>
    strs(xs).filter((t) => !lisaCriterion(t)).map((t) => ({ text: sentence(t), result, by: 'LISA' as const })));
  return [...at, ...li];
}

// ── can ATLAS start from this signal? ───────────────────────────────────────────────────────
/** The server's own rule (signalHandoff.ts), run on the row the page holds, so a refusal is explained first. The server still decides. */
export function handoffCheck(s: FeedSignal, brain: CompanyBrainV2 | null): { ok: boolean; detail: string | null } {
  const row = asCanonicalRow(s);
  if (s.store !== 'signal_events') return { ok: false, detail: 'This is an older record. ATLAS starts only from signals in the current store.' };
  const d = brain?.target_customer.disqualifiers;
  const r = buildSignalAtlasHandoff(row, row.workspace_id, d ? { excluded_industries: d.industries, excluded_domains: d.domains } : null);
  return 'detail' in r ? { ok: false, detail: r.detail } : { ok: true, detail: null };
}

export { qualificationGaps };

// ── where a qualification stands ────────────────────────────────────────────────────────────
export type QualificationPhase = 'setup' | 'planning' | 'blocked' | 'approval' | 'running' | 'completed' | 'refused' | 'failed';
interface FlowState {
  state: 'idle' | 'planning' | 'running'; plan: { status: 'ready' | 'blocked' } | null; run: { status: string; outcome: { status: string } | null } | null;
  error: string | null; runStatus: { state: string; label: string } | null; staleApproval: boolean; flexibleUnsupported: boolean;
}
/** One phase from the shared flow's own answers; a run the server did not confirm is never "completed". */
export function qualificationPhase(f: FlowState): QualificationPhase {
  if (f.state !== 'idle') return f.state;
  const r = f.runStatus?.state;
  if (r === 'still_running') return 'running';
  if (r === 'approval_rejected' || r === 'execution_refused' || f.staleApproval) return 'refused';
  if (r === 'execution_failed' || r === 'unknown') return 'failed';
  if (f.run) {
    const o = f.run.outcome?.status ?? f.run.status;
    return o === 'failed' ? 'failed' : o === 'blocked' || o === 'cancelled' ? 'refused' : 'completed';
  }
  if (f.error) return 'failed';
  if (!f.plan) return 'setup';
  return f.plan.status === 'blocked' || f.flexibleUnsupported ? 'blocked' : 'approval';
}

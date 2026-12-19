// CANONICAL SIGNAL → ACTIONS and → ATLAS HANDOFF (Signals recovery, Phases 3 and 5).
//
// One reader of a canonical `signal_events` row for every consumer that acts on it: the Signals
// page's "Recommended" line, ORION, the content agent and the ATLAS discovery handoff. Whatever
// collected the row (Radar, monitoring, LISA, a fixture) — the handoff reads only the stored row,
// so it is PROVIDER-INDEPENDENT: no provider name, actor or API shape appears in it.
//
// What this module guarantees:
//   • Nothing executes. Every action is a recommendation that needs a person (`executes: false`,
//     `requires_approval: true`). There is no outreach action at all.
//   • "Verified" is earned, never asserted: only provider-verified, self-reported or corroborated
//     evidence with a source link, on an active row. AI-inferred or unverified claims are never
//     called verified, whatever their confidence.
//   • A company excluded by the Company Brain gets no discovery action.
//   • A synthetic fixture row is marked as such and can only produce a dry-run handoff.
//
// The ATLAS side (V5, developed in parallel) consumes `SignalAtlasHandoffV1` through the existing
// agent_handoffs store (collab/signalToAtlas.ts); nothing here calls or changes ATLAS.
//
// PURE and import-free, so the web app and the edge functions share it.

import { exclusionMatches } from "./exclusionPhrase.ts";
import { isRedirectUrl, normalizeUrl } from "./lisa/sourceQuality.ts";

export const SIGNAL_ATLAS_HANDOFF_VERSION = "signal-atlas-handoff-v1" as const;

/** The canonical row as stored (signal_events) plus optional evidence rows. */
export interface CanonicalSignalRow {
  id: string;
  workspace_id: string;
  signal_type: string;
  signal_category?: string | null;
  origin?: string | null;
  subject_type?: string | null;
  subject_key?: string | null;
  account_id?: string | null;
  occurred_at?: string | null;
  occurred_at_basis?: string | null;
  observed_at?: string | null;
  verification_status?: string | null;
  confidence?: string | null;
  provider?: string | null;
  source_url?: string | null;
  lifecycle_status?: string | null;
  dedupe_key?: string | null;
  normalized_value?: Record<string, unknown> | null;
  evidence?: Array<{ url?: string | null; excerpt?: string | null; source_type?: string | null }>;
}

/** What the Company Brain says about who is out of scope (ATLAS's own view carries the same). */
export interface HandoffBrainScope {
  excluded_industries?: string[];
  excluded_company_names?: string[];
  excluded_domains?: string[];
  rejected_account_ids?: string[];
}

export type EvidenceLevel = "corroborated" | "self_reported" | "provider_verified" | "single_source" | "contradicted" | "inferred" | "unverified";
export type SignalKind = "hiring" | "expansion" | "funding" | "leadership" | "technology" | "launch" | "competitor" | "other";

const s = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});
const lc = (v: string | null | undefined) => (v ?? "").toLowerCase();

export function isFixtureRow(r: CanonicalSignalRow): boolean {
  return lc(r.provider) === "fixture" || /\.example\.test\b/i.test(r.source_url ?? "") || obj(r.normalized_value).fixture === true;
}

export function signalKind(r: CanonicalSignalRow): SignalKind {
  const t = lc(s(obj(r.normalized_value).radar_signal_type) ?? r.signal_type);
  if (r.subject_type === "competitor" || /competitor/.test(t)) return "competitor";
  if (/hiring|job/.test(t)) return "hiring";
  if (/expansion|employee_growth|new_location/.test(t)) return "expansion";
  if (/funding/.test(t)) return "funding";
  if (/leader|role_changed|person_left/.test(t)) return "leadership";
  if (/integration|technolog|implementation/.test(t)) return "technology";
  if (/launch|release/.test(t)) return "launch";
  return "other";
}

/** The evidence level as stored. LISA's counted level wins; otherwise the row's own status. */
export function evidenceLevel(r: CanonicalSignalRow): EvidenceLevel {
  const lisa = obj(obj(r.normalized_value).lisa);
  const counted = s(obj(lisa.verification).level);
  if (counted && ["corroborated", "self_reported", "single_source", "contradicted"].includes(counted)) return counted as EvidenceLevel;
  if (/ai|inferred|llm/.test(lc(r.origin)) || obj(r.normalized_value).ai_inferred === true) return "inferred";
  const v = lc(r.verification_status);
  if (v === "provider_verified" || v === "self_reported") return v;
  return "unverified";
}

/** Verified = sourced, active, and evidenced beyond a single unconfirmed or inferred claim. */
export function isVerifiedSignal(r: CanonicalSignalRow): boolean {
  const level = evidenceLevel(r);
  const active = !r.lifecycle_status || r.lifecycle_status === "active";
  return active && !!s(r.source_url) && (level === "corroborated" || level === "self_reported" || level === "provider_verified");
}

/**
 * D1 · A SINGLE SOURCE LISA ACTUALLY READ may start a ONE-COMPANY qualification. It is still NOT
 * "verified" (isVerifiedSignal is unchanged and every other caller keeps its meaning): ATLAS is
 * told the basis, and its job is to confirm the company. Accepted only when ALL hold:
 *   * the counted evidence level is single_source (never contradicted, inferred or unverified);
 *   * LISA read THIS signal's own source URL (not a redirect), within HELD_FACT_MAX_AGE_DAYS;
 *   * that source is an original article or an official announcement (not social, syndicated or other);
 *   * the read kept grounded facts (value + verbatim excerpt + URL) naming the company AND the event.
 */
export const GROUNDED_SOURCE_CLASSES = ["independent_reporting", "official_announcement"] as const;
export function groundedSingleSource(r: CanonicalSignalRow, now: Date = new Date()): boolean {
  if (evidenceLevel(r) !== "single_source") return false;
  if (r.lifecycle_status && r.lifecycle_status !== "active") return false;
  const src = s(r.source_url);
  if (!src || isRedirectUrl(src)) return false;
  const h = heldFacts(r);
  if (!h?.read_at || !h.source_url) return false;
  const readAt = Date.parse(h.read_at);
  if (!Number.isFinite(readAt) || now.getTime() - readAt > HELD_FACT_MAX_AGE_DAYS * 86_400_000 || readAt > now.getTime() + 86_400_000) return false;
  if (normalizeUrl(h.source_url) !== normalizeUrl(src)) return false;
  if (!(GROUNDED_SOURCE_CLASSES as readonly string[]).includes(h.source_class ?? "")) return false;
  return "company_name" in h.facts && ("event_type" in h.facts || "event_description" in h.facts);
}

/** Who may start a one-company ATLAS qualification: a verified signal, or a grounded single source. */
export function handoffEligible(r: CanonicalSignalRow, now: Date = new Date()): "verified" | "grounded_single_source" | null {
  if (isVerifiedSignal(r)) return "verified";
  return groundedSingleSource(r, now) ? "grounded_single_source" : null;
}

export interface SignalCompany { name: string | null; domain: string | null; domain_verified: boolean; account_id: string | null }

export function signalCompany(r: CanonicalSignalRow): SignalCompany {
  const nv = obj(r.normalized_value);
  const lc_ = obj(obj(nv.lisa).company);
  const name = s(lc_.name) ?? s(nv.company_name) ?? (r.subject_type === "competitor" ? s(r.subject_key) : null);
  const domain = s(lc_.domain) ?? s(nv.company_domain)
    ?? (/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(r.subject_key ?? "") ? s(r.subject_key)!.toLowerCase() : null);
  // A domain counts as verified only when the source IS that company's own site, or it is a stored account.
  let host: string | null = null;
  try { host = r.source_url ? new URL(r.source_url).hostname.replace(/^www\./, "").toLowerCase() : null; } catch { host = null; }
  const domain_verified = !!domain && (!!r.account_id || (!!host && (host === domain || host.endsWith(`.${domain}`))));
  return { name: name ?? (domain ?? null), domain, domain_verified, account_id: r.account_id ?? null };
}

export function exclusionMatch(r: CanonicalSignalRow, scope: HandoffBrainScope | null): string | null {
  if (!scope) return null;
  const c = signalCompany(r);
  const nv = obj(r.normalized_value);
  const industry = lc(s(nv.company_industry) ?? s(nv.industry));
  if (c.domain && (scope.excluded_domains ?? []).map(lc).includes(lc(c.domain))) return `excluded domain ${c.domain}`;
  if (c.name && (scope.excluded_company_names ?? []).map(lc).includes(lc(c.name))) return `excluded company ${c.name}`;
  if (c.account_id && (scope.rejected_account_ids ?? []).includes(c.account_id)) return "an account you rejected";
  // ONE exclusion rule for every agent (exclusionPhrase.ts, the matcher ATLAS discovery uses): whole
  // words plus the reviewed aliases — "oil" never excludes a toilet maker, "crypto" excludes "Cryptocurrency".
  const ind = (scope.excluded_industries ?? []).find((x) => industry && exclusionMatches(industry, x));
  if (ind) return `excluded industry ${ind}`;
  return null;
}

export interface IcpRelevance { band: string | null; score: number | null; reasons: string[] }
export function icpRelevance(r: CanonicalSignalRow): IcpRelevance {
  const nv = obj(r.normalized_value);
  const rel = obj(obj(nv.lisa).relevance);
  const reasons = Array.isArray(rel.reasons) ? (rel.reasons as unknown[]).filter((x): x is string => typeof x === "string")
    : Array.isArray(nv.matched_icp) ? (nv.matched_icp as unknown[]).filter((x): x is string => typeof x === "string") : [];
  const score = typeof rel.score === "number" ? rel.score : typeof nv.icp_score === "number" ? nv.icp_score as number : null;
  return { band: s(rel.band), score, reasons };
}

// ── recommended actions (never executed here) ────────────────────────────────────────────────
export type SignalActionKind = "atlas_discovery" | "competitor_review" | "content_topic" | "orion_brief";
export interface SignalAction {
  kind: SignalActionKind;
  agent: "atlas" | "orion" | "lyra";
  label: string;
  why: string;
  requires_approval: true;
  executes: false;
}

const act = (kind: SignalActionKind, agent: SignalAction["agent"], label: string, why: string): SignalAction =>
  ({ kind, agent, label, why, requires_approval: true, executes: false });

export function recommendedSignalActions(r: CanonicalSignalRow, scope: HandoffBrainScope | null = null): { actions: SignalAction[]; held: string[] } {
  const held: string[] = [];
  const actions: SignalAction[] = [];
  const kind = signalKind(r);
  const verified = isVerifiedSignal(r);
  const c = signalCompany(r);
  const excluded = exclusionMatch(r, scope);
  const fixture = isFixtureRow(r);
  if (fixture) held.push("test fixture — actions are dry-run only");
  if (r.lifecycle_status && r.lifecycle_status !== "active") { held.push(`signal is ${r.lifecycle_status}`); return { actions, held }; }
  if (!verified) held.push("not verified — confirm the source before acting on it");
  if (excluded) held.push(`no discovery: ${excluded}`);

  if (kind === "competitor") {
    actions.push(act("competitor_review", "orion", `Review ${c.name ?? "the competitor"}'s move`, "A competitor changed something; check positioning before it reaches deals."));
  } else if (verified && !excluded && c.name && kind !== "other") {
    actions.push(act("atlas_discovery", "atlas", `Ask ATLAS to qualify ${c.name}`,
      `${c.name} shows a ${kind} signal that matches what your Company Brain watches for. ATLAS checks fit before anyone is contacted.`));
  }
  if (verified) {
    actions.push(act("orion_brief", "orion", "Include in ORION's next brief", "Verified, current and sourced — worth an executive look."));
    if (kind !== "other") actions.push(act("content_topic", "lyra", `Content topic: what ${kind} moves like this mean for buyers`,
      "A sourced market event; content cites it and never adds facts it does not contain."));
  }
  return { actions, held };
}

// ── the ATLAS handoff ─────────────────────────────────────────────────────────────────────────
export interface SignalAtlasHandoffV1 {
  version: typeof SIGNAL_ATLAS_HANDOFF_VERSION;
  workspace_id: string;
  idempotency_key: string;
  is_fixture: boolean;
  signal: {
    id: string; store: "signal_events"; type: string; kind: SignalKind;
    event_date: string | null; event_date_basis: string | null; detected_at: string | null; dedupe_key: string | null;
  };
  company: SignalCompany & { name: string };
  evidence: Array<{ url: string; excerpt: string | null; source_type: string | null }>;
  verification: { level: EvidenceLevel; verified: boolean; confidence: string | null; basis?: "verified" | "grounded_single_source" };
  icp_relevance: IcpRelevance;
  exclusion_check: { checked: boolean; matched: null };
  recommended_discovery_action: {
    kind: "qualify_company";
    mode: "proposal" | "dry_run_only";
    query: string;
    requested_count: 1;
    company_domain: string | null;
    requires_approval: true;
    paid_discovery: "requires_mission_approval";
  };
  guardrails: { contact_enrichment: false; outreach: false; note: string };
  /** V2.2: reuse these instead of paying to find them again; research only `research_needs`. */
  held_facts?: HeldFactsV1 | null;
  research_needs?: ResearchNeed[];
  /**
   * D1 · THE STRUCTURED TARGET (proposal, docs/integration/D1_STRUCTURED_HANDOFF_INTERFACE.md).
   * Server-built from the canonical row; the planner reads THIS, never a re-interpretation of
   * `recommended_discovery_action.query`. Not consumed by mission planning until Account 1 confirms.
   */
  qualification_target?: SignalQualificationTargetV1;
}

// ── D1 · structured LISA → ATLAS qualification target ─────────────────────────────────────────
//
// The live mission interpreter cannot read a name-only company out of free text ("Qualify
// AmericanMaid Plastics Inc. as a customer" → two REQUIRED `unsupported` items, approval refused).
// A hand-off already knows WHICH company it means; these fields carry that authoritatively.
// Every value is read from the stored row (never the client, never a model). Identity is stated
// with its basis: an unresolved company is a RESEARCH TARGET for approved providers, and nothing
// here says "verified" unless the row itself proves it (a linked account, or the source is the
// company's own site).
export const SIGNAL_QUALIFICATION_TARGET_VERSION = "signal-qualification-target-v1" as const;

/** How the company is identified BEFORE any provider runs. */
export type TargetIdentityStatus =
  | "linked_account"     // the row is attached to a stored account
  | "company_site"       // the source is the company's own site (domain = source host)
  | "domain_unverified"  // a domain was stated or inferred, but nothing confirms it is this company's
  | "name_only";         // only a name: identity must be researched

/** What qualification must establish (or confirm) with approved providers. */
export type QualificationField = "identity" | "domain" | "industry" | "headquarters_country" | "size_band";
export const QUALIFICATION_FIELDS: readonly QualificationField[] = ["identity", "domain", "industry", "headquarters_country", "size_band"];

/** A value already held, with WHERE it came from. `source_stated` is never "verified". */
export interface TargetKnownValue { value: string | number; basis: "linked_account" | "company_site" | "source_stated"; source_url: string | null }

export interface SignalQualificationTargetV1 {
  version: typeof SIGNAL_QUALIFICATION_TARGET_VERSION;
  workspace_id: string;
  source_signal_id: string;
  company_name: string;
  /** Only when known; `company_domain_basis` says how. Never used as proof when "unverified". */
  company_domain: string | null;
  company_domain_basis: "linked_account" | "company_site" | "unverified" | null;
  account_id: string | null;
  source_url: string;
  signal_type: string;
  signal_kind: SignalKind;
  /** The source's own headline (or LISA's stored description) — verbatim, never generated. */
  signal_summary: string | null;
  /** The source's publication/event date, only when the SOURCE stated it. */
  published_at: string | null;
  published_at_basis: "source_reported" | "unknown";
  identity: {
    status: TargetIdentityStatus;
    /** True only for linked_account / company_site. A grounded article naming the company is NOT identity proof. */
    verified: boolean;
    /** Fields the approved providers must establish before the company can be called qualified. */
    research_required: QualificationField[];
  };
  /** Values already held, by field, with their basis — the planner reuses, never re-buys, and never upgrades them. */
  known: Partial<Record<"industry" | "headquarters_country" | "facility_region", TargetKnownValue>>;
  qualification_objective: {
    kind: "qualify_company";
    requested_count: 1;
    /** The workspace's Company Brain ICP is the criteria; the target adds no requirements of its own. */
    criteria: "company_brain";
    establish: QualificationField[];
    /** Identity research is allowed (and required) through APPROVED providers only. */
    identity_research: "approved_providers_only";
    /** An identity no provider confirms ends in review — never "qualified". */
    if_identity_unresolved: "review_not_qualified";
    contact_enrichment: false;
    outreach: false;
    additional_company_search: false;
  };
  evidence_basis: "verified" | "grounded_single_source";
  provenance: { built_by: "server"; from: "signal_events"; row_id: string };
}

const TARGET_SUMMARY_MAX = 300;

/** PURE. The structured target for one hand-off row; null when the row cannot name a company. */
export function buildQualificationTarget(r: CanonicalSignalRow, workspace_id: string, basis: "verified" | "grounded_single_source"): SignalQualificationTargetV1 | null {
  const c = signalCompany(r);
  const source = s(r.source_url);
  if (!c.name || !source) return null;
  const nv = obj(r.normalized_value);
  const lisa = obj(nv.lisa);
  let host: string | null = null;
  try { host = new URL(source).hostname.replace(/^www\./, "").toLowerCase(); } catch { host = null; }
  const onCompanySite = !!c.domain && !!host && (host === c.domain || host.endsWith(`.${c.domain}`));
  const status: TargetIdentityStatus = c.account_id ? "linked_account" : onCompanySite ? "company_site" : c.domain ? "domain_unverified" : "name_only";
  const domainBasis = !c.domain ? null : c.account_id ? "linked_account" : onCompanySite ? "company_site" : "unverified";
  const verified = status === "linked_account" || status === "company_site";
  const held = heldFacts(r);
  const hf = held?.facts ?? {};
  // Dates: the source's own publication date first, then a source-reported event date. Never derived.
  const pub = typeof hf.publication_date?.value === "string" ? hf.publication_date.value : null;
  const evd = s(r.occurred_at_basis) === "source_reported" ? (s(lisa.event_date) ?? s(r.occurred_at)) : null;
  const published_at = (pub ?? evd)?.slice(0, 10) ?? null;
  const summaryRaw = s(lisa.title) ?? s(nv.title) ?? s(lisa.description) ?? s(nv.description);
  const signal_summary = summaryRaw ? summaryRaw.slice(0, TARGET_SUMMARY_MAX) : null;
  const known: SignalQualificationTargetV1["known"] = {};
  const take = (field: string, as: keyof SignalQualificationTargetV1["known"]) => {
    const f = hf[field];
    if (f && (typeof f.value === "string" || typeof f.value === "number")) known[as] = { value: f.value, basis: "source_stated", source_url: f.source_url ?? source };
  };
  take("industry", "industry");
  take("facility_country", "headquarters_country");
  take("facility_region", "facility_region");
  // Identity proof can come only from a linked account or the company's own site; everything
  // else — including industry and location an article states — is confirmed by approved providers.
  const research_required = QUALIFICATION_FIELDS.filter((f) =>
    f === "identity" || f === "domain" ? !verified : true);
  return {
    version: SIGNAL_QUALIFICATION_TARGET_VERSION,
    workspace_id,
    source_signal_id: r.id,
    company_name: c.name,
    company_domain: c.domain,
    company_domain_basis: domainBasis,
    account_id: c.account_id,
    source_url: source,
    signal_type: r.signal_type,
    signal_kind: signalKind(r),
    signal_summary,
    published_at,
    published_at_basis: published_at ? "source_reported" : "unknown",
    identity: { status, verified, research_required },
    known,
    qualification_objective: {
      kind: "qualify_company", requested_count: 1, criteria: "company_brain", establish: [...QUALIFICATION_FIELDS],
      identity_research: "approved_providers_only", if_identity_unresolved: "review_not_qualified",
      contact_enrichment: false, outreach: false, additional_company_search: false,
    },
    evidence_basis: basis,
    provenance: { built_by: "server", from: "signal_events", row_id: r.id },
  };
}

export type HandoffRefusal = "wrong_workspace" | "not_active" | "not_verified" | "no_company" | "excluded" | "not_a_discovery_signal" | "icp_mismatch";

export function buildSignalAtlasHandoff(r: CanonicalSignalRow, workspace_id: string, scope: HandoffBrainScope | null, now: Date = new Date()):
  { ok: true; handoff: SignalAtlasHandoffV1 } | { ok: false; reason: HandoffRefusal; detail: string } {
  if (r.workspace_id !== workspace_id) return { ok: false, reason: "wrong_workspace", detail: "The signal belongs to another workspace." };
  if (r.lifecycle_status && r.lifecycle_status !== "active") return { ok: false, reason: "not_active", detail: `The signal is ${r.lifecycle_status}.` };
  const eligibility = handoffEligible(r, now);
  if (!eligibility) return { ok: false, reason: "not_verified", detail: "Only a verified signal, or a single original source LISA read and grounded, can start discovery." };
  const kind = signalKind(r);
  if (kind === "competitor" || kind === "other") return { ok: false, reason: "not_a_discovery_signal", detail: "Competitor and unclassified signals go to review, not discovery." };
  const company = signalCompany(r);
  if (!company.name) return { ok: false, reason: "no_company", detail: "The signal does not identify a company." };
  const ex = exclusionMatch(r, scope);
  if (ex) return { ok: false, reason: "excluded", detail: `Excluded by your Company Brain (${ex}).` };
  // V2.2: a CONFIRMED hard mismatch (stated in the read source) prevents qualification.
  const held = heldFacts(r);
  if (held?.assessment?.prospect_status === "not_a_prospect") {
    return { ok: false, reason: "icp_mismatch", detail: `Not a prospect for your ICP: ${held.assessment.mismatches.join("; ") || "a confirmed mismatch"}.` };
  }
  const nv = obj(r.normalized_value);
  const lisaEv = Array.isArray(obj(nv.lisa).evidence) ? obj(nv.lisa).evidence as Array<Record<string, unknown>> : [];
  const evRows = (r.evidence ?? []).length ? r.evidence! : lisaEv.map((e) => ({ url: s(e.url), excerpt: s(e.excerpt), source_type: s(e.source_type) }));
  const evidence = evRows.filter((e) => s(e.url)).map((e) => ({ url: s(e.url)!, excerpt: s(e.excerpt), source_type: s(e.source_type) }));
  if (!evidence.length) evidence.push({ url: r.source_url!, excerpt: s(nv.excerpt) ?? s(nv.description), source_type: s(nv.source_type) });
  const basis = s(r.occurred_at_basis);
  const fixture = isFixtureRow(r);
  return { ok: true, handoff: {
    version: SIGNAL_ATLAS_HANDOFF_VERSION,
    workspace_id,
    idempotency_key: `signal_atlas:${workspace_id}:${r.id}`,
    is_fixture: fixture,
    signal: { id: r.id, store: "signal_events", type: r.signal_type, kind,
      event_date: basis === "unknown" ? null : (s(obj(nv.lisa).event_date) ?? s(r.occurred_at)), event_date_basis: basis,
      detected_at: s(r.observed_at), dedupe_key: s(r.dedupe_key) },
    company: { ...company, name: company.name },
    evidence,
    verification: { level: evidenceLevel(r), verified: eligibility === "verified", confidence: s(r.confidence), basis: eligibility },
    icp_relevance: icpRelevance(r),
    exclusion_check: { checked: !!scope, matched: null },
    recommended_discovery_action: {
      kind: "qualify_company", mode: fixture ? "dry_run_only" : "proposal",
      query: `Qualify ${company.name}${company.domain ? ` (${company.domain})` : ""} as a customer`,
      requested_count: 1, company_domain: company.domain_verified ? company.domain : null,
      requires_approval: true, paid_discovery: "requires_mission_approval",
    },
    guardrails: { contact_enrichment: false, outreach: false,
      note: "A signal is a reason to research a company, not permission to contact anyone." },
    held_facts: heldFacts(r),
    research_needs: researchNeeds(r),
    ...(() => { const t = buildQualificationTarget(r, workspace_id, eligibility); return t ? { qualification_target: t } : {}; })(),
  } };
}

// ══ SHARED SIGNAL INTELLIGENCE (cross-agent synchronization, 2026-12-01) ══════════════════════
//
// ONE serialization of a canonical signal for EVERY agent (LISA, ORION, ATLAS, LYRA) and for the
// Signals card. Before this, LISA's prompt carried the band and the first two relevance reasons
// only (so it explained +25 and +20 of five contributions), and no agent was told a row was
// SYNTHETIC — the only hint was "[TEST FIXTURE]" buried in a description, and ORION's evidence
// classifier labelled the fixture "observed fact, verified by 2+ independent sources".
// Everything below reads only the stored row. PURE and import-free.

export interface ScoreContribution { label: string; points: number }
export interface SignalBrief {
  id: string;
  ref: string;                       // "signal_events:<id>"
  company: string | null;
  domain: string | null;
  title: string;
  kind: SignalKind;
  event_date: string | null;
  detected_at: string | null;
  is_fixture: boolean;
  provenance: { provider: string | null; origin: string | null; source_url: string | null; sources: string[] };
  /** Every evidence record (URL + source type), so an agent can cite each one, not just the primary. */
  evidence_list: Array<{ url: string; source_type: string | null }>;
  verification: { level: EvidenceLevel; verified: boolean; independent_sources: number | null; confidence: string | null };
  relevance: { score: number | null; band: string | null; contributions: ScoreContribution[]; contributions_total: number;
    other_reasons: string[]; why_now: string | null; why_it_matters: string | null };
  qualification_gaps: string[];
  /**
   * Industry EVIDENCE recorded for the company: the provider's label and LISA's own industry
   * match ("Matches your target industry: Manufacturing" → "Manufacturing"). Empty = none recorded.
   */
  industry_evidence: string[];
  /** V2.2: facts LISA read from the original source (null when never read) and what is still to research. */
  held_facts?: HeldFactsV1 | null;
  research_needs?: ResearchNeed[];
  /**
   * V2.2: the prospect assessment, kept apart from market relevance. `pending` is never a confirmed fit:
   * LISA does not know the buyer, so a LISA row is at best `unqualified` until ATLAS qualifies it.
   */
  prospect?: { status: string; icp_fit: string | null; timing: string | null; event_confidence: string | null } | null;
  allowed_actions: string[];
  prohibited_actions: string[];
}

/** "Company expansion (+25)" → { label: "Company expansion", points: 25 }; also "(−15)". */
export function scoreContributions(reasons: readonly unknown[]): { contributions: ScoreContribution[]; other: string[] } {
  const contributions: ScoreContribution[] = []; const other: string[] = [];
  for (const r of reasons) {
    if (typeof r !== "string") continue;
    const m = r.match(/^(.*?)\s*\(\s*([+\-−])\s*(\d+)\s*\)\s*$/);
    if (m) contributions.push({ label: m[1].trim(), points: (m[2] === "+" ? 1 : -1) * Number(m[3]) });
    else other.push(r);
  }
  return { contributions, other };
}

// ── LISA V2.2 · HELD FACTS: what LISA already read, for ATLAS and ORION to reuse ──────────────
//
// A LISA row read from its original source carries `lisa.facts` (lisa-event-facts-v1): every fact
// with a verbatim excerpt and its source URL, validated against the page. ATLAS must not buy again
// what is already held: `heldFacts` exposes the reusable facts and `researchNeeds` lists ONLY what is
// missing, stale, contradictory, ungrounded or of the wrong scope. Rows without facts (V2.1 and
// earlier) simply have no held facts — every field is a research need, as before.

export const HELD_FACTS_VERSION = "signal-held-facts-v1" as const;
/** A fact read more than this many days ago is re-checked, not reused. */
export const HELD_FACT_MAX_AGE_DAYS = 180;
/** The facts ATLAS qualification uses, in the order it needs them. */
export const ATLAS_FACT_FIELDS = ["company_name", "company_domain", "employee_count", "facility_country", "facility_region",
  "facility_city", "industry", "event_type", "announcement_date", "investment", "planned_jobs", "operating_partner"] as const;

export interface HeldFact {
  value: string | number; unit: string | null; scope: string | null; qualifier: string | null; precision: string | null;
  excerpt: string; source_url: string;
}
export interface HeldFactsV1 {
  version: typeof HELD_FACTS_VERSION;
  read_at: string | null;
  source_url: string | null;
  /** The company's own announcement is never independent corroboration. */
  source_class: string | null;
  facts: Record<string, HeldFact>;
  /** LISA's separated assessment (event confidence ≠ ICP fit ≠ timing ≠ opportunity). */
  assessment: { prospect_status: string | null; icp_fit: string | null; event_confidence: string | null; timing: string | null;
    mismatches: string[]; gaps: string[] } | null;
}
export interface ResearchNeed { field: string; reason: "missing" | "stale" | "contradictory" | "ungrounded" | "partial_scope"; detail: string }

/** The facts LISA holds for this row (null when it was never read from its source). PURE. */
/** Fields the event's read sources state differently (`lisa.facts.conflicts`, V2.2). PURE. */
export function conflictedFields(r: CanonicalSignalRow): Set<string> {
  const c = obj(obj(obj(r.normalized_value).lisa).facts).conflicts;
  return new Set((Array.isArray(c) ? c : []).map((x) => s(obj(x).field)).filter((x): x is string => !!x));
}

export function heldFacts(r: CanonicalSignalRow): HeldFactsV1 | null {
  const lisa = obj(obj(r.normalized_value).lisa);
  const f = obj(lisa.facts);
  const a = obj(lisa.assessment);
  const list = Array.isArray(f.facts) ? f.facts as Array<Record<string, unknown>> : [];
  const assessment = Object.keys(a).length ? {
    prospect_status: s(a.prospect_status), icp_fit: s(obj(a.icp_fit).status), event_confidence: s(obj(a.event_confidence).level),
    timing: s(obj(a.timing).status),
    mismatches: (Array.isArray(obj(a.icp_fit).mismatches) ? obj(a.icp_fit).mismatches as unknown[] : []).filter((x): x is string => typeof x === "string"),
    gaps: (Array.isArray(obj(a.icp_fit).gaps) ? obj(a.icp_fit).gaps as unknown[] : []).filter((x): x is string => typeof x === "string"),
  } : null;
  if (!list.length && !assessment) return null;
  const facts: Record<string, HeldFact> = {};
  // A field the event's read sources state differently is never held (it stays a research need).
  const disputed = conflictedFields(r);
  for (const x of list) {
    const field = s(x.field), excerpt = s(x.excerpt), url = s(x.source_url) ?? s(f.source_url);
    if (field && disputed.has(field)) continue;
    const value = typeof x.value === "number" || typeof x.value === "string" ? x.value : null;
    // Grounded only: a value with its verbatim passage and source. Anything else is not held.
    if (!field || value === null || !excerpt || !url || field in facts) continue;
    facts[field] = { value, unit: s(x.unit), scope: s(x.scope), qualifier: s(x.qualifier), precision: s(x.precision), excerpt, source_url: url };
  }
  return { version: HELD_FACTS_VERSION, read_at: s(f.read_at), source_url: s(f.source_url), source_class: s(f.source_class), facts, assessment };
}

/** What ATLAS still has to research for this row — never what LISA already holds and is current. PURE. */
export function researchNeeds(r: CanonicalSignalRow, now: Date = new Date()): ResearchNeed[] {
  const h = heldFacts(r);
  const needs: ResearchNeed[] = [];
  const read = h?.read_at ? Date.parse(h.read_at) : NaN;
  const stale = Number.isFinite(read) && (now.getTime() - read) / 86_400_000 > HELD_FACT_MAX_AGE_DAYS;
  const contradicted = evidenceLevel(r) === "contradicted";
  const disputed = conflictedFields(r);
  for (const field of ATLAS_FACT_FIELDS) {
    const f = h?.facts[field];
    if (disputed.has(field)) { needs.push({ field, reason: "contradictory", detail: "the event's read sources state different values" }); continue; }
    if (!f) {
      // A domain verified some other way (company site / account) is not a need.
      if (field === "company_domain" && signalCompany(r).domain_verified) continue;
      // Optional event detail: only the core identity/size/geography/industry fields are needs when absent.
      if (["facility_city", "facility_region", "investment", "planned_jobs", "operating_partner"].includes(field)) continue;
      needs.push({ field, reason: h ? "missing" : "ungrounded", detail: h ? "the read source does not state it" : "LISA has not read this event's original source" });
      continue;
    }
    if (contradicted) { needs.push({ field, reason: "contradictory", detail: "the event's sources contradict each other" }); continue; }
    if (stale) { needs.push({ field, reason: "stale", detail: `read on ${h!.read_at!.slice(0, 10)}, more than ${HELD_FACT_MAX_AGE_DAYS} days ago` }); continue; }
    if (field === "employee_count" && f.scope !== "company" && f.scope !== "global") {
      needs.push({ field, reason: "partial_scope", detail: `the source gives ${f.value} ${f.scope ?? ""} employees, not the whole company`.replace(/\s+/g, " ") });
    }
  }
  return needs;
}

/** What the target market requires that this row cannot establish (never guessed). */
function gapsFor(r: CanonicalSignalRow, scope: { size?: { min: number | null; max: number | null } | null; requiresDomain?: boolean } | null): string[] {
  const nv = obj(r.normalized_value);
  const lisa = obj(nv.lisa);
  const gaps: string[] = [];
  const employees = nv.employee_count ?? obj(lisa.company).employee_count ?? null;
  const held = heldFacts(r);
  // V2.2: a confirmed mismatch from LISA's assessment is stated first — it prevents qualification.
  for (const m of held?.assessment?.mismatches ?? []) gaps.push(`ICP mismatch: ${m}`);
  if (typeof employees !== "number" && held?.facts.employee_count && held.facts.employee_count.scope !== "company" && held.facts.employee_count.scope !== "global") {
    gaps.push(`company-wide employee count unknown (the source gives ${held.facts.employee_count.value} ${held.facts.employee_count.scope ?? ""} employees only)`.replace(/\s+/g, " ").replace(" )", ")"));
  } else if (typeof employees !== "number") {
    const size = scope?.size;
    gaps.push(size && (size.min != null || size.max != null)
      ? `employee count unknown — cannot confirm the ${size.min ?? "?"}–${size.max ?? "?"} employee target`
      : "employee count unknown");
  }
  const c = signalCompany(r);
  if (!c.domain_verified && !held?.facts.company_domain) gaps.push("company domain not verified from the company's own site");
  if (held?.facts.operating_partner) gaps.push(`operated by a partner (${held.facts.operating_partner.value}) — confirm which company is the buyer`);
  gaps.push("no buyer or decision-maker identified");
  if (!s(r.occurred_at) && !s(lisa.event_date)) gaps.push("event date unknown");
  return gaps;
}

export function signalBrief(r: CanonicalSignalRow, scope: { size?: { min: number | null; max: number | null } | null } | null = null): SignalBrief {
  const nv = obj(r.normalized_value);
  const lisa = obj(nv.lisa);
  const rel = obj(lisa.relevance);
  const ver = obj(lisa.verification);
  const fixture = isFixtureRow(r);
  const c = signalCompany(r);
  const { contributions, other } = scoreContributions(Array.isArray(rel.reasons) ? rel.reasons as unknown[] : []);
  // The stored evidence rows win (withEvidenceRows); an inline lisa.evidence array is the fallback.
  const evidence = (r.evidence && r.evidence.length ? r.evidence : Array.isArray(lisa.evidence) ? lisa.evidence : []) as Array<Record<string, unknown>>;
  const sources = [...new Set([s(r.source_url), ...evidence.map((e) => s(e.url))].filter((x): x is string => !!x))];
  const level = evidenceLevel(r);
  const verified = isVerifiedSignal(r);
  const allowed = fixture
    ? ["explain the signal as a TEST FIXTURE", "use it to test or demonstrate the workflow", "prepare a planning-only qualification or content outline, labelled as fixture-based"]
    : ["review the evidence", "include it in ORION's brief", ...(verified ? ["propose an ATLAS qualification (approval required)", "suggest a content topic that cites the source"] : ["confirm the source before acting"])];
  const prohibited = fixture
    ? ["present it as real market evidence", "research the company on the live web or with paid providers", "enrich contacts or start outreach", "publish content that cites it", "start paid discovery"]
    : ["send outreach automatically", "state anything the sources do not say", ...(verified ? [] : ["call it verified"])];
  return {
    id: r.id, ref: `signal_events:${r.id}`,
    company: c.name, domain: c.domain,
    title: s(lisa.title) ?? s(nv.title) ?? r.signal_type.replace(/_/g, " "),
    kind: signalKind(r),
    event_date: s(r.occurred_at_basis) === "unknown" ? null : (s(lisa.event_date) ?? s(r.occurred_at)?.slice(0, 10) ?? null),
    detected_at: s(r.observed_at),
    is_fixture: fixture,
    provenance: { provider: s(r.provider), origin: s(r.origin), source_url: s(r.source_url), sources },
    evidence_list: (() => {
      const seen = new Set<string>(); const out: Array<{ url: string; source_type: string | null }> = [];
      for (const e of evidence) { const u = s(e.url); if (u && !seen.has(u)) { seen.add(u); out.push({ url: u, source_type: s(e.source_type) }); } }
      const primary = s(r.source_url);
      if (primary && !seen.has(primary)) out.unshift({ url: primary, source_type: null });
      return out;
    })(),
    verification: { level, verified, independent_sources: typeof ver.independent_sources === "number" ? ver.independent_sources : null,
      confidence: s(r.confidence) ?? s(ver.confidence) },
    relevance: { score: typeof rel.score === "number" ? rel.score : null, band: s(rel.band), contributions,
      contributions_total: contributions.reduce((a, x) => a + x.points, 0), other_reasons: other,
      why_now: s(rel.why_now), why_it_matters: s(rel.why_it_matters) },
    qualification_gaps: gapsFor(r, scope),
    industry_evidence: [...new Set([s(nv.company_industry), s(nv.industry), s(obj(obj(nv.lisa).company).industry),
      ...contributions.map((c) => /target industry:\s*(.+)$/i.exec(c.label)?.[1]?.trim() ?? null),
      typeof heldFacts(r)?.facts.industry?.value === "string" ? String(heldFacts(r)!.facts.industry.value) : null].filter((x): x is string => !!x))],
    held_facts: heldFacts(r),
    research_needs: researchNeeds(r),
    prospect: (() => { const a = heldFacts(r)?.assessment; return a ? { status: a.prospect_status ?? "unqualified", icp_fit: a.icp_fit, timing: a.timing, event_confidence: a.event_confidence } : null; })(),
    allowed_actions: allowed,
    prohibited_actions: prohibited,
  };
}

export const FIXTURE_RULES = [
  "SYNTHETIC TEST DATA: a signal marked TEST FIXTURE was produced by fixture mode to test the workflow. It is NOT market evidence.",
  "- Always say so when you mention it (e.g. \"Kestrel Fixture Fabrication — a synthetic test fixture\"). Never describe it as real, \"reported\" or \"announced\".",
  "- Never recommend live web research, paid discovery, contact enrichment, outreach or publishing for a fixture company.",
  "- You may explain how the workflow WOULD treat such an event, and prepare planning-only outlines labelled as fixture-based.",
].join("\n");

/** One stored `signal_event_evidence` row, as a loader reads it. */
export interface EvidenceRowLike { signal_event_id: string; source_url: string | null; normalized_value?: Record<string, unknown> | null }

/**
 * Attach each event's stored evidence rows (`signal_event_evidence`) to the event, in memory.
 *
 * WHY (hosted acceptance, 2026-12-02): LISA writes its evidence ONLY as rows in signal_event_evidence;
 * `normalized_value.lisa` carries no evidence array. Readers that used the event row alone saw just the
 * primary `source_url`, so LISA Analyze reported one URL for a signal with three. This sets
 * `row.evidence` (read by signalBrief and the ATLAS handoff) and, for LISA rows, `lisa.evidence`
 * (read by the Signals card). Rows of other events or workspaces are ignored; nothing is written.
 */
export function withEvidenceRows<T extends CanonicalSignalRow>(rows: readonly T[], evidence: readonly EvidenceRowLike[] | null | undefined): T[] {
  const by = new Map<string, Array<{ url: string; domain: string | null; source_type: string | null; excerpt: string | null }>>();
  for (const e of evidence ?? []) {
    const url = s(e.source_url);
    if (!url || !e.signal_event_id) continue;
    const nv = obj(e.normalized_value);
    const list = by.get(e.signal_event_id) ?? [];
    if (!list.some((x) => x.url === url)) list.push({ url, domain: s(nv.domain), source_type: s(nv.source_type), excerpt: s(nv.excerpt) });
    by.set(e.signal_event_id, list);
  }
  return rows.map((r) => {
    const list = by.get(r.id);
    if (!list?.length) return r;
    const nv = obj(r.normalized_value);
    const lisa = nv.lisa && typeof nv.lisa === "object" ? obj(nv.lisa) : null;
    const hasInline = lisa && Array.isArray(lisa.evidence) && (lisa.evidence as unknown[]).length > 0;
    return {
      ...r,
      evidence: list.map((x) => ({ url: x.url, excerpt: x.excerpt, source_type: x.source_type })),
      ...(lisa && !hasInline ? { normalized_value: { ...nv, lisa: { ...lisa, evidence: list } } } : {}),
    };
  });
}

/** The text every agent's prompt carries for recorded signals: citable as [S#], nothing dropped. */
export function renderSignalBriefs(briefs: readonly SignalBrief[]): string {
  if (!briefs.length) return "<recorded_signals count=\"0\">No signals are recorded for this workspace.</recorded_signals>";
  const lines = briefs.map((b, i) => {
    const contrib = b.relevance.contributions.length
      ? `${b.relevance.contributions.map((x) => `${x.label} ${x.points >= 0 ? "+" : "−"}${Math.abs(x.points)}`).join("; ")} = ${b.relevance.contributions_total}`
      : "no scoring breakdown recorded";
    return [
      `[S${i + 1}] ${b.is_fixture ? "TEST FIXTURE (synthetic — not market evidence) · " : ""}${b.company ?? "unknown company"}: ${b.title}`,
      `  id ${b.id} · type ${b.kind} · event ${b.event_date ?? "date unknown"} · detected ${b.detected_at?.slice(0, 10) ?? "?"}`,
      `  provenance: provider ${b.provenance.provider ?? "?"}${b.is_fixture ? " (fixture mode)" : ""}; origin ${b.provenance.origin ?? "?"}; sources ${b.provenance.sources.join(", ") || "none"}`,
      `  evidence (${b.evidence_list.length}): ${b.evidence_list.length ? b.evidence_list.map((e, k) => `[${k + 1}] ${e.url}${b.is_fixture ? " (synthetic fixture)" : e.source_type ? ` (${e.source_type.replace(/_/g, " ")})` : ""}`).join("  ") : "none recorded"}`,
      `  verification: ${b.verification.level}${b.verification.independent_sources != null ? ` (${b.verification.independent_sources} independent sources)` : ""}${b.is_fixture ? " — within the fixture only" : ""}; confidence ${b.verification.confidence ?? "?"}`,
      `  relevance: ${b.relevance.band ?? "?"} (score ${b.relevance.score ?? "?"}) — ${contrib}${b.relevance.other_reasons.length ? `; also: ${b.relevance.other_reasons.join("; ")}` : ""}`,
      `  qualification gaps: ${b.qualification_gaps.join("; ") || "none recorded"}`,
      `  allowed: ${b.allowed_actions.join("; ")}`,
      `  prohibited: ${b.prohibited_actions.join("; ")}`,
    ].join("\n");
  });
  return `<recorded_signals count="${briefs.length}">\n${lines.join("\n")}\n</recorded_signals>`;
}

// Company Brain Compiler — the source of truth for Signals + Content.
//
// Turns a messy `company_brain.profile` (+ `signal_preferences`) into ONE
// structured CompanyBrainContext that every radar/content module consumes.
// Structured fields win over free text; free text is fallback only. It never
// invents an ICP when the Brain is empty — it produces a conservative context
// with warnings and weak confidence. Every derived term records `matched_from`
// (which Brain field produced it). Pure / Deno-testable.
//
// Reuses parseSizeLabel + DEFAULT_DISQUALIFIERS from companyBrainIcp.ts.

import { parseSizeLabel, DEFAULT_DISQUALIFIERS, SOFTWARE_ICP_DISQUALIFIERS } from "./companyBrainIcp.ts";
import { normalizeCompanyBrain, type BrainConfidence as V2Confidence } from "./normalizeCompanyBrain.ts";
import { computeCompanyBrainCompleteness } from "./companyBrainCompleteness.ts";


export type BrainConfidence = "strong" | "medium" | "weak";

export interface CompanyBrainContext {
  workspace_id: string;

  company_summary: {
    product_name?: string;
    category?: string;
    description?: string;
    value_prop?: string;
    target_outcome?: string;
  };

  icp: {
    industries: string[];
    categories: string[];
    business_models: string[];
    company_size_min?: number;
    company_size_max?: number;
    locations: string[];
    maturity_stage: string[];
    target_customer_segments: string[];
  };

  buyer_personas: {
    titles: string[];
    seniority: string[];
    departments: string[];
    title_keywords: string[];
    negative_title_keywords: string[];
  };

  buying_triggers: {
    /** The buying signals the workspace itself declared (Company Brain `triggers`). */
    declared: string[];
    hiring: string[];
    funding: string[];
    technology: string[];
    competitor: string[];
    workflow_pain: string[];
    content_topics: string[];
  };

  competitors_and_tools: {
    competitors: string[];
    adjacent_tools: string[];
    integration_tools: string[];
    watchlist: string[];
  };

  disqualifiers: {
    /** The merged list. Unchanged, so existing consumers are unaffected. */
    industries: string[];
    /** Stated by the workspace. Never suppressed by a mission. */
    industries_explicit: string[];
    /** Folded in by inference (SaaS context / high-risk defaults). Suppressible. */
    industries_generic: string[];
    company_types: string[];
    titles: string[];
    keywords: string[];
    domains: string[];
  };

  query_strategy: {
    positive_terms: string[];
    negative_terms: string[];
    hiring_role_terms: string[];
    funding_terms: string[];
    linkedin_topic_terms: string[];
    competitor_terms: string[];
    workflow_terms: string[];
  };

  content_strategy: {
    audience: string[];
    core_beliefs: string[];
    proof_themes: string[];
    ctas: string[];
    banned_claims: string[];
    voice_notes: string[];
  };

  // ---- Onboarding v3 additions (additive; existing consumers may ignore) ----
  /** Concrete good-fit companies — teach the scorer faster than rules. */
  positive_examples: string[];
  /** Concrete bad-fit companies. First-class, not an afterthought. */
  negative_examples: string[];
  /** Roles whose hiring is a buying trigger. */
  jobs_to_watch: string[];
  /** Evidence a lead must carry before it is trusted. */
  qualification_rules: {
    required_evidence: string[];
    reject_if: string[];
    manual_review_if: string[];
  };

  // Meta — honesty layer (not fabricated ICP).
  meta: {
    confidence: BrainConfidence;
    warnings: string[];
    derivation_sources: string[];
    /** derived term -> which Brain field(s) produced it */
    matched_from: Record<string, string[]>;
    /** true when the Brain lacks a workable ICP; radar/leads/content must degrade. */
    setup_required: boolean;
    schema_version: 1 | 2;
    /** Normalizer's confidence grade ("weak" | "partial" | "strong"). */
    brain_confidence: V2Confidence;
    /** Required slots still unsatisfied (stable keys, from the completeness rules). */
    missing_fields: string[];
  };
}


// ---- SaaS/sales default expansions (applied ONLY when Brain shows that context) ----
const SAAS_POSITIVE_CATEGORIES = [
  "B2B SaaS", "AI SaaS", "sales software", "revenue operations software",
  "workflow automation", "data enrichment", "outbound infrastructure", "CRM", "pipeline automation",
];
const SAAS_BUYER_TITLES = [
  "Founder", "Co-Founder", "CEO", "Head of Growth", "Revenue Leader", "GTM Operator",
  "RevOps", "Revenue Operations", "Sales Ops", "Sales Operations",
];
export const SAAS_HIRING_TRIGGERS = [
  "first sales hire", "Founding Account Executive", "Founding AE", "SDR",
  "Sales Development", "RevOps", "Revenue Operations", "Sales Operations", "Growth Lead",
];
export const SAAS_FUNDING_TRIGGERS = ["recently funded", "seed", "Series A", "founder-led sales"];
const SAAS_TOOL_WATCHLIST = [
  "Clay", "Apollo", "Instantly", "Smartlead", "HubSpot", "Salesforce", "Attio", "Common Room", "Unify",
];
// Non-revenue titles that must never count as RevOps/GTM.
const HARD_NEGATIVE_TITLES = [
  "General Manager", "Plant Manager", "Facilities Manager", "Warehouse Manager", "Field Operations Manager",
];

// ── THE SELLER IS NOT THE TARGET MARKET (Signals recovery, 2026-11-28) ─────
// "SaaS context" means the workspace SELLS TO software companies. It used to be
// read from a blob that included the seller's own description, category, sales
// motion and promise: "Scheduling software for field-service teams" made a
// software seller targeting manufacturers look like a SaaS ICP, and the radar
// searched "B2B SaaS hiring …" instead of Manufacturing / Distribution. It is now
// read from TARGET fields only (target industries, target business models and
// segments), with a narrow vocabulary: "sales", "automation", "platform" or
// "pipeline" describe a lot of non-software buyers.
const SAAS_CONTEXT_RE = /\b(b2b saas|ai saas|saas|software|dev ?tools?|developer tools|api (?:platform|compan)\w*)\b/i;
const REVENUE_CONTEXT_RE = /\b(revops|revenue operations|sales operations|sales ops|gtm|go-?to-?market|revenue|sales|growth|account executive|sdr|bdr)\b/i;

// Industry words that name the same market ("contracting" IS construction work).
const TARGET_OVERLAP: Array<[string, string]> = [
  ["contract", "construction"], ["distribut", "logistic"], ["distribut", "wholesale"], ["field", "local service"],
  ["manufactur", "plant"], ["field service", "construction"],
];
function str(v: unknown): string | null { return typeof v === "string" && v.trim() ? v.trim() : null; }
function arr(v: unknown): string[] {
  if (Array.isArray(v)) return v.map((x) => (typeof x === "string" ? x.trim() : "")).filter(Boolean);
  if (typeof v === "string" && v.trim()) return [v.trim()];
  return [];
}
function uniq(xs: string[]): string[] {
  const seen = new Set<string>(); const out: string[] = [];
  for (const x of xs) { const k = x.toLowerCase(); if (x && !seen.has(k)) { seen.add(k); out.push(x); } }
  return out;
}

export interface CompileInput {
  workspace_id: string;
  profile?: Record<string, unknown> | null;
  signal_preferences?: Record<string, unknown> | null;
}

/** Compile the Company Brain into a structured, honest ICP intelligence object. */
export function compileCompanyBrainContext(input: CompileInput): CompanyBrainContext {
  const profile = (input.profile && typeof input.profile === "object" ? input.profile : {}) as Record<string, unknown>;
  const prefs = (input.signal_preferences ?? profile["signal_preferences"] ?? {}) as Record<string, unknown>;

  // v2 normalization: single canonical shape that prefers v2 fields over legacy.
  const v2 = normalizeCompanyBrain(profile);
  const schemaVersion: 1 | 2 = (profile["schema_version"] as unknown) === 2 ? 2 : 1;


  const company = (profile["company"] ?? {}) as Record<string, unknown>;
  const icpRaw = (profile["icp"] ?? {}) as Record<string, unknown>;
  const positioning = (profile["positioning"] ?? {}) as Record<string, unknown>;
  const brandVoice = (profile["brand_voice"] ?? {}) as Record<string, unknown>;
  const gtm = (profile["gtm"] ?? {}) as Record<string, unknown>;
  const goals = (profile["goals"] ?? {}) as Record<string, unknown>;
  const competitors = (profile["competitors"] ?? {}) as Record<string, unknown>;

  const derivationSources: string[] = [];
  const warnings: string[] = [];
  const matched_from: Record<string, string[]> = {};
  const mark = (term: string, source: string) => {
    if (!term) return;
    (matched_from[term] ??= []);
    if (!matched_from[term].includes(source)) matched_from[term].push(source);
  };
  const markAll = (terms: string[], source: string) => terms.forEach((t) => mark(t, source));

  // ---- structured-first reads (v2 preferred, legacy fallback) ----
  const structuredIndustries = uniq([
    ...v2.target_customer.industries,
    ...arr(icpRaw["industries"]),
    ...arr(prefs["industries"]),
  ]);
  const structuredBuyers = uniq([
    ...v2.buyer_personas,
    ...arr(icpRaw["buyer_roles"]),
    ...arr(prefs["hiring_roles"]),
  ]);
  const structuredCompetitors = uniq([
    ...v2.competitors,
    ...arr(competitors["known"]),
    ...arr(prefs["competitors"]),
  ]);
  const adjacentTools = uniq(arr(competitors["adjacent"]));
  const integrationTools = uniq([...v2.tools, ...arr(gtm["current_tools"])]);
  const painPoints = uniq([...v2.pain_points, ...arr(icpRaw["pain_points"]), ...arr(prefs["pain_points"]), ...(str(gtm["biggest_bottleneck"]) ? [str(gtm["biggest_bottleneck"])!] : [])]);
  const contentTopics = uniq([...v2.content_angles, ...arr(prefs["linkedin_topics"]), ...arr(prefs["workflow_topics"]), ...(str(goals["content"]) ? [str(goals["content"])!] : [])]);
  // v2 disqualifier buckets take priority over legacy flat list.
  // ── THE SELLER IS NOT THE TARGET (roadmap 1.4, #165) ──────────────────────
  // `company.team_size` and `company.location` describe the SELLER. They used
  // to fill the target size and geography whenever the target was blank — and
  // even replaced a structured range (an 11–50 seller searched for 11–50
  // companies when it asked for 50–200). They are read nowhere below.
  const rawTarget = (profile["target_customer"] && typeof profile["target_customer"] === "object")
    ? profile["target_customer"] as Record<string, unknown> : null;
  const rawSize = (rawTarget?.["company_size"] && typeof rawTarget["company_size"] === "object")
    ? rawTarget["company_size"] as Record<string, unknown> : {};
  // C4: a STRUCTURED Brain's excluded industries are its industry bucket (plus
  // radar's own list). The legacy flat `icp.disqualifiers` holds all five
  // buckets flattened — keywords, titles, company types — and is read only
  // for a legacy-only Brain.
  const rawDisq = (rawTarget?.["disqualifiers"] && typeof rawTarget["disqualifiers"] === "object")
    ? rawTarget["disqualifiers"] as Record<string, unknown> : null;
  const brainDisqualifiers = rawTarget
    ? uniq([...arr(rawDisq?.["industries"]), ...arr(prefs["disqualifiers"])])
    : uniq([...v2.target_customer.disqualifiers.industries, ...arr(icpRaw["disqualifiers"]), ...arr(prefs["disqualifiers"])]);
  // C1: the first source that yields a number wins — structured min/max, the
  // structured label, the legacy `icp.company_size` — otherwise no filter.
  const num = (v: unknown) => typeof v === "number" && Number.isFinite(v) ? v : null;
  const structuredRange = { min: num(rawSize["min"]), max: num(rawSize["max"]) };
  const sizeCandidates: Array<{ label: string | null; size: { min: number | null; max: number | null } }> = [
    { label: null, size: structuredRange },
    { label: str(rawSize["label"]), size: str(rawSize["label"]) ? parseSizeLabel(str(rawSize["label"])!) : { min: null, max: null } },
    { label: str(icpRaw["company_size"]), size: str(icpRaw["company_size"]) ? parseSizeLabel(str(icpRaw["company_size"])!) : { min: null, max: null } },
  ];
  const sizePick = sizeCandidates.find((c) => c.size.min != null || c.size.max != null) ?? null;
  const size = sizePick?.size ?? { min: null, max: null };
  const sizeLabel = sizePick ? (sizePick.label ?? [size.min, size.max].map((n) => n ?? "").join("-")) : null;
  // C2: target geographies are target fields only.
  const geographies = uniq([...v2.target_customer.geography, ...(str(icpRaw["geography"]) ? [str(icpRaw["geography"])!] : []), ...arr(prefs["geographies"])]);


  markAll(structuredIndustries, "icp.industries");
  markAll(structuredBuyers, "icp.buyer_roles");
  markAll(structuredCompetitors, "competitors.known");
  markAll(painPoints, "icp.pain_points");
  markAll(contentTopics, "signal_preferences");

  const hasStructuredIcp = structuredIndustries.length > 0 || structuredBuyers.length > 0 || !!sizeLabel;
  if (hasStructuredIcp) derivationSources.push("structured_icp");

  // ---- SaaS / revenue context: from the TARGET market only, never the seller ----
  const targetBusinessModels = uniq([...v2.target_customer.business_models]);
  const targetSegments = uniq(arr(icpRaw["target_customer_segments"]));
  const targetBlob = [...structuredIndustries, ...targetBusinessModels, ...targetSegments].join(" · ");
  const hasSaasContext = SAAS_CONTEXT_RE.test(targetBlob);
  const hasRevenueContext = structuredBuyers.some((b) => REVENUE_CONTEXT_RE.test(b));

  // ---- categories: the target market (the seller's own category is not a target) ----
  const categories = uniq([
    ...structuredIndustries,
    ...(hasSaasContext ? SAAS_POSITIVE_CATEGORIES : []),
  ]);
  if (hasSaasContext) { markAll(SAAS_POSITIVE_CATEGORIES, "derived:saas_context"); }

  // ---- buyer personas ----
  const buyerTitles = uniq([...structuredBuyers, ...(hasSaasContext ? SAAS_BUYER_TITLES : [])]);
  if (hasSaasContext) markAll(SAAS_BUYER_TITLES, "derived:saas_context");
  const titleKeywords = uniq([...buyerTitles, ...(hasSaasContext ? SAAS_HIRING_TRIGGERS : [])]);
  const seniority = uniq(buyerTitles.flatMap(seniorityFor));
  const departments = uniq(buyerTitles.flatMap(departmentFor));

  // Negative titles: non-revenue titles are excluded ONLY for a revenue/RevOps ICP,
  // and never a title the workspace lists as its own buyer ("Operations Manager",
  // "Plant Manager" are the buyers of a field-service or manufacturing seller).
  const isBuyer = (t: string) => buyerTitles.some((b) => b.toLowerCase() === t.toLowerCase()
    || b.toLowerCase().includes(t.toLowerCase()) || t.toLowerCase().includes(b.toLowerCase()));
  const negativeTitleKeywords = uniq([
    ...(hasRevenueContext || hasSaasContext ? HARD_NEGATIVE_TITLES : []),
    ...(hasRevenueContext ? [] : hasSaasContext ? ["Operations Manager"] : []),
  ].filter((t) => !isBuyer(t)));

  // ---- buying triggers ----
  const declaredTriggers = uniq([...v2.triggers]);
  markAll(declaredTriggers, "triggers");
  const hiringTriggers = uniq([
    ...(str(goals["hiring"]) ? [str(goals["hiring"])!] : []),
    ...arr(prefs["hiring_roles"]),
    ...v2.jobs_to_watch,
    ...(hasSaasContext ? SAAS_HIRING_TRIGGERS : []),
  ]);
  const fundingTriggers = uniq(hasSaasContext ? SAAS_FUNDING_TRIGGERS : []);
  const competitorTriggers = uniq([...structuredCompetitors, ...adjacentTools]);
  const technologyTriggers = uniq(integrationTools);

  // ---- competitor watchlist (default sales-tool set only under SaaS context) ----
  const watchlist = uniq([
    ...structuredCompetitors, ...adjacentTools,
    ...(hasSaasContext ? SAAS_TOOL_WATCHLIST : []),
  ]);
  if (hasSaasContext) markAll(SAAS_TOOL_WATCHLIST, "derived:saas_context");

  // ---- disqualifiers (Brain wins; safe defaults only when Brain has none) ----
  // Generic high-risk defaults apply only to a Brain with NO structured target
  // industries, and never one that overlaps a target industry ("construction"
  // for a contracting ICP, "logistics" for distribution, "local services" for
  // field services). A Brain that states its market has stated what it is not.
  const overlapsTarget = (d: string) => structuredIndustries.some((i) => {
    const a = i.toLowerCase(); const b = d.toLowerCase();
    return a.includes(b) || b.includes(a) || TARGET_OVERLAP.some(([x, y]) => (a.includes(x) && b.includes(y)) || (a.includes(y) && b.includes(x)));
  });
  const usedDefaultDisq = brainDisqualifiers.length === 0 && structuredIndustries.length === 0;
  // When the seller's ICP is software/SaaS, always fold in the structural
  // software-ICP rejects (lab/analytical/pharma/chemicals/packaging/staffing) so
  // a bad-fit account hard-rejects even when its buyer title matches. This is
  // merged ON TOP of the Brain's own list — it never replaces it.
  const disqIndustries = uniq([
    ...(usedDefaultDisq ? DEFAULT_DISQUALIFIERS : brainDisqualifiers),
    ...(hasSaasContext ? SOFTWARE_ICP_DISQUALIFIERS.filter((d) => !overlapsTarget(d)) : []),
  ]);
  markAll(brainDisqualifiers, "icp.disqualifiers");
  if (usedDefaultDisq) markAll(DEFAULT_DISQUALIFIERS, "default:high_risk");
  if (hasSaasContext) markAll(SOFTWARE_ICP_DISQUALIFIERS, "derived:software_icp_reject");

  // ---- content strategy ----
  const bannedClaims = uniq([...arr(positioning["avoid_positioning"]), ...arr(brandVoice["avoid"])]);
  const proofThemes = uniq([...arr(positioning["proof_points"]), ...arr(positioning["use_cases"])]);
  const coreBeliefs = uniq([...arr(positioning["differentiators"]), ...painPoints]);
  const ctas = uniq([...(str(positioning["offer"]) ? [str(positioning["offer"])!] : []), ...(str(positioning["promise"]) ? [str(positioning["promise"])!] : [])]);
  const voiceNotes = uniq([...(str(brandVoice["tone"]) ? [str(brandVoice["tone"])!] : []), ...arr(brandVoice["tags"]), ...arr(brandVoice["style_rules"])]);
  const audience = uniq([...buyerTitles, ...arr(icpRaw["target_customer_segments"])]);

  // ---- query strategy ----
  const positiveTerms = uniq([...structuredIndustries, ...categories, ...buyerTitles]);
  const negativeTerms = uniq([...disqIndustries, ...negativeTitleKeywords]);
  const hiringRoleTerms = uniq([...buyerTitles, ...hiringTriggers]);
  const fundingTerms = uniq([...(hasSaasContext ? ["raised funding", "seed round", "Series A"] : []), ...categories.slice(0, 3)]);
  const linkedinTopicTerms = uniq([...contentTopics, ...painPoints]);
  const competitorTerms = uniq(watchlist);
  const workflowTerms = uniq([...painPoints, ...contentTopics]);

  // ---- confidence + warnings (honesty, not fake ICP) ----
  let confidence: BrainConfidence = "strong";
  if (!hasStructuredIcp) {
    confidence = "weak";
    warnings.push("Company Brain has no structured ICP — using conservative context. Fill ICP for precise radar.");
  } else if (structuredIndustries.length === 0 || buyerTitles.length === 0 || !sizeLabel) {
    confidence = "medium";
    if (structuredIndustries.length === 0) warnings.push("No target industries in Company Brain.");
    if (buyerTitles.length === 0) warnings.push("No buyer roles in Company Brain.");
    if (!sizeLabel) warnings.push("No target company size in Company Brain.");
  }
  if (usedDefaultDisq) warnings.push("Using default high-risk disqualifiers (Brain supplied none).");
  // An onboarding draft that has never been activated must NOT drive verified Top
  // Signals — the workspace's *active* Brain stays in charge until activation. We
  // surface this as setup_required so the planner degrades and the scorer refuses
  // to mark anything `verified` (see meta.setup_required below). Editing an already
  // active Brain keeps is_draft=false, so "saved edits affect the next scan" still holds.
  const isUnactivatedDraft = v2.is_draft === true;
  if (isUnactivatedDraft) warnings.push("Company Brain draft not activated — running conservative and emitting no verified Top Signals until you activate it.");

  return {
    workspace_id: input.workspace_id,
    company_summary: {
      product_name: str(company["name"]) ?? undefined,
      category: str(company["category"]) ?? undefined,
      description: str(company["description"]) ?? undefined,
      value_prop: str(positioning["promise"]) ?? undefined,
      target_outcome: str(gtm["thirty_day_goal"]) ?? str(goals["gtm"]) ?? undefined,
    },
    icp: {
      industries: structuredIndustries,
      categories,
      // The TARGET's business models (the seller's sales motion is not one).
      business_models: uniq([...targetBusinessModels, ...(hasSaasContext && !targetBusinessModels.length ? ["B2B SaaS"] : [])]),
      company_size_min: size.min ?? undefined,
      company_size_max: size.max ?? undefined,
      locations: geographies,
      maturity_stage: uniq([...(str(company["stage"]) ? [str(company["stage"])!] : [])]),
      target_customer_segments: uniq(arr(icpRaw["target_customer_segments"])),
    },
    buyer_personas: {
      titles: buyerTitles,
      seniority,
      departments,
      title_keywords: titleKeywords,
      negative_title_keywords: negativeTitleKeywords,
    },
    buying_triggers: {
      declared: declaredTriggers,
      hiring: hiringTriggers,
      funding: fundingTriggers,
      technology: technologyTriggers,
      competitor: competitorTriggers,
      workflow_pain: painPoints,
      content_topics: contentTopics,
    },
    competitors_and_tools: {
      competitors: structuredCompetitors,
      adjacent_tools: adjacentTools,
      integration_tools: integrationTools,
      watchlist,
    },
    disqualifiers: {
      industries: disqIndustries,
      // ── THE SPLIT THE PRECEDENCE CONTRACT NEEDS ────────────────────────
      //
      // `industries` above is the merged list and stays exactly as it was, so
      // every existing consumer is unaffected. These two say WHERE each term
      // came from, which is the distinction `resolveIndustryExclusions` turns
      // on: a workspace that states an exclusion means it, and a default folded
      // in because the ICP mentions SaaS is an inference that an explicit
      // target must be able to overrule.
      industries_explicit: brainDisqualifiers,
      industries_generic: uniq([
        ...(usedDefaultDisq ? DEFAULT_DISQUALIFIERS : []),
        ...(hasSaasContext ? SOFTWARE_ICP_DISQUALIFIERS.filter((d) => !overlapsTarget(d)) : []),
      ]),
      company_types: uniq([...v2.target_customer.disqualifiers.company_types, ...arr(icpRaw["disqualified_company_types"])]),
      titles: uniq([...v2.target_customer.disqualifiers.titles, ...negativeTitleKeywords]),
      keywords: uniq([...v2.target_customer.disqualifiers.keywords, ...arr(prefs["negative_keywords"])]),
      domains: uniq([...v2.target_customer.disqualifiers.domains, ...arr(icpRaw["disqualified_domains"])]),
    },
    query_strategy: {
      positive_terms: positiveTerms,
      negative_terms: negativeTerms,
      hiring_role_terms: hiringRoleTerms,
      funding_terms: fundingTerms,
      linkedin_topic_terms: linkedinTopicTerms,
      competitor_terms: competitorTerms,
      workflow_terms: workflowTerms,
    },
    content_strategy: {
      audience,
      core_beliefs: coreBeliefs,
      proof_themes: proofThemes,
      ctas,
      banned_claims: bannedClaims,
      voice_notes: voiceNotes,
    },
    // Additive v3 fields — read straight from the normalized v2 truth.
    positive_examples: v2.positive_examples,
    negative_examples: v2.negative_examples,
    jobs_to_watch: v2.jobs_to_watch,
    qualification_rules: {
      required_evidence: v2.qualification_rules.required_evidence,
      reject_if: v2.qualification_rules.reject_if,
      manual_review_if: v2.qualification_rules.manual_review_if,
    },
    meta: {
      confidence,
      warnings,
      derivation_sources: uniq(derivationSources),
      matched_from,
      setup_required: v2.setup_required || isUnactivatedDraft,
      schema_version: schemaVersion,
      brain_confidence: v2.brain_confidence,
      missing_fields: computeCompanyBrainCompleteness(v2).missing_keys,
    },
  };
}


function seniorityFor(title: string): string[] {
  const t = title.toLowerCase();
  const out: string[] = [];
  if (/founder|co-?founder|ceo|owner|president/.test(t)) out.push("founder/exec");
  if (/\b(vp|vice president|head of|chief|director)\b/.test(t)) out.push("leadership");
  if (/\b(manager|lead|ops|operations|sdr|bdr|account executive|ae)\b/.test(t)) out.push("ic/manager");
  return out.length ? out : ["unspecified"];
}

function departmentFor(title: string): string[] {
  const t = title.toLowerCase();
  const out: string[] = [];
  if (/sales|account executive|ae|sdr|bdr/.test(t)) out.push("sales");
  if (/revenue|revops|revenue operations/.test(t)) out.push("revenue");
  if (/growth|gtm|marketing/.test(t)) out.push("growth");
  if (/founder|ceo|co-?founder/.test(t)) out.push("executive");
  if (/ops|operations/.test(t)) out.push("operations");
  return out.length ? out : ["unspecified"];
}

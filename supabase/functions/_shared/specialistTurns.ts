// SPECIALIST TURNS: ATLAS (qualification planning) and LYRA (content ideas) answer as themselves,
// from the SAME shared intelligence (workforceIntelligence.ts) and their own Company Brain view.
// They are ANSWERS, not executions: nothing is sourced, researched, enriched, sent or published,
// and the reply and its metadata say so (`executed: false`). Execution stays where it is
// approval-gated: the ATLAS mission flow (preview → Start card → ATLAS V5). PURE.
import type { AtlasBrainContract, LyraBrainView } from "./companyBrainAgentViews.ts";
import { screenExclusions, type ExclusionRef } from "./atlasExclusionScreen.ts";
import { buildSignalAtlasHandoff, FIXTURE_RULES, renderSignalBriefs, type CanonicalSignalRow, type HandoffBrainScope, type SignalAtlasHandoffV1, type SignalBrief } from "./signalHandoff.ts";
import { renderLeadBatches, renderScans, type WorkforceIntelligence } from "./workforceIntelligence.ts";

/** `not_applicable` and `needs_verification` (exclusion screening) are distinct from "met" and "unknown". */
export type CheckStatus = "met" | "not_met" | "unknown" | "not_applicable" | "needs_verification";
export interface QualificationCheck { criterion: string; target: string; status: CheckStatus; evidence: string }
export interface QualificationAssessment {
  signal_id: string; company: string; is_fixture: boolean;
  checks: QualificationCheck[];
  verdict: "insufficient_evidence" | "disqualified" | "ready_for_review";
  verdict_text: string;
}

const has = (b: SignalBrief, re: RegExp) => b.relevance.contributions.some((c) => re.test(c.label));
/** Deterministic: what the RECORDED signal establishes against the Brain's ICP. Unknown stays unknown. */
export function assessQualification(b: SignalBrief, c: AtlasBrainContract | null): QualificationAssessment {
  const checks: QualificationCheck[] = [];
  const industries = c?.industries ?? [];
  const industryHit = b.relevance.contributions.find((x) => /target industry/i.test(x.label));
  checks.push({ criterion: "Industry", target: industries.join(", ") || "not set", status: industryHit ? "met" : industries.length ? "unknown" : "unknown",
    evidence: industryHit ? industryHit.label : "no industry evidence recorded" });
  const geoHit = b.relevance.contributions.find((x) => /target geography/i.test(x.label));
  checks.push({ criterion: "Geography", target: (c?.geography ?? []).join(", ") || "not set", status: geoHit ? "met" : "unknown",
    evidence: geoHit ? geoHit.label : "no location evidence recorded" });
  const size = c?.company_size;
  checks.push({ criterion: "Company size (employees)", target: size && (size.min != null || size.max != null) ? `${size.min ?? "?"}–${size.max ?? "?"}` : "not set",
    status: "unknown", evidence: "employee count is not in the recorded evidence (jobs added at a new site are not a headcount)" });
  // EXCLUSIONS (atlasExclusionScreen.ts): every canonical exclusion with its provenance (profile ICP
  // and approved memory), the shared whole-word matcher, and five distinct outcomes — never "met"
  // merely because nothing matched or the context was missing.
  const screen = screenExclusions({
    exclusions: c ? (c.exclusion_refs ?? legacyRefs(c)) : null, rejectedAccountRefs: c?.rejected_account_refs ?? [],
    company: { name: b.company, domain: b.domain, account_id: null }, industryEvidence: b.industry_evidence ?? [], contextText: [b.title],
  });
  const excluded = screen.status === "rejected" ? (screen.matched?.value ?? "a rejected account") : null;
  checks.push({ criterion: "Exclusions", target: screen.checked.map((r) => `${r.value} (${r.source === "memory" ? "approved memory" : "profile"})`).join(", ") || "none",
    status: ({ rejected: "not_met", passed: "met", not_applicable: "not_applicable", needs_verification: "needs_verification", unknown: "unknown" } as const)[screen.status],
    evidence: screen.evidence });
  checks.push({ criterion: "Buying trigger", target: "a recorded, current event", status: has(b, /expansion|hiring|funding|launch/i) ? "met" : "unknown",
    evidence: b.title });
  checks.push({ criterion: "Decision-maker", target: "a named buyer", status: "unknown", evidence: "no buyer identified" });
  const open = (x: QualificationCheck) => x.status === "unknown" || x.status === "needs_verification";
  const verdict = excluded ? "disqualified" : checks.some(open) ? "insufficient_evidence" : "ready_for_review";
  const unknown = checks.filter(open).map((x) => x.criterion.toLowerCase());
  const verdict_text = verdict === "disqualified" ? `Not a fit: ${excluded} is excluded by your Company Brain.`
    : verdict === "insufficient_evidence" ? `Not qualified yet — unknown: ${unknown.join(", ")}.`
    : "Every recorded criterion is met; ready for your review (still not contacted).";
  return { signal_id: b.id, company: b.company ?? "unknown company", is_fixture: b.is_fixture, checks, verdict, verdict_text };
}

/** A contract from before `exclusion_refs` (2026-12-01): its exclusions are approved-memory ones (atlasView). */
function legacyRefs(c: AtlasBrainContract): ExclusionRef[] {
  const e = c.exclusions ?? { industries: [], companies: [], geographies: [], keywords: [] };
  return [
    ...e.industries.map((value) => ({ kind: "industry" as const, value, source: "memory" as const, memory_id: null })),
    ...e.companies.map((value) => ({ kind: (/\./.test(value) ? "domain" : "company") as "domain" | "company", value, source: "memory" as const, memory_id: null })),
    ...(e.geographies ?? []).map((value) => ({ kind: "geography" as const, value, source: "memory" as const, memory_id: null })),
    ...e.keywords.map((value) => ({ kind: "keyword" as const, value, source: "memory" as const, memory_id: null })),
  ];
}

export function renderAssessment(a: QualificationAssessment): string {
  const mark = (s: CheckStatus) => (s === "met" ? "✓ met" : s === "not_met" ? "✗ not met" : s === "not_applicable" ? "– not applicable"
    : s === "needs_verification" ? "? needs verification" : "? unknown");
  return [
    `**Qualification check — ${a.company}${a.is_fixture ? " (synthetic test fixture)" : ""}**`,
    ...a.checks.map((c) => `- ${c.criterion} (target: ${c.target}): ${mark(c.status)} — ${c.evidence}`),
    `- **Verdict: ${a.verdict_text}**`,
  ].join("\n");
}

/**
 * The handoff's Company Brain scope from the SAME effective exclusion references the qualification
 * check screens (contract.exclusion_refs: profile rules + approved memories, with provenance). Each
 * kind goes to its own matcher — an industry rule never comes from a company-type, keyword, title or
 * domain rule. Company-type and keyword rules have no handoff matcher; the qualification check
 * (screenExclusions) applies them. No contract (Brain unreadable) → no scope: the handoff says the
 * exclusions were NOT checked rather than "checked, nothing matched".
 */
export function handoffScopeOf(c: AtlasBrainContract | null): (HandoffBrainScope & { refs: ExclusionRef[] }) | null {
  if (!c) return null;
  const refs = c.exclusion_refs ?? legacyRefs(c);
  const of = (k: ExclusionRef["kind"]) => refs.filter((r) => r.kind === k).map((r) => r.value);
  return { refs, excluded_industries: of("industry"), excluded_company_names: of("company"), excluded_domains: of("domain"),
    rejected_account_ids: [...(c.rejected_account_refs ?? [])] };
}

/** The planning-only handoff ATLAS works from: canonical signal id + evidence (signalHandoff.ts). */
export function planningHandoff(row: CanonicalSignalRow, workspaceId: string, contract: AtlasBrainContract | null):
  { ok: true; handoff: SignalAtlasHandoffV1 } | { ok: false; reason: string; detail: string } {
  const scope = handoffScopeOf(contract);
  const r = buildSignalAtlasHandoff(row, workspaceId, scope);
  if (r.ok || r.reason !== "excluded" || !scope) return r;
  // Provenance: name where the matched rule came from (profile, or the approved memory's id).
  const m = /excluded (industry|company|domain) (.+)$/.exec(r.detail.replace(/\)\.$/, ""));
  const ref = m ? scope.refs.find((x) => x.kind === m[1] && x.value.trim().toLowerCase() === m[2].trim().toLowerCase()) : undefined;
  if (!ref) return r;
  const src = ref.source === "memory" ? `approved memory${ref.memory_id ? ` ${ref.memory_id}` : ""}` : "Company Brain profile";
  return { ...r, detail: r.detail.replace(/\)\.$/, ` — ${src}).`) };
}

export function atlasPlanningPrompt(i: {
  contract: AtlasBrainContract | null; workspaceContext: string | null; intel: WorkforceIntelligence;
  focus: SignalBrief | null; assessment: QualificationAssessment | null; handoff: SignalAtlasHandoffV1 | null; executionRequested: boolean;
}): string {
  return [
    "You are ATLAS, the account research and qualification specialist of an AI workforce (ORION coordinates; LISA records signals; LYRA writes content).",
    "TASK: prepare a QUALIFICATION PLAN — planning only. Nothing is executed by this answer: no discovery, no web research, no enrichment, no contact.",
    i.executionRequested ? "The user asked to run discovery. Do not: say that execution happens only after they review and press Start on an ATLAS mission card, and give the plan." : "",
    "RULES:",
    "- Work only from the Company Brain contract, the recorded signal and the deterministic qualification check below. Never claim a criterion is met when the check says unknown.",
    "- The company is NOT qualified while any required criterion is unknown. Say which evidence would settle each unknown, and where it would come from.",
    "- Plan steps are proposals for the user to approve; give each a purpose and the evidence it would produce.",
    i.focus?.is_fixture ? FIXTURE_RULES : "",
    "- Plain, specific, no emojis. Use short sections: Signal, Qualification check, Plan (planning only), What needs your approval.",
    "",
    `<atlas_brain_contract>${JSON.stringify(i.contract ?? { status: "missing" })}</atlas_brain_contract>`,
    i.workspaceContext ? `<company_brain>\n${i.workspaceContext}\n</company_brain>` : "",
    i.focus ? renderSignalBriefs([i.focus]) : renderSignalBriefs(i.intel.signals),
    renderLeadBatches(i.intel.lead_batches) ? `<recorded_companies>\n${renderLeadBatches(i.intel.lead_batches)}\n</recorded_companies>` : "",
    i.assessment ? `<qualification_check>\n${renderAssessment(i.assessment)}\n</qualification_check>`
      : i.intel.lead_batches?.length
        ? "No recorded signal names a single company here. When the user means the saved companies above, plan their verification by batch (the native verification checks them against the Company Brain; it never searches for new companies), and never ask the user to list them."
        : "No recorded signal names this company, so there is nothing recorded to qualify against. Say so.",
    i.handoff ? `<planning_handoff mode="${i.handoff.recommended_discovery_action.mode}">${JSON.stringify({ signal: i.handoff.signal, evidence: i.handoff.evidence, verification: i.handoff.verification, icp_relevance: i.handoff.icp_relevance, guardrails: i.handoff.guardrails })}</planning_handoff>` : "",
  ].filter(Boolean).join("\n");
}

export function lyraContentPrompt(i: { view: LyraBrainView | null; workspaceContext: string | null; intel: WorkforceIntelligence; message: string }): string {
  const fixtures = i.intel.signals.filter((s) => s.is_fixture);
  return [
    "You are LYRA, the content specialist of an AI workforce (ORION coordinates; LISA records signals; ATLAS qualifies accounts).",
    "TASK: suggest content ideas (topics, angles, hooks) for the user's target customers. Ideas only — nothing is drafted for publishing, scheduled or posted.",
    "RULES:",
    "- Write in the Company Brain's brand voice and for its target customers and personas.",
    "- Make no market claim, statistic or customer result that is not in the Company Brain or a NON-fixture recorded signal with its source.",
    fixtures.length ? `- ${fixtures.map((f) => f.company).join(", ")} ${fixtures.length === 1 ? "is a" : "are"} SYNTHETIC TEST FIXTURE${fixtures.length === 1 ? "" : "S"}. You may use the general PATTERN (e.g. manufacturers opening new plants) as an educational theme, but never name a fixture company in an idea, never cite it as an example, and never present it as real news. Say once, plainly, that the latest recorded signal is test data.` : "",
    i.intel.has_fixtures ? FIXTURE_RULES : "",
    "- For each idea: the topic, why it matters to the target customer, and what evidence the post would need before publishing.",
    "- Plain, specific, no emojis.",
    "",
    `<lyra_brand_view>${JSON.stringify(i.view ?? { status: "missing" })}</lyra_brand_view>`,
    i.workspaceContext ? `<company_brain>\n${i.workspaceContext}\n</company_brain>` : "",
    renderScans(i.intel.scans, i.intel.plans),
    renderSignalBriefs(i.intel.signals),
  ].filter(Boolean).join("\n");
}

/** The header every specialist reply starts with: who answered, and that nothing ran. */
export function specialistHeader(agent: "atlas" | "lyra", fixture: boolean): string {
  const role = agent === "atlas" ? "ATLAS · qualification plan" : "LYRA · content ideas";
  return `_${role} — planning only: nothing was executed, researched, sent or published.${fixture ? " Based on a synthetic test fixture, not market evidence." : ""}_`;
}

/** Find the recorded signal a message is about (named company), else the newest. */
export function focusSignal(intel: WorkforceIntelligence, message: string): SignalBrief | null {
  const m = message.toLowerCase();
  return intel.signals.find((s) => s.company && m.includes(s.company.toLowerCase())) ?? null;
}

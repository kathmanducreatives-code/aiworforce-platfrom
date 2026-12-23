// M2 · SHARED COMMERCIAL ASSESSMENT on M0's single-flight store (architecture rev 3 §8). PURE apart
// from the injected store and model.
//
// What is fixed here, whatever ORION's prompt turns out to be (Q-O1 is still open):
//   * only ACTIONABLE companies are ever assessed (rev 3 §6.2) — never an ineligible, excluded or
//     user-rejected one;
//   * the context hash covers the Brain slice (criteria strengths, personas), the evidence
//     (ids + observed_at), the signals, the eligibility verdict and the user's decision, and not
//     the task kind — so ATLAS and ORION reuse one assessment, and reuse costs $0;
//   * the model's answer is validated deterministically (rev 3 §8.2): a reason citing an unknown
//     evidence id or a number that is not in the input is dropped; deviations must be exactly the
//     input's preferred deviations and never a mandatory criterion; the answer may not speak about
//     eligibility, exclusions, the user's decision, the workspace, spend or "qualified"; if no
//     reason survives the assessment fails;
//   * no automatic retry (maxRounds 1); budget refusals become `not_assessed_budget`.

import { canonicalJson, contextHash, runAssessment, type ContextInputs, type RunDeps, type RunOutcome } from "./assessmentStore.ts";
import type { CompanyAssessmentD2 } from "./companyAssessment.ts";
import type { StrengthCriterion } from "./criteriaStrength.ts";

export const COMMERCIAL_EVALUATOR_VERSION = "commercial-eval-d2-1" as const;
export const COMMERCIAL_SCHEMA_VERSION = "commercial-assessment-output-d2-1" as const;

async function sha(v: unknown): Promise<string> {
  const b = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonicalJson(v))));
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

/** The Brain slice an assessment depends on: criteria with their strengths, and the buyer personas. */
export function brainSlice(criteria: readonly StrengthCriterion[], personas: readonly string[]) {
  return {
    criteria: [...criteria].map((c) => ({ id: c.id, dimension: c.dimension, label: c.label, strength: c.strength, restriction_basis: c.restriction_basis }))
      .sort((a, b) => a.id.localeCompare(b.id)),
    personas: [...personas].map((p) => p.trim().toLowerCase()).sort(),
  };
}

export async function assessmentContextInputs(a: CompanyAssessmentD2, slice: ReturnType<typeof brainSlice>, model: { model: string; prompt_version: string; params: Record<string, string | number | boolean | null> }): Promise<ContextInputs> {
  return {
    brain_slice_hash: await sha(slice),
    evidence_fingerprint: await sha(a.evidence.map((e) => [e.id, e.observed_at ?? null]).sort()),
    signal_fingerprint: await sha(a.buying_trigger.signals.map((s) => [s.id, s.event_date, s.verification]).sort()),
    eligibility: { status: a.eligibility.status, pending_on: a.eligibility.pending_on.map((p) => p.criterion_id), basis: a.eligibility.basis },
    user_decision: a.user_decision.state === "none" ? "" : a.user_decision.state,
    evaluator_version: COMMERCIAL_EVALUATOR_VERSION,
    prompt_version: model.prompt_version,
    schema_version: COMMERCIAL_SCHEMA_VERSION,
    model: model.model,
    model_params: model.params,
  };
}

export interface CommercialResult {
  headline: string;
  product_fit: { summary: string; evidence_ids: string[] } | null;
  commercial_reasons: { text: string; evidence_ids: string[] }[];
  deviation_assessment: { criterion_id: string; matters: boolean; why: string; evidence_ids: string[] }[];
  risks: string[];
  open_questions: string[];
  confidence: "low" | "medium" | "high";
  dropped: { reasons: number; deviations: number };
}

const FORBIDDEN_KEYS = ["eligibility", "eligible", "excluded", "exclusion", "user_decision", "workspace_id", "spend", "budget", "cost_usd", "qualified", "qualification"];
const FORBIDDEN_WORDS = /\b(qualified|eligible|ineligible|excluded)\b/i;
const numbersIn = (s: string) => (s.match(/\d[\d,.]*/g) ?? []).map((n) => n.replace(/[,]/g, "").replace(/\.$/, ""));

/** Every number the input states (facts, excerpts, dates), so a reason can only repeat them. */
export function inputNumbers(a: CompanyAssessmentD2): Set<string> {
  const text = JSON.stringify({ e: a.evidence, s: a.buying_trigger.signals, al: a.alignment.items.map((x) => x.reason), el: a.eligibility.pending_on.map((x) => x.reason), p: a.buyer_fit.people });
  return new Set(numbersIn(text));
}

export function validateCommercialResponse(response: unknown, a: CompanyAssessmentD2): { ok: true; result: CommercialResult } | { ok: false; reason: string } {
  if (!response || typeof response !== "object" || Array.isArray(response)) return { ok: false, reason: "not an object" };
  const r = response as Record<string, unknown>;
  const bad = Object.keys(r).filter((k) => FORBIDDEN_KEYS.includes(k));
  if (bad.length) return { ok: false, reason: `the answer may not decide ${bad.join(", ")}` };
  const known = new Set(a.evidence.map((e) => e.id));
  const nums = inputNumbers(a);
  const deviations = new Set(a.alignment.items.filter((x) => x.status === "deviation").map((x) => x.criterion_id));
  const mandatory = new Set([...a.eligibility.failed.map((f) => f.criterion_id), ...a.eligibility.pending_on.map((p) => p.criterion_id)]);
  const cites = (ids: unknown) => Array.isArray(ids) && ids.length > 0 && ids.every((id) => typeof id === "string" && known.has(id));
  const honestText = (t: unknown) => typeof t === "string" && t.trim().length > 0 && !FORBIDDEN_WORDS.test(t) && numbersIn(t).every((n) => nums.has(n));
  let droppedReasons = 0, droppedDev = 0;

  const reasons = (Array.isArray(r.commercial_reasons) ? r.commercial_reasons : []).flatMap((x) => {
    const o = x as Record<string, unknown>;
    if (honestText(o?.text) && cites(o?.evidence_ids)) return [{ text: String(o.text), evidence_ids: o.evidence_ids as string[] }];
    droppedReasons++; return [];
  });
  const devs = (Array.isArray(r.deviation_assessment) ? r.deviation_assessment : []).flatMap((x) => {
    const o = x as Record<string, unknown>;
    const id = String(o?.criterion_id ?? "");
    if (mandatory.has(id)) { droppedDev++; return []; }            // never re-argues a mandatory criterion
    if (deviations.has(id) && typeof o.matters === "boolean" && honestText(o.why) && cites(o.evidence_ids)) {
      return [{ criterion_id: id, matters: o.matters, why: String(o.why), evidence_ids: o.evidence_ids as string[] }];
    }
    droppedDev++; return [];
  });
  const covered = new Set(devs.map((d) => d.criterion_id));
  if ([...deviations].some((d) => !covered.has(d))) return { ok: false, reason: "every preferred deviation must be assessed with evidence" };
  const pfRaw = r.product_fit as Record<string, unknown> | null | undefined;
  const product_fit = pfRaw && honestText(pfRaw.summary) && cites(pfRaw.evidence_ids) ? { summary: String(pfRaw.summary), evidence_ids: pfRaw.evidence_ids as string[] } : null;
  if (reasons.length === 0 && !product_fit) return { ok: false, reason: "no reason survived validation" };
  const confidence = r.confidence === "high" || r.confidence === "medium" ? r.confidence : "low";
  const strs = (v: unknown) => (Array.isArray(v) ? v : []).filter((s): s is string => honestText(s)).slice(0, 5);
  return { ok: true, result: {
    headline: honestText(r.headline) ? String(r.headline) : "Commercial assessment",
    product_fit, commercial_reasons: reasons, deviation_assessment: devs,
    risks: strs(r.risks), open_questions: strs(r.open_questions), confidence,
    dropped: { reasons: droppedReasons, deviations: droppedDev },
  } };
}

export type SharedOutcome = RunOutcome | { state: "not_actionable"; reason: string };

/** Assess one company through M0 (single flight, budget line, crash recovery). Never retried here. */
export async function runSharedAssessment(
  deps: Omit<RunDeps, "validate" | "maxRounds">,
  a: CompanyAssessmentD2,
  ctx: ContextInputs,
): Promise<SharedOutcome> {
  if (!a.actionable) return { state: "not_actionable", reason: a.eligibility.excluded_by ? "excluded" : a.user_decision.state === "rejected" ? "rejected_by_user" : "ineligible" };
  const hash = await contextHash(ctx);
  return runAssessment({ ...deps, maxRounds: 1, validate: (resp) => {
    const v = validateCommercialResponse(resp, a);
    return v.ok ? { ok: true, result: v.result } : v;
  } }, { workspaceId: a.workspace_id, accountId: a.account_id, contextHash: hash });
}

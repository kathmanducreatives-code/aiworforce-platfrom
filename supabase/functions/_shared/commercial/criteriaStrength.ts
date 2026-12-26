// M1 · MANDATORY / PREFERRED ICP CRITERIA (architecture rev 3 §4). PURE.
//
// The compiler (Account 1's area) is NOT changed: it keeps emitting `MissionCriterion` with
// kind hard / target. This module decides, per criterion, how strongly it binds a company:
//
//   mandatory  a failed check (proven) makes the company ineligible; unknown keeps it pending.
//   preferred  never rejects. A deviation is reported as alignment, and may justify buying evidence
//              only through an approved proposal (§9).
//   excluded   an exclusion; a proven match makes the company ineligible (excluded_by).
//
// Rules (rev 3 §4.1–§4.4):
//   1. Exclusions stay exclusions.
//   2. A request-stated value (source user_explicit) is mandatory FOR THAT REQUEST, unless the
//      request hedged it ("prefer", "ideally"), which the compiler already emits as kind target.
//   3. A Company Brain attribute is mandatory only when a PERSON declared or approved it:
//      `profile.target_customer.strength[<dimension>].level = "mandatory"` with basis
//      user_declared | approved_memory | approved_artifact. AI drafts never write `strength`; any
//      other basis is ignored (preferred).
//   4. Mandatory geography needs a `restriction_basis` (operational / legal / commercial_territory /
//      user_requirement). Without one it is preferred, with a warning — never silently enforced.
//   5. An absent entry means preferred — EXCEPT a Brain range the current engine already enforces
//      as hard with no recorded approval: that is `ambiguous_legacy`, enforced as today until the
//      owner answers a one-time card (§4.4). It carries a warning so the card can be shown.

export type Strength = "mandatory" | "preferred" | "excluded";
export type StrengthBasis =
  | "request_stated" | "user_declared" | "approved_memory" | "approved_artifact"
  | "ambiguous_legacy" | "default_preferred" | "request_hedged" | "exclusion";

export interface CriterionInput {
  id: string;
  kind: string;            // "hard" | "target" | "hypothesis"
  dimension: string;       // geography, company_size, industry, business_model, exclusion, …
  label: string;
  source: string;          // user_explicit | user_inferred | company_brain_policy | company_brain_preference | system_default
}

export interface StrengthCriterion {
  id: string;
  dimension: string;
  label: string;
  strength: Strength;
  basis: StrengthBasis;
  restriction_basis: string | null;
  warnings: string[];
}

const PERSON_BASES = new Set(["user_declared", "approved_memory", "approved_artifact"]);
const RESTRICTION_BASES = new Set(["operational", "legal", "commercial_territory", "user_requirement"]);
const BRAIN_SOURCES = new Set(["company_brain_policy", "company_brain_preference", "company_brain", "system_default"]);

interface StrengthEntry { level?: unknown; basis?: unknown; restriction_basis?: unknown }

/** The person-set strength entries in the Brain, keyed by dimension (`target_customer.strength`). */
export function brainStrengths(profile: Record<string, unknown> | null | undefined): Record<string, StrengthEntry> {
  const tc = (profile?.target_customer ?? null) as Record<string, unknown> | null;
  const s = (tc?.strength ?? null) as Record<string, unknown> | null;
  if (!s || typeof s !== "object" || Array.isArray(s)) return {};
  const out: Record<string, StrengthEntry> = {};
  for (const [k, v] of Object.entries(s)) if (v && typeof v === "object" && !Array.isArray(v)) out[k] = v as StrengthEntry;
  return out;
}

export function resolveStrengths(criteria: readonly CriterionInput[], profile: Record<string, unknown> | null | undefined): StrengthCriterion[] {
  const entries = brainStrengths(profile);
  return criteria.map((c) => {
    const base = { id: c.id, dimension: c.dimension, label: c.label, restriction_basis: null as string | null, warnings: [] as string[] };
    if (c.dimension === "exclusion") return { ...base, strength: "excluded" as const, basis: "exclusion" as const };
    if (c.kind !== "hard") {
      return { ...base, strength: "preferred" as const, basis: c.source === "user_explicit" ? "request_hedged" as const : "default_preferred" as const };
    }
    if (c.source === "user_explicit") {
      return { ...base, strength: "mandatory" as const, basis: "request_stated" as const, restriction_basis: c.dimension === "geography" ? "user_requirement" : null };
    }
    if (!BRAIN_SOURCES.has(c.source)) {
      // An inferred hard criterion is never a person's rule: preferred, and said so.
      return { ...base, strength: "preferred" as const, basis: "default_preferred" as const, warnings: [`"${c.label}" was inferred, not stated; it is treated as preferred`] };
    }
    const e = entries[c.dimension];
    if (!e) {
      return { ...base, strength: "mandatory" as const, basis: "ambiguous_legacy" as const,
        warnings: [`"${c.label}" is enforced as before, but nobody has confirmed it is mandatory; ask the owner`] };
    }
    const basis = String(e.basis ?? "");
    if (e.level !== "mandatory" || !PERSON_BASES.has(basis)) {
      return { ...base, strength: "preferred" as const, basis: "default_preferred" as const,
        warnings: e.level === "mandatory" ? [`"${c.label}" is marked mandatory without a person's approval (basis "${basis || "none"}"); treated as preferred`] : [] };
    }
    if (c.dimension === "geography") {
      const rb = String(e.restriction_basis ?? "");
      if (!RESTRICTION_BASES.has(rb)) {
        return { ...base, strength: "preferred" as const, basis: "default_preferred" as const,
          warnings: [`mandatory geography "${c.label}" has no restriction basis (legal, operational, territory); treated as preferred`] };
      }
      return { ...base, strength: "mandatory" as const, basis: basis as StrengthBasis, restriction_basis: rb };
    }
    return { ...base, strength: "mandatory" as const, basis: basis as StrengthBasis };
  });
}

/** Dimensions whose criteria answer the same Brain rule. */
const ANSWERED_BY: Readonly<Record<string, readonly string[]>> = {
  geography: ["geography", "headquarters", "presence"], headquarters: ["headquarters", "geography"],
};
/**
 * The rules a PERSON made mandatory in the Company Brain that no given criterion covers. They used
 * to be simply absent, so an assessment over the other rules read "meets every mandatory rule".
 */
export function uncheckedMandatory(criteria: readonly StrengthCriterion[], profile: Record<string, unknown> | null | undefined): StrengthCriterion[] {
  const have = new Set(criteria.filter((c) => c.strength === "mandatory").map((c) => c.dimension));
  return resolveStrengths(
    Object.keys(brainStrengths(profile)).filter((d) => !(ANSWERED_BY[d] ?? [d]).some((x) => have.has(x)))
      .map((d) => ({ id: `brain:unchecked:${d}`, kind: "hard", dimension: d, label: d.replace(/_/g, " "), source: "company_brain_policy" })),
    profile,
  ).filter((c) => c.strength === "mandatory");
}

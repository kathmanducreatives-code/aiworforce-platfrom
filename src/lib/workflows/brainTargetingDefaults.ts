// Workflow form defaults from the Company Brain's CANONICAL target market (ATLAS V5 integration).
//
// The dashboard's discovery workflows used to prefill from the legacy V1 fields — `company.industry`
// and `company.category`, which describe the SELLER, not who it sells to — and fell back to
// hard-coded "B2B" and "1–50". A Northwind-style workspace (target: Manufacturing / Distribution,
// 10–200 employees) was then searched as "B2B, 1–50", because the prompt's stated values override
// the Brain downstream. This reads the same canonical `target_customer` the server uses
// (normalizeCompanyBrain → compileCompanyBrainContext → radarTargeting; parity is tested), never
// the seller's own description, and leaves a field EMPTY when the Brain does not say — an empty
// field means "use the Company Brain", a guess would override it. Pure.
import { normalizeCompanyBrain } from '../normalizeCompanyBrain';

export interface BrainTargetingDefaults {
  industries: string[];
  locations: string[];
  size: { min: number | null; max: number | null; label: string };
  personas: string[];
  business_models: string[];
}

export function brainTargetingDefaults(profile: unknown): BrainTargetingDefaults {
  const v2 = normalizeCompanyBrain((profile ?? {}) as Record<string, unknown>);
  const tc = v2.target_customer;
  const { min, max } = tc.company_size;
  const label = min != null && max != null ? `${min}–${max}` : min != null ? `${min}+` : max != null ? `up to ${max}` : '';
  return {
    industries: [...tc.industries],
    locations: [...tc.geography],
    size: { min, max, label },
    personas: [...v2.buyer_personas],
    business_models: [...tc.business_models],
  };
}

const join = (xs: string[], n = 4) => xs.slice(0, n).join(', ');

/** The hiring workflow's stage select, chosen from the Brain's size range (the bucket holding its max). */
function stageFor(size: BrainTargetingDefaults['size']): string | undefined {
  const top = size.max ?? size.min;
  if (top == null) return undefined;
  if (top <= 50) return 'early-stage 1–50';
  if (top <= 250) return 'growth 51–250';
  return 'mid-market 251–1000';
}

/**
 * Brain-derived values for a workflow's fields. Only keys the Brain can answer are returned; the
 * caller keeps the field's own non-targeting default (count, strictness…) for the rest.
 */
export function workflowBrainValues(workflowId: string, profile: unknown): Record<string, string> {
  const t = brainTargetingDefaults(profile);
  const out: Record<string, string> = {};
  const put = (k: string, v: string | undefined) => { if (v && v.trim()) out[k] = v; };
  if (workflowId === 'find_icp_accounts') {
    put('category', t.industries.slice(0, 2).join(' or '));
    put('persona', join(t.personas, 2));
    put('industry', join(t.industries));
    put('location', join(t.locations));
    put('size', t.size.label);
  } else if (workflowId === 'find_hiring_signal_accounts') {
    put('industry', join(t.industries));
    put('location', join(t.locations));
    put('stage', stageFor(t.size));
  }
  return out;
}

/** Targeting fields whose registry default is a GUESS: never sent unless the Brain or the user filled them. */
export const TARGETING_FIELDS = new Set(['category', 'persona', 'industry', 'location', 'size']);

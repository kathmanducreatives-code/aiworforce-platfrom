// WHERE EACH CONFIRMED VALUE CAME FROM — decided by the server, stored with the value.
//
// `evidence.fields[path]` in the Company Brain says one of three things:
//
//   research      a stored research run of this workspace states this value (with its page)
//   ai_inference  the stored AI draft suggested it and the person confirmed it unchanged
//   founder       the person typed or changed it
//
// The browser names which runs were on screen; it never says what a value's
// source is. The server reads those runs itself and compares. What it cannot
// match is the person's own words, which is all it can prove.
//
// Each entry carries a fingerprint of the value it describes. Any later edit, by
// any writer, stops matching, so a stale source is never shown for a new value.
// Pure.

import type { Reconciliation } from "./companyBrainResearch/companyBrainReconcile.ts";

type Raw = Record<string, unknown>;
const isObj = (v: unknown): v is Raw => !!v && typeof v === "object" && !Array.isArray(v);

export type FieldSourceKind = "research" | "ai_inference" | "founder";
export interface FieldSource {
  kind: FieldSourceKind;
  run_id: string | null;
  url: string | null;
  confirmed_at: string;
  value_key: string;
}

/** The fields onboarding asks a person to check. */
export const SOURCED_PATHS = [
  "company.name", "company.website_url", "company.linkedin_url", "company.description", "company.category", "company.business_model",
  "company.team_size", "company.location", "company.founded",
  "founder.first_help_goal",
  "target_customer.industries", "target_customer.business_models", "target_customer.company_size", "target_customer.geography",
  "target_customer.must_have", "target_customer.disqualifiers",
  "buyer_personas", "triggers", "jobs_to_watch", "pain_points", "positive_examples",
  "positioning.promise", "positioning.differentiators", "positioning.use_cases", "positioning.pricing", "positioning.proof_points",
] as const;

const read = (o: unknown, path: string): unknown => path.split(".").reduce<unknown>((v, k) => isObj(v) ? v[k] : undefined, o);
const fold = (v: unknown) => String(v ?? "").normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();

/** The values a field holds, comparable whatever their order or shape. */
function atoms(v: unknown): string[] {
  if (Array.isArray(v)) return v.flatMap(atoms);
  if (isObj(v)) return Object.keys(v).sort().flatMap((k) => atoms(v[k]).map((a) => `${k}:${a}`));
  const s = fold(v);
  return s ? [s] : [];
}

export function valueKey(v: unknown): string {
  let h = 0xcbf29ce484222325n;
  for (const b of new TextEncoder().encode(JSON.stringify(atoms(v).sort()))) h = ((h ^ BigInt(b)) * 0x100000001b3n) & 0xffffffffffffffffn;
  return h.toString(16).padStart(16, "0");
}

export function resolveFieldSources(input: {
  profile: Raw;
  reconciliation: Reconciliation | null;
  /** `typed` is what the person had written before the draft: the draft repeats it, it did not suggest it. */
  draft: { run_id: string; output: Raw; typed?: Raw } | null;
  nowIso: string;
}): Record<string, FieldSource> {
  const { profile, reconciliation: r, draft, nowIso } = input;
  const stated = [
    ...(r?.facts ?? []).filter((f) => f.path).map((f) => ({ path: f.path!, value: f.value, evidence: f.evidence[0] })),
    ...(r?.conflicts ?? []).filter((c) => c.path).flatMap((c) => c.options.map((o) => ({ path: c.path!, value: o.value, evidence: o.evidence }))),
  ];
  const out: Record<string, FieldSource> = {};
  for (const path of SOURCED_PATHS) {
    const value = read(profile, path);
    const mine = atoms(value);
    if (!mine.length) continue;
    const base = { confirmed_at: nowIso, value_key: valueKey(value) };
    const hit = stated.find((s) => s.path === path && mine.length === 1 && mine[0] === fold(s.value));
    if (hit) { out[path] = { kind: "research", run_id: hit.evidence.run_id, url: hit.evidence.url, ...base }; continue; }
    const typed = path.startsWith("company.") ? atoms(draft?.typed?.[path.slice(8)]) : [];
    if (mine.length === 1 && typed.includes(mine[0])) { out[path] = { kind: "founder", run_id: null, url: null, ...base }; continue; }
    const suggested = new Set(atoms(draft ? read(draft.output, path) : undefined));
    // Dropping some suggestions leaves suggestions; adding or rewording one makes the list theirs.
    if (draft && mine.every((m) => suggested.has(m))) { out[path] = { kind: "ai_inference", run_id: draft.run_id, url: null, ...base }; continue; }
    out[path] = { kind: "founder", run_id: null, url: null, ...base };
  }
  return out;
}

/** The recorded source of a field, or null when none is recorded for the value it holds NOW. */
export function fieldSourceOf(profile: unknown, path: string): FieldSource | null {
  const e = read(profile, "evidence");
  const f = isObj(e) && isObj(e.fields) ? e.fields[path] as FieldSource | undefined : undefined;
  return f && f.value_key === valueKey(read(profile, path)) ? f : null;
}

/** The profile with these sources recorded; other fields' records are kept. */
export function withFieldSources(profile: Raw, sources: Record<string, FieldSource>): Raw {
  if (!Object.keys(sources).length) return profile;
  const evidence = isObj(profile.evidence) ? profile.evidence : {};
  return { ...profile, evidence: { ...evidence, fields: { ...(isObj(evidence.fields) ? evidence.fields : {}), ...sources } } };
}

/** A patch from outside may not carry field sources: only the server records them. */
export function withoutClientFieldSources<T>(patch: T): T {
  if (!isObj(patch) || !isObj(patch.evidence) || !("fields" in patch.evidence)) return patch;
  const { fields: _drop, ...evidence } = patch.evidence;
  return { ...patch, evidence } as T;
}

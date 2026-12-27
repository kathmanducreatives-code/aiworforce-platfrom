// ATLAS EXCLUSION SCREENING for a recorded company (specialist qualification, 2026-12-01).
//
// ONE rule, shared with discovery: whole words plus the reviewed aliases (exclusionPhrase.ts).
// It answers five different things and never collapses them:
//
//   not_applicable      the Company Brain has no exclusions and no rejected accounts
//   unknown             the Company Brain context could not be read
//   needs_verification  exclusions exist, but there is no industry evidence to screen against
//   passed              evidence exists and no exclusion matches it
//   rejected            the company itself matches an exclusion — with its source
//
// A provider's label or an event's text that names an exclusion is not proof (owner rule, 2026-12-27):
// it is needs_verification, never rejected and never passed.
//
// The exclusions come from the canonical ATLAS Brain contract (atlasView): the profile's ICP
// disqualifiers and the APPROVED, servable memory exclusions, each with its provenance, plus the
// accounts a person rejected. Pure.

import { exclusionMatches, phraseMatches } from "./exclusionPhrase.ts";
import { normalizeCompanyNameForMatching } from "./decisionMaker/companyIdentity.ts";
import { geographyVerdict, isKnownPlace } from "./geographyResolver.ts";

export type ExclusionKind = "industry" | "company_type" | "company" | "domain" | "keyword" | "geography";
export interface ExclusionRef {
  kind: ExclusionKind;
  value: string;
  /** "profile": the Company Brain's ICP; "memory": an approved, servable memory (with its id). */
  source: "profile" | "memory";
  memory_id: string | null;
}
export type ScreenStatus = "not_applicable" | "unknown" | "needs_verification" | "passed" | "rejected";
export interface ScreenResult { status: ScreenStatus; matched: ExclusionRef | null; evidence: string; checked: ExclusionRef[] }

export interface ScreenInput {
  /** The ATLAS Brain contract's exclusions; null = the Brain context could not be read. */
  exclusions: ExclusionRef[] | null;
  rejectedAccountRefs: readonly string[];
  company: { name: string | null; domain: string | null; account_id: string | null };
  /** Industry evidence actually recorded for the company (provider label, LISA's industry match…). */
  industryEvidence: readonly string[];
  /**
   * Text that may NAME an excluded industry (the recorded event's title) but is not industry
   * evidence: it can hold ("opens a consumer retail store"); it never makes screening "passed".
   */
  contextText?: readonly string[];
}

const host = (d: string | null) => (d ?? "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "");
const plain = (s: string) => s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).join(" ");

/** What a match is worth. "stated": established, the company is out. "reported": possible, it waits. */
export type MatchBasis = "stated" | "reported";

/**
 * Is this the company the rule names? Its website, or exactly its name, establishes it. Two things do not:
 * a name that differs only by its legal form ("Acme" / "Acme GmbH"), and the same name on a website other
 * than the one the rules give for that name ("Acme" and acme.com excluded; this Acme is acme.io).
 */
export function companyRuleMatch(rules: readonly string[], c: { name: string | null; domain: string | null }): { value: string; basis: MatchBasis } | null {
  const d = host(c.domain), sites = rules.map(host).filter((x) => x.includes("."));
  const site = rules.find((r) => host(r).includes(".") && !!d && (d === host(r) || d.endsWith(`.${host(r)}`)));
  if (site) return { value: site, basis: "stated" };
  const name = plain(c.name ?? "");
  if (!name) return null;
  const same = rules.find((r) => plain(r) === name);
  if (same) {
    const label = name.replace(/ /g, "");
    return { value: same, basis: !!d && sites.some((s) => s.split(".")[0].replace(/-/g, "") === label) ? "reported" : "stated" };
  }
  const key = normalizeCompanyNameForMatching(c.name);
  const near = key ? rules.find((r) => normalizeCompanyNameForMatching(r) === key) : undefined;
  return near ? { value: near, basis: "reported" } : null;
}

/**
 * Is the company in a place the rules exclude? Only its VERIFIED headquarters establishes it; a stored
 * place is a provider's claim. Words alone, or a verified place too broad to tell ("United States" when
 * Texas is excluded), are never more than possible.
 */
export function placeRuleMatch(rules: readonly string[], location: string | null | undefined, verified: boolean): { value: string; basis: MatchBasis } | null {
  if (!location) return null;
  const read = rules.map((value) => ({ value, verdict: geographyVerdict(location, [value]) }));
  const inside = read.find((x) => x.verdict === "match");
  if (inside) return { value: inside.value, basis: verified ? "stated" : "reported" };
  const maybe = read.find((x) => x.verdict === "unresolvable"
    && (phraseMatches(location, x.value) || phraseMatches(x.value, location) || (verified && isKnownPlace(x.value))));
  return maybe ? { value: maybe.value, basis: "reported" } : null;
}

export function screenExclusions(i: ScreenInput): ScreenResult {
  if (i.exclusions === null) return { status: "unknown", matched: null, checked: [], evidence: "Company Brain context unavailable: exclusions could not be checked" };
  const refs = i.exclusions;
  if (!refs.length && !i.rejectedAccountRefs.length) return { status: "not_applicable", matched: null, checked: [], evidence: "no exclusions are configured in your Company Brain" };
  const say = (r: ExclusionRef) => `${r.kind.replace("_", " ")} "${r.value}" (${r.source === "memory" ? `approved memory ${r.memory_id}` : "Company Brain profile"})`;
  // The company itself: an explicit company / domain exclusion, or an account a person rejected.
  if (i.company.account_id && i.rejectedAccountRefs.includes(i.company.account_id)) {
    return { status: "rejected", matched: null, checked: refs, evidence: "an account a person rejected" };
  }
  const named = refs.filter((r) => r.kind === "domain" || r.kind === "company");
  const self = companyRuleMatch(named.map((r) => r.value), i.company), selfRef = named.find((r) => r.value === self?.value) ?? null;
  if (self?.basis === "stated") return { status: "rejected", matched: selfRef, checked: refs, evidence: `excluded ${say(selfRef!)}` };
  const word = refs.find((r) => r.kind === "keyword" && i.company.name && exclusionMatches(i.company.name, r.value));
  if (word) return { status: "rejected", matched: word, checked: refs, evidence: `"${i.company.name}" matches ${say(word)}` };
  if (self) return { status: "needs_verification", matched: selfRef, checked: refs, evidence: `its name is close to ${say(selfRef!)}, but it may be a different company` };
  // Industry-like exclusions need industry EVIDENCE; a name is not evidence of an industry.
  const industryRefs = refs.filter((r) => r.kind === "industry" || r.kind === "company_type" || r.kind === "keyword");
  const ev = i.industryEvidence.map((x) => x.trim()).filter(Boolean);
  for (const r of industryRefs) {
    const hit = ev.find((e) => exclusionMatches(e, r.value)) ?? (i.contextText ?? []).find((t) => exclusionMatches(t, r.value));
    if (hit) return { status: "needs_verification", matched: r, checked: refs, evidence: `"${hit}" may match ${say(r)}: a stored label or text is not proof` };
  }
  if (industryRefs.length && !ev.length) {
    return { status: "needs_verification", matched: null, checked: refs, evidence: `no industry evidence is recorded for this company to screen against ${industryRefs.length} exclusion${industryRefs.length === 1 ? "" : "s"}` };
  }
  const place = refs.find((r) => r.kind === "geography");
  if (place) return { status: "needs_verification", matched: null, checked: refs, evidence: `no verified headquarters is recorded to check against ${say(place)}` };
  return { status: "passed", matched: null, checked: refs, evidence: ev.length ? `screened against ${refs.length} exclusion${refs.length === 1 ? "" : "s"}: "${ev.join('", "')}" matches none` : "screened: no exclusion names this company" };
}

// NAMED-COMPANY QUALIFICATION — a company the request (or an agent hand-off) names, before
// anyone knows its domain or LinkedIn page (D1 acceptance 2026-12-19, stage 2b).
//
// "Qualify AmericanMaid Plastics Inc. as a customer" names ONE company and asks whether it fits
// the workspace's ICP. Three meanings, kept apart:
//   * the COMPANY is a `known_companies` requirement. Named without an identifier, its identity
//     is a research requirement (`to_resolve`): a provider must find it by name and prove it.
//     It is never treated as verified because the user typed it;
//   * the TASK ("qualify … as a customer / against our ICP") is the objective, not a property of
//     a company: recorded as a `qualification_objective` merge, never a requirement;
//   * the ICP is the Company Brain's (applied by lead-pipeline, its REQUIRED rules unchanged).
//     A qualification against an ICP the Brain cannot state is asked, never run.
//
// Pure: no I/O.

/** A company an agent hands over with its own structured fields (LISA → ATLAS), not request text. */
export interface StructuredCompany {
  name: string;
  domain: string | null;
  linkedinUrl: string | null;
  /**
   * How the agent's own text may refer to this company WITHOUT that being proof of identity: an
   * unverified domain the signal mentioned ("Qualify Acme Inc. (acme.com) as a customer"). Used
   * only to recognise the request's mention of this company; never an identifier.
   */
  aliases?: readonly string[];
  /** Where it came from, e.g. "signal_handoff" (the signal id is in `ref`). */
  source: "signal_handoff";
  ref: string | null;
}

/** How a structured company may be referred to in request text: its name first, then its identifiers and aliases. */
export const companyMentions = (c: StructuredCompany): string[] =>
  [c.name, c.domain, c.linkedinUrl, ...(c.aliases ?? [])].filter((x): x is string => !!x?.trim()).map((x) => x.trim());

/**
 * Is the WHOLE request only the qualification task about one of these structured companies
 * ("Qualify <name> as a customer", "Qualify <name> (<domain>) as a customer", "Qualify this
 * company against our ICP")? Then the company is the target and nothing in the text needs reading.
 */
export const handoffTaskOnly = (query: string, companies: readonly StructuredCompany[]): StructuredCompany[] =>
  companies.filter((c) => String(c?.name ?? "").trim() && qualificationObjectiveOnly(query, companyMentions(c)));

const DOMAIN = /^(?!-)[a-z0-9-]+(\.[a-z0-9-]+)+$/i;
export const isCompanyDomain = (v: string) => DOMAIN.test(v.trim().replace(/^https?:\/\//i, "").replace(/^www\./i, "").split("/")[0]) && !/linkedin\.com/i.test(v);
export const isCompanyLinkedinUrl = (v: string) => /linkedin\.com\/company\/[^/?#\s]+/i.test(v);

/**
 * `supplied_identifier`: a domain or LinkedIn company page, checkable as given.
 * `to_resolve`: a name only. A provider must find the company by name and prove who it is.
 */
export type IdentityStatus = "supplied_identifier" | "to_resolve";
export const identityStatusOf = (value: string): IdentityStatus =>
  isCompanyDomain(value) || isCompanyLinkedinUrl(value) ? "supplied_identifier" : "to_resolve";

// Trailing legal forms only. A company is never matched by a prefix, a typo or a translation:
// "Solana" and "Solana Labs" stay two companies (RC08).
const LEGAL_SUFFIX = /(?:\s+(?:inc|incorporated|llc|l\s*l\s*c|ltd|limited|corp|corporation|co|company|plc|gmbh|ag|sa|s\s*a|bv|nv|pty|lp|llp|srl|spa|oy|ab|as|kk))+$/u;

/**
 * The identity key of a company NAME: case, punctuation and trailing legal forms ignored,
 * every script kept ("AmericanMaid Plastics Inc." = "AmericanMaid Plastics" = "americanmaid
 * plastics, inc"). Nothing else: no fuzzy matching, no accent stripping, no word dropping.
 */
export function companyNameKey(name: string): string {
  const words = String(name ?? "").normalize("NFC").toLowerCase().replace(/[^\p{L}\p{N}\p{M}]+/gu, " ").trim();
  const stripped = words.replace(LEGAL_SUFFIX, "").trim();
  return (stripped || words).replace(/\s+/g, " ");
}

// The words a qualification TASK is made of: the verb, the role the company would play, and a
// reference to the workspace's own profile. A phrase made only of these (plus the company's own
// name) states the objective; one with any other word ("in Ohio", "over 50 staff") does not.
const TASK_WORDS = new Set([
  "qualify", "qualified", "qualifies", "qualifying", "qualification", "check", "assess", "evaluate", "score", "vet", "review",
  "whether", "if", "is", "are", "would", "be", "could", "as", "a", "an", "the", "for", "to", "against", "with", "by", "and", "of",
  "our", "my", "us", "we", "your", "its", "it", "this", "that", "company", "companies", "account",
  "customer", "customers", "client", "clients", "prospect", "prospects", "lead", "leads", "buyer", "target", "potential", "possible", "new",
  "fit", "fits", "good", "match", "matches", "icp", "ideal", "profile", "criteria", "brain", "standards", "requirements",
]);
const words = (s: string) => String(s ?? "").normalize("NFC").toLowerCase().replace(/[^\p{L}\p{N}\p{M}]+/gu, " ").trim().split(" ").filter(Boolean);

/**
 * Is this quoted phrase only the qualification TASK about the named companies ("as a customer",
 * "Qualify AmericanMaid Plastics Inc. against our ICP")? It must contain a task word that is not
 * just filler, and every other word must be a task word or a word of a named company.
 */
export function qualificationObjectiveOnly(span: string, companyNames: readonly string[]): boolean {
  const w = words(span);
  if (!w.length) return false;
  const nameWords = new Set(companyNames.flatMap((n) => words(n)));
  return w.some((x) => MEANINGFUL_TASK_WORDS.has(x)) && w.every((x) => TASK_WORDS.has(x) || nameWords.has(x));
}
// The task words that actually say "qualify" (filler such as "the", "our", "is" does not).
const MEANINGFUL_TASK_WORDS = new Set(["qualify", "qualified", "qualifies", "qualifying", "qualification", "assess", "evaluate", "vet", "customer", "customers",
  "client", "clients", "prospect", "prospects", "buyer", "fit", "fits", "icp", "ideal", "match", "matches", "target"]);

/**
 * Is this quoted phrase only ONE company's own words: its name in any spelling of its legal form,
 * or its full name together with how the same hand-off referred to it ("Acme Inc. (acme.com)")?
 * `companies` holds each company's mentions, its name first. A part of a name is not the name.
 */
export function companyNameOnly(span: string, companies: readonly (readonly string[])[]): boolean {
  const k = companyNameKey(span);
  if (!k) return false;
  return companies.some((mentions) => {
    if (mentions.some((n) => companyNameKey(n) === k)) return true;
    const own = new Set(mentions.flatMap((n) => words(n)));
    const nameWords = words(companyNameKey(mentions[0] ?? ""));
    const w = words(span);
    return nameWords.length > 0 && nameWords.every((x) => w.includes(x)) && w.every((x) => own.has(x));
  });
}

/** "AmericanMaid Plastics Inc." (domain) — the card text for one company, with its identity state. */
export function companyCardText(value: string): string {
  return identityStatusOf(value) === "to_resolve" ? `${value} (identity to be researched and proven by name)` : value;
}

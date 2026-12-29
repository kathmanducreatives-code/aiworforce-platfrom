// WHAT IS STORED ABOUT ONE COMPANY, for the Company Intelligence Desk and the lead table.
//
// A reader, never a judge: it takes the discovery pipeline's own record (`raw.agentory_pipeline` on the lead
// and the account) and says what was checked, by whom, when, and on what footing. Three rules:
//   - a REPORTED value (a provider's record) is never shown as a VERIFIED one
//   - a criterion with no evidence "needs verification"; it is neither met nor failed
//   - nothing is filled in: a missing date, excerpt or source stays missing
//
// Pure and free of path aliases, so the Deno suite can test it directly.

import type { LeadDecisionState } from "./leadDecisionState";
import type { LeadRow } from "./types";

type Raw = Record<string, unknown>;
const obj = (v: unknown): Raw => (v && typeof v === "object" && !Array.isArray(v) ? (v as Raw) : {});
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const list = (v: unknown): Raw[] => (Array.isArray(v) ? v.filter((x) => x && typeof x === "object" && !Array.isArray(x)) as Raw[] : []);
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && !!x.trim()) : []);
const http = (u: string | null): string | null => (u && /^https?:\/\//i.test(u) ? u : null);
const words = (s: string) => s.replace(/[_-]+/g, " ").trim();
const capital = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

// ---------- names people can read ----------

const SOURCE_NAME: Record<string, string> = {
  leadocean: "LeadOcean", apollo: "Apollo", apify: "Apify", firecrawl: "Company website", website: "Company website", company_website: "Company website",
  linkedin: "LinkedIn company page", linkedin_company_search: "LinkedIn company search", linkedin_job_search: "LinkedIn jobs",
  apify_linkedin_company_details: "LinkedIn company page", apify_linkedin_company_search: "LinkedIn company search", apify_linkedin_job_search: "LinkedIn job posting",
  apify_funding_atomus: "Atomus funding data", apify_funding_pvalyou: "Pvalyou company record", funding_corroboration: "Atomus and Pvalyou, cross-checked",
  lisa: "LISA", lisa_signal: "LISA signal", manual: "Added by hand", csv_import: "CSV import",
};
/** Engine rules are how data was checked, never where it came from. */
const ENGINE = new Set(["deterministic_verdict", "engine", "industry_label", "size_fit", "icp_relevance", "role", "signals", "phone_available"]);

/** `lead_pipeline:leadocean` → "LeadOcean". The stored key stays available as technical detail. */
export function sourceName(raw: string | null | undefined): string | null {
  const s = str(raw);
  if (!s) return null;
  const names = s.replace(/^[a-z_]*pipeline:/i, "").split(/[+,]/).map((p) => p.trim()).filter((p) => p && !ENGINE.has(p.toLowerCase()))
    .map((p) => SOURCE_NAME[p.toLowerCase()] ?? (/^[a-z0-9_-]+$/.test(p) ? capital(words(p)) : p));
  return names.length ? [...new Set(names)].join(" and ") : null;
}

// ---------- the record ----------

export type Basis = "verified" | "reported" | "unknown";
export type CriterionStatus = "matched" | "failed" | "unknown" | "not_assessed";
export interface RecordCheck { id: string; dimension: string; status: CriterionStatus; reason: string; source: string | null; sourceKey: string | null; url: string | null; observedAt: string | null }
export interface RecordFact { id: "headquarters" | "company_size" | "industry" | "business_model"; label: string; value: string | null; basis: Basis; basisText: string; source: string | null; sourceKey: string | null; url: string | null; quote: string | null; observedAt: string | null; note: string | null }
export interface RecordSignal { id: string; type: string; excerpt: string | null; url: string | null; eventDate: string | null; collectedAt: string | null; source: string | null; sourceKey: string | null }
export interface RecordPerson { id: string; name: string | null; title: string | null; email: string | null; phone: string | null; linkedinUrl: string | null; verified: boolean; role: string | null }
export interface CompanyRecord {
  verdict: "qualified" | "pending" | "rejected" | null;
  decidedAt: string | null;
  checks: RecordCheck[];
  gaps: string[];
  facts: RecordFact[];
  signals: RecordSignal[];
  /** The later company verification, when one ran. */
  verification: { at: string | null; stale: boolean; gaps: string[]; identity: string | null } | null;
  blockers: string[];
  people: RecordPerson[];
  /** The stored `accounts.source`, as written. */
  sourceKey: string | null;
  /** The signal a hand-off brought this company from, when its provenance names one. */
  sourceSignalId?: string | null;
}

function readChecks(v: unknown): RecordCheck[] {
  return list(v).filter((c) => str(c.dimension)).map((c, i) => {
    const ev = list(c.evidence), first = ev.find((e) => http(str(e.url))) ?? ev[0] ?? {};
    const key = str(first.actor) ?? str(c.actor);
    return {
      id: str(c.criterion_id) ?? `check-${i}`, dimension: String(c.dimension),
      status: c.result === "pass" ? "matched" : c.result === "fail" ? "failed" : "unknown",
      reason: str(c.reason) ?? "", source: sourceName(key), sourceKey: key, url: http(str(first.url)),
      observedAt: str(first.observed_at),
    };
  });
}

function valueText(v: unknown): string | null {
  if (typeof v === "number") return String(v);
  if (typeof v === "string") return str(v);
  const o = obj(v), min = o.min ?? o.from, max = o.max ?? o.to;
  if (typeof min === "number" && typeof max === "number") return min === max ? String(min) : `${min}–${max}`;
  if (typeof min === "number") return `${min} or more`;
  return typeof o.count === "number" ? String(o.count) : str(o.label);
}
const BASIS: Record<string, [Basis, string]> = {
  verified: ["verified", "Verified"], corroborated: ["verified", "Confirmed by two sources"], verified_b2b: ["verified", "Verified on the company’s website"], not_b2b: ["verified", "Verified on the company’s website"],
  source_backed: ["reported", "Stated on the company’s LinkedIn page"], provider_reported: ["reported", "Reported, not independently verified"], likely_b2b: ["reported", "Likely, not confirmed"], mixed: ["reported", "Mixed evidence"],
  contested: ["unknown", "Sources disagree"],
};
const FACTS: Array<[RecordFact["id"], string]> = [["industry", "Industry"], ["company_size", "Employees"], ["headquarters", "Headquarters"], ["business_model", "Business model"]];

export interface CompanyRecordInput {
  leadRaw: unknown; accountRaw: unknown; accountSource: string | null;
  /** What the account row itself holds: reported values, of mixed provenance. */
  reported: { industry: string | null; employees: string | number | null; location: string | null };
  people: RecordPerson[];
}

export function readCompanyRecord(input: CompanyRecordInput): CompanyRecord {
  const p = obj(obj(input.leadRaw).agentory_pipeline), v = obj(p.company_verification), q = obj(p.qualification);
  const stale = v.stale === true;
  const has = Object.keys(v).length > 0;
  const later = has && !stale ? readChecks(v.checks) : [];
  const vf = obj(v.facts), af = obj(obj(obj(input.accountRaw).agentory_pipeline).company_facts);
  const verdict = ({ eligible: "qualified", pending: "pending", ineligible: "rejected" } as const)[String(obj(p.statuses).qualification ?? "") as "eligible"] ?? null;
  const reported: Record<RecordFact["id"], unknown> = { industry: input.reported.industry, company_size: input.reported.employees, headquarters: input.reported.location, business_model: null };

  const facts = FACTS.map(([id, label]): RecordFact => {
    const f = obj(vf[id]), a = obj(af[id === "company_size" ? "employee_count" : id]);
    const status = String(f.status ?? "");
    // A verified value from a stale verification is a report again, not a verification.
    const known = BASIS[status];
    const value = valueText(f.value) ?? valueText(f.provider_value) ?? valueText(a.value) ?? valueText(reported[id]);
    const fromVerification = !!known && (valueText(f.value) ?? valueText(f.provider_value)) !== null;
    const [basis, basisText] = value === null ? (["unknown", "Not recorded"] as const)
      : fromVerification ? (stale && known[0] === "verified" ? (["reported", "Verified earlier, now out of date"] as const) : known)
      : (["reported", "Reported, not independently verified"] as const);
    const key = str(f.source) ?? str(a.source) ?? (value !== null ? input.accountSource : null);
    return { id, label, value: id === "business_model" && value ? capital(words(value)) : value, basis, basisText, source: sourceName(key), sourceKey: key, url: http(str(f.url)), quote: str(f.quote), observedAt: str(f.observed_at), note: str(f.reason) ?? str(f.note) };
  });

  return {
    verdict, decidedAt: str(q.decided_at),
    checks: later.length ? later : readChecks(q.checks),
    gaps: strs(q.gaps), facts,
    signals: list(p.signals).map((s, i) => ({
      id: str(s.id) ?? `signal-${i}`, type: str(s.type) ?? "signal", excerpt: str(s.excerpt), url: http(str(s.source_url)),
      eventDate: str(s.event_date), collectedAt: str(s.collected_at), source: sourceName(str(s.provider)), sourceKey: str(s.provider),
    })),
    verification: has ? { at: str(v.verified_at), stale, gaps: list(v.remaining_gaps).map((g) => str(g.reason) ?? words(String(g.dimension ?? ""))).filter(Boolean), identity: str(obj(v.record).identity) } : null,
    blockers: strs(p.outreach_blockers), people: input.people, sourceKey: input.accountSource, sourceSignalId: str(obj(p.provenance).source_signal_id),
  };
}

// ---------- what the screen says ----------

export type Tone = "positive" | "attention" | "negative" | "neutral";
export interface Said { label: string; tone: Tone; note: string | null }

const DIMENSION: Record<string, string> = { company_size: "company size", company_size_band: "company size", headcount: "company size", headquarters: "headquarters", geography: "location", presence: "location", business_model: "business model", industry: "industry", exclusion: "exclusions", excluded_company_types: "exclusions" };
export const dimensionName = (d: string) => DIMENSION[d] ?? words(d);

/** The company's requirements no evidence has settled, by name. */
export function openRequirements(row: LeadRow): string[] {
  const checks = row.canonical?.record?.checks;
  const dims = checks ? checks.filter((c) => c.status === "unknown").map((c) => c.dimension) : row.unverifiedRequirements ?? [];
  return [...new Set(dims.map(dimensionName))];
}

/** Has the COMPANY been verified? Separate from its fit score and from the decision. */
export function verificationStatus(row: LeadRow): Said {
  const r = row.canonical?.record, open = openRequirements(row);
  if (r?.verdict === "rejected") return { label: "Failed", tone: "negative", note: "does not meet your criteria" };
  if (r?.verification?.identity === "conflict") return { label: "Conflicting", tone: "attention", note: "the records may describe another company" };
  if (r?.verification?.stale) return { label: "Out of date", tone: "attention", note: "your criteria or its data changed" };
  if (open.length) return { label: "Needs verification", tone: "attention", note: open.join(", ") };
  if (r?.verification) {
    // A check can pass on a figure only one source reported. The headline says so instead of hiding it.
    const reported = r.facts.filter((f) => f.value && f.basis === "reported").map((f) => dimensionName(f.id));
    return { label: "Verified", tone: "positive", note: reported.length ? `against your criteria; ${reported.join(", ")} reported only` : "against your criteria" };
  }
  if (r?.checks.length) return { label: "Checked", tone: "neutral", note: "at discovery, against your criteria" };
  if (row.providerDiscovery) return row.providerDiscovery.verification === "evidence" && row.providerDiscovery.status === "qualified"
    ? { label: "Checked", tone: "neutral", note: "against the provider’s data" } : { label: "Needs verification", tone: "attention", note: "provider data only" };
  return { label: "Not verified", tone: "attention", note: "no check is recorded" };
}

/** The decision, in words that never promote an unverified or unqualified account. */
export function decisionStatus(row: LeadRow, s: LeadDecisionState): Said {
  if (s.decision === "skip") return { label: "Skip", tone: "neutral", note: row.accountStatus === "archived" ? "archived" : "does not qualify" };
  if (["contacted", "replied", "meeting"].includes(s.lifecycle)) return { label: ({ contacted: "Contacted", replied: "Replied", meeting: "Meeting" } as Record<string, string>)[s.lifecycle], tone: "positive", note: "in conversation" };
  if (s.decision === "watch") return { label: "Watch", tone: "neutral", note: "not qualified yet" };
  if (s.decision === "needs_review") return { label: "Needs review", tone: "attention", note: !s.accountQualified ? "not qualified yet" : bestPerson(row)?.verified ? "confirm the buyer" : "buyer unverified" };
  if (openRequirements(row).length || row.canonical?.record?.verification?.stale) return { label: "Verify first", tone: "attention", note: "then contact" };
  return { label: "Contact", tone: "positive", note: s.buyerState === "missing" ? "needs a buyer" : null };
}

export type NextKind = "verify" | "research" | "find_buyer" | "review" | "opener" | "follow_up" | "none";
export type DeskTab = "overview" | "qualification" | "people" | "evidence" | "activity";
export interface NextStep { kind: NextKind; label: string; why: string; tab: DeskTab }

/** The one thing to do next. Verification comes before buyers and outreach while a requirement is open. */
export function nextStep(row: LeadRow, s: LeadDecisionState): NextStep {
  const open = openRequirements(row), stale = row.canonical?.record?.verification?.stale === true;
  if (s.decision === "skip") return { kind: "none", label: "No action", why: "This company does not qualify or is archived.", tab: "qualification" };
  if (s.lifecycle === "contacted") return { kind: "follow_up", label: "Follow up", why: "This company has been contacted. Record the reply or the next touch.", tab: "activity" };
  if (s.lifecycle === "replied" || s.lifecycle === "meeting") return { kind: "none", label: "In conversation", why: "The conversation is under way. Keep its status up to date.", tab: "activity" };
  if (open.length || stale) return { kind: "verify", label: "Verify company", why: stale ? "The last verification is out of date." : `Not settled yet: ${open.join(", ")}. Verify before spending time on outreach.`, tab: "qualification" };
  if (s.researchState === "needed") return { kind: "research", label: "Research company", why: "No source is recorded for this company yet.", tab: "overview" };
  if (s.decision === "watch") return { kind: "review", label: "Review evidence", why: "It is not qualified against your criteria. Check why before going further.", tab: "qualification" };
  if (s.buyerState === "missing") return { kind: "find_buyer", label: "Find decision-makers", why: "The company fits, but no one to contact is recorded.", tab: "people" };
  if (s.buyerState === "needs_review") return { kind: "review", label: "Review the buyer", why: bestPerson(row)?.verified ? "A verified contact was found. Confirm this is the right person before writing to them." : "A contact was found; their role still needs checking.", tab: "people" };
  if (s.outreachState !== "none") return { kind: "opener", label: "Review the opener", why: "A draft is ready. Nothing is sent until you act on it.", tab: "people" };
  return { kind: "review", label: "Review evidence", why: "Qualified with a verified buyer. No opener has been drafted.", tab: "overview" };
}

export interface Timing { text: string; date: string | null; url: string | null; source: string | null; sourceKey: string | null }
const TIMELY = /hiring|job|fund|invest|series|rais|news|press|announce|expan|launch|acqui|leader|facility|engage|signal/i;
const SIGNAL_NAME: Record<string, string> = { job_posting: "Hiring", hiring: "Hiring", funding: "Funding", news: "In the news", expansion: "Expansion", leadership_change: "Leadership change" };

/** Why now: only a dated event or a recorded signal. A company record says who they are, not when to call. */
export function timingEvidence(row: LeadRow): Timing[] {
  const own = (row.canonical?.record?.signals ?? []).map((s) => ({ text: s.excerpt ?? SIGNAL_NAME[s.type] ?? capital(words(s.type)), date: s.eventDate, url: s.url, source: s.source, sourceKey: s.sourceKey }));
  if (own.length) return own;
  return row.sources.filter((s) => s.sourceType && TIMELY.test(s.sourceType) && !/^(industry|company size|company_size|geography|business)/i.test(s.sourceType))
    .map((s) => ({ text: s.headline ?? capital(words(s.sourceType!)), date: s.publishedAt, url: s.url, source: sourceName(s.discoveryMethod), sourceKey: s.discoveryMethod }));
}

/** The company as a prepared question states it (agentExperience/asks): recorded values, each on its real footing. */
export function companyAsk(row: LeadRow, s: LeadDecisionState) {
  const facts = (row.canonical?.record?.facts ?? []).filter((f) => f.value).map((f) => ({ label: f.label, value: f.value!, reported: f.basis !== "verified" }));
  const plain = [["Industry", row.industry], ["Employees", row.employeeCount], ["Location", row.location]].filter((x): x is [string, string] => !!x[1]).map(([label, value]) => ({ label, value: String(value), reported: true }));
  const t = timingEvidence(row)[0];
  return {
    name: row.name, facts: facts.length ? facts : plain, open: openRequirements(row),
    verification: verificationStatus(row).label, decision: decisionStatus(row, s).label, timing: t ? `${t.text}${t.date ? ` (${t.date.slice(0, 10)})` : ""}` : null,
  };
}

/** The person to show for this company: the selected recipient, else the best contact found, never as verified. */
export function bestPerson(row: LeadRow): RecordPerson | null {
  const r = row.selectedRecipient;
  if (r) return { id: r.id, name: r.fullName, title: r.title, email: r.email, phone: r.phone, linkedinUrl: r.linkedinUrl, verified: r.verified, role: r.roleVerification ?? null };
  const people = row.canonical?.record?.people ?? [];
  return people.find((p) => p.role !== "employment_mismatch") ?? people[0] ?? null;
}
export function personStatus(p: { verified: boolean; role: string | null }): Said {
  if (p.verified) return { label: "Verified buyer", tone: "positive", note: null };
  if (p.role === "employment_mismatch") return { label: "No longer there", tone: "negative", note: "The provider’s own record places them elsewhere." };
  if (p.role === "requires_role_verification") return { label: "Role unverified", tone: "attention", note: "The title comes from a provider. Their role and current employment are not confirmed." };
  return { label: "Needs review", tone: "attention", note: "This contact has not been verified." };
}
/** The search a company came from: its run, its query, or how it was found. */
export const runKeyOf = (r: LeadRow): string | null => r.strongestSource ? r.strongestSource.searchRunId ?? r.strongestSource.searchQuery ?? `no-run-${r.strongestSource.discoveryMethod ?? "unknown"}` : null;

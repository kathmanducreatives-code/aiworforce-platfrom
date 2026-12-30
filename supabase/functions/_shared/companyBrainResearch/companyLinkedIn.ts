// Company LinkedIn enrichment (Onboarding v3, Step 2 — OPTIONAL).
//
// The website is always enough; this only runs when the user supplies a company
// LinkedIn URL and clicks Analyze. One company page max. Never enumerates
// employees, never touches contacts. Actor id configurable via
// APIFY_ACTOR_LINKEDIN_COMPANY_SCRAPER.
//
// `normalizeCompanyLinkedIn` is pure → fixture-tested, no provider in tests.

import {
  type CompanyLinkedInResearch, type ResearchDeps,
  asString, asStringArray, uniq, confidenceFrom, isHttpUrl,
} from "./types.ts";
import { stripContactFields, unwrapActorRow } from "./founderLinkedIn.ts";
import { linkedInLocationEntries } from "../hiringActorNormalizers.ts";
import { linkedInDeclaredSizeBand, sizeBandLabel } from "../companySize.ts";
import { COMPANY_DETAILS_ACTOR_ID, normalizeCompanyLinkedInUrl } from "../structuredCompanyEnrichment.ts";

export const COMPANY_ACTOR_ENV = "APIFY_ACTOR_LINKEDIN_COMPANY_SCRAPER";
/**
 * The company actor this app already runs for lead enrichment. The two earlier
 * defaults could never succeed: `curious_coder/linkedin-company-scraper` needs a
 * LinkedIn cookie, and `apimaestro/linkedin-company-detail` takes an
 * `identifier` array this module never sent (public input schemas, 2026-12-29).
 */
export const COMPANY_ACTOR_FALLBACK = COMPANY_DETAILS_ACTOR_ID;

/**
 * Actors whose input this module knows how to build. An env override naming any
 * other actor is ignored: a paid run with a guessed input cannot succeed.
 */
const COMPANY_ACTOR_INPUT: Record<string, (url: string) => Record<string, unknown>> = {
  [COMPANY_DETAILS_ACTOR_ID]: (url) => ({ companies: [url] }),
};

export function resolveCompanyActor(deps: Pick<ResearchDeps, "actorId">): string {
  const asked = (deps.actorId?.(COMPANY_ACTOR_ENV, COMPANY_ACTOR_FALLBACK) ?? COMPANY_ACTOR_FALLBACK).replace("~", "/");
  if (asked in COMPANY_ACTOR_INPUT) return asked;
  console.warn(`[company-brain] ${COMPANY_ACTOR_ENV} names an actor with no known input; using ${COMPANY_ACTOR_FALLBACK}`);
  return COMPANY_ACTOR_FALLBACK;
}

/** Exactly one company page, by its canonical URL. */
export function buildCompanyActorInput(actor: string, companyUrl: string): Record<string, unknown> {
  return COMPANY_ACTOR_INPUT[actor](normalizeCompanyLinkedInUrl(companyUrl) ?? companyUrl);
}

/** Only linkedin.com/company/<slug> URLs are accepted. */
export function isLinkedInCompanyUrl(url: unknown): boolean {
  const s = asString(url);
  if (!isHttpUrl(s)) return false;
  try {
    const u = new URL(s);
    return /(^|\.)linkedin\.com$/i.test(u.hostname) && /^\/company\/[^/]+/i.test(u.pathname);
  } catch { return false; }
}

function employeeCount(v: unknown): string {
  const n = asString(v);
  if (!n) return "";
  // Accept "51-200", "1,024", 1024 — keep the label as read; never guess a range.
  return n.replace(/\s+/g, " ").trim();
}

/**
 * A place written as an object — `{ city, country }`, `{ parsed: { text } }`,
 * `{ full }` — rendered as the line a person would write.
 */
export function placeText(v: unknown): string {
  if (!v || typeof v !== "object" || Array.isArray(v)) return "";
  const o = v as Record<string, unknown>;
  const parsed = o.parsed as Record<string, unknown> | undefined;
  const direct = asString(parsed?.text ?? o.full ?? o.text ?? o.name ?? o.linkedinText);
  if (direct) return direct;
  return [asString(o.city), asString(o.region ?? o.state), asString(o.countryFull ?? o.country)]
    .filter(Boolean).join(", ");
}

/** `[{ name }]` → `["name"]`; plain strings pass through. */
export function namedList(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  for (const x of v) {
    const t = typeof x === "string"
      ? asString(x)
      : (x && typeof x === "object" ? asString((x as Record<string, unknown>).name ?? (x as Record<string, unknown>).title) : "");
    if (t && !out.includes(t)) out.push(t);
  }
  return out;
}

/** Normalize one Apify LinkedIn-company row → CompanyLinkedInResearch. Pure.
 * Handles the output shapes of the common company actors (automation-lab,
 * curious_coder, apimaestro, …) via alias lookup + container unwrapping. */
export function normalizeCompanyLinkedIn(raw: unknown, sourceUrl: string): CompanyLinkedInResearch {
  const row = stripContactFields(unwrapActorRow(raw));

  const company_name = asString(row.companyName ?? row.company_name ?? row.name ?? row.title);
  // `industries` is `[{ name }]` on the enriched actors; a bare `asString` of
  // that array is "".
  const industry = asString(row.industry ?? row.industryName ?? row.industry_name) ||
    namedList(row.industries).join(", ");
  const company_description = asString(row.description ?? row.about ?? row.companyDescription ?? row.tagline ?? row.overview);
  const website = asString(row.website ?? row.websiteUrl ?? row.companyWebsite ?? row.website_url);
  const specialties = uniq(asStringArray(row.specialties ?? row.specialities ?? row.specialities_list));
  const followers = asString(row.followers ?? row.followerCount ?? row.followersCount ?? row.follower_count);
  const employee_count = employeeCount(
    row.employeeCount ?? row.employeesCount ?? row.employee_count ?? row.employees ?? row.staffCount ?? row.staff_count,
  );
  // The size the company DECLARES. `employeeCount` is LinkedIn members who name
  // it as an employer, which is a different fact (companySize.ts).
  const band = linkedInDeclaredSizeBand(row);
  const company_size = band ? sizeBandLabel(band) : employeeCount(row.employeeCountRange ?? row.companySize ?? row.company_size ?? row.employeeRange ?? row.size);
  // ── LOCATIONS ARE OBJECTS, NOT STRINGS ───────────────────────────────────
  //
  // The catalog documents what these actors send:
  //
  //   locations[{ headquarter, parsed.text, city, country }]
  //
  // and this used to read it with `asStringArray(row.locations)`, which yields
  // NOTHING for an array of objects. Every company researched through
  // onboarding therefore lost its offices and its headquarters silently, while
  // the call reported success — the same class of bug as the founder profile's
  // object-shaped `location`. The lead pipeline already parsed this correctly;
  // `linkedInLocationEntries` is that implementation, shared rather than
  // rewritten.
  const entries = linkedInLocationEntries(row.locations, { acceptStrings: true });

  // The provider's own `headquarter: true` flag decides which office is the
  // headquarters — never position in the array, and never "the first one".
  const flaggedHq = entries.find((e) => e.is_headquarters)?.text ?? "";
  const headquarters = flaggedHq ||
    asString(row.headquarters ?? row.headquarter ?? row.hq ?? row.head_office ?? row.headquartersLocation) ||
    placeText(row.headquarters ?? row.headquarter ?? row.hq ?? row.headquartersLocation);

  // `foundedOn` is an object on the enriched actors ({ year, month, day }).
  const founded = asString(row.founded ?? row.foundedYear ?? row.founded_year) ||
    asString((row.foundedOn as Record<string, unknown> | undefined)?.year) ||
    asString(row.foundedOn);

  // NOTE the absence of `asStringArray(row.locations)`. It used to be the whole
  // implementation, and it stringifies anything: `locations: 42` became the
  // office "42", and `[null, 3, true]` became "3". `linkedInLocationEntries`
  // already reads the legitimate string form, so the loose fallback only ever
  // manufactured places that no provider reported.
  const locations = uniq([
    ...entries.map((e) => e.text),
    asString(row.location) || placeText(row.location),
    headquarters,
  ].filter(Boolean));

  const missing_evidence: string[] = [];
  if (!industry) missing_evidence.push("industry");
  if (!company_description) missing_evidence.push("company description");
  if (!employee_count && !company_size) missing_evidence.push("employee count");
  if (!website) missing_evidence.push("website");

  const signals = [company_name, industry, company_description, website, followers, employee_count || company_size, headquarters]
    .filter(Boolean).length
    + (specialties.length ? 1 : 0) + (locations.length ? 1 : 0);

  return {
    linkedin_url: sourceUrl,
    industry, employee_count, locations, company_description, website, specialties, followers,
    company_name, headquarters, company_size, founded,
    confidence: confidenceFrom(signals, missing_evidence.length),
    missing_evidence,
  };
}

/** Sparse company data (fewer than two usable fields) is a failed enrichment. */
export function isSparseCompanyLinkedIn(r: CompanyLinkedInResearch): boolean {
  const core = [
    r.company_name || r.company_description,
    r.industry,
    r.employee_count || r.company_size,
    r.website,
  ].filter(Boolean).length;
  return core < 2;
}

export interface CompanyLinkedInResult {
  ok: boolean;
  research: CompanyLinkedInResearch | null;
  error?: string;
  skipped?: boolean;
  reason?: string;
  /** Which actor produced the result. */
  actor_used?: string;
}

/**
 * Read a company from its LinkedIn page. Optional: the website is enough. One
 * actor, one company, one run. A failed or sparse read is reported as such;
 * nothing is retried here, because a retry is a second purchase.
 */
export async function enrichCompanyFromLinkedIn(
  input: { companyUrl: string },
  deps: ResearchDeps,
): Promise<CompanyLinkedInResult> {
  if (!input.companyUrl) {
    return { ok: false, research: null, skipped: true, reason: "no_company_linkedin_url" };
  }
  if (!isLinkedInCompanyUrl(input.companyUrl)) {
    return { ok: false, research: null, skipped: true, reason: "invalid_linkedin_company_url" };
  }
  if (!deps.runApifyActor) {
    return { ok: false, research: null, skipped: true, reason: "apify_not_configured" };
  }
  const actor_used = resolveCompanyActor(deps);
  try {
    const items = await deps.runApifyActor(actor_used, buildCompanyActorInput(actor_used, input.companyUrl));
    const first = Array.isArray(items) ? items[0] : null;
    if (!first) return { ok: false, research: null, error: "no_company_returned", actor_used };
    const research = normalizeCompanyLinkedIn(first, input.companyUrl);
    if (isSparseCompanyLinkedIn(research)) return { ok: false, research, error: "sparse_company_data", actor_used };
    return { ok: true, research, actor_used };
  } catch (e) {
    return { ok: false, research: null, error: e instanceof Error ? e.message : String(e), actor_used };
  }
}

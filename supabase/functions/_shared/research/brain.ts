// WHAT THE APPROVED COMPANY BRAIN SAYS about a company that is being researched. Read only, and only what agents are
// served anyway: exclusions, the ideal customer, and a person's approved "not a fit". Nothing here changes the Brain.

import { matchExclusion } from "../brainMemoryModel.ts";
import { atlasView } from "../companyBrainAgentViews.ts";
import type { SharedBrainContext } from "../companyBrainContextLoader.ts";
import { isoCountry } from "../discoveryProviders/vocabulary.ts";
import { exclusionMatches } from "../exclusionPhrase.ts";
import { companyNameKey } from "../missionContract/namedCompanies.ts";
import type { CompanyRecord, Fit, ResearchRequest } from "./contract.ts";
import type { Identity } from "./identity.ts";
import { plainlySame } from "./sites.ts";

export function brainLimits(b: SharedBrainContext | null): ResearchRequest["brain"] {
  const named = b?.exclusions.companies ?? [], site = (x: string) => /^[^\s]+\.[a-z]{2,}$/i.test(x.trim());
  return { fingerprint: b?.fingerprint ?? null, excluded_companies: named.filter((x) => !site(x) && x.trim().length >= 2), excluded_sites: named.filter(site) };
}

export interface FitDetail { fit: Fit; /** What speaks against it, or what is not known. */ because: string[] }
/**
 * For deciding whether more research is worth its price. ATLAS's own qualification stays the one that decides about a lead.
 * "fits" needs every stated requirement to be KNOWN and met. Anything missing is "unknown", never a fit. So is a Brain that
 * states no requirement at all.
 * This is about the company that was FOUND. Whether it is the one that was meant is another question: standing.ts, `provenFit`.
 */
export function fitDetail(b: SharedBrainContext | null, i: { identity: Identity; record: CompanyRecord | null }, now: Date): FitDetail {
  if (!b) return { fit: "unknown", because: ["no_company_brain"] };
  const r = i.record, site = i.identity.site.value, no = (why: string): FitDetail => ({ fit: "does_not_fit", because: [why] });
  for (const f of b.facts) {
    const v = (f.category === "account_fit" ? f.value ?? {} : {}) as { domain?: string; name?: string; fit?: string };
    if (v.fit === "not_a_fit" && ((v.domain && site && plainlySame(site, v.domain)) || (v.name && companyNameKey(v.name) === companyNameKey(i.identity.name)))) return no("a_person_marked_it_not_a_fit");
  }
  if (matchExclusion(b.exclusions, { name: i.identity.name, domain: site, industry: r?.industry ?? null, location: r?.country ? new Intl.DisplayNames(["en"], { type: "region" }).of(r.country) ?? null : null })) return no("excluded_by_the_company_brain");
  const icp = atlasView(b, now), missing: string[] = [];
  const { min, max } = icp.company_size, size = r?.size ?? null;
  if (min !== null || max !== null) {
    if (!size) missing.push("size_not_known");
    else if ((max !== null && size.min > max) || (min !== null && size.max !== null && size.max < min)) return no("size_outside_the_ideal_customer");
    else if ((max !== null && (size.max === null || size.max > max)) || (min !== null && size.min < min)) missing.push("size_only_partly_inside");
  }
  if (icp.geography.length) {
    // Only whole countries are compared. A requirement such as "Ohio" or "Nordics" stays open here, for ATLAS to check.
    const wanted = icp.geography.map((g) => isoCountry(g));
    if (!r?.country) missing.push("country_not_known");
    else if (!wanted.includes(r.country)) { if (wanted.every((c) => c !== null)) return no("country_outside_the_ideal_customer"); missing.push("place_not_compared"); }
  }
  // Industry labels differ from one source to the next, so a label that does not match is a question and not a "no".
  if (icp.industries.length && !(r?.industry && icp.industries.some((x) => exclusionMatches(r.industry, x)))) missing.push(r?.industry ? "industry_label_does_not_match" : "industry_not_known");
  if (min === null && max === null && !icp.geography.length && !icp.industries.length) missing.push("the_company_brain_names_no_requirement");
  return missing.length ? { fit: "unknown", because: missing } : { fit: "fits", because: [] };
}

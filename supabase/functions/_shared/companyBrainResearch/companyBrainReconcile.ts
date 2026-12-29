// TWO SOURCES, ONE COMPANY — what each stored read supports, and where they disagree.
//
//   facts      a value with at least one page that states it, and the quote
//   conflicts  the two sources state different things; a person settles it
//   identity   do both pages describe the same company at all?
//   missing    important things neither source stated
//
// Nothing is averaged, preferred or filled in. A value no page states is not a
// fact: the draft may still suggest it, and the screens label it as a suggestion.
// Pure: works on stored research runs, calls nothing.

import type { CompanyLinkedInResearch, CompanyWebsiteResearch } from "./types.ts";
import { audienceIn, type SourceStatement, type StatementKey } from "./sourceStatements.ts";

export type FactSource = "website" | "linkedin";
export interface FactEvidence { source: FactSource; url: string; quote: string; run_id: string }
export interface ResearchFact {
  id: string;
  /** Where it is stored in the Company Brain; null when it is shown but has no field of its own. */
  path: string | null;
  group: "Company" | "Product" | "Background";
  label: string;
  value: string;
  evidence: FactEvidence[];
}
export interface ResearchConflict {
  id: string;
  path: string | null;
  label: string;
  why: string;
  allow_both: boolean;
  options: { value: string; evidence: FactEvidence }[];
}
export interface IdentityCheck {
  status: "same" | "different" | "unknown";
  website: { name: string; host: string; summary: string } | null;
  linkedin: { name: string; host: string; summary: string } | null;
}
export interface Reconciliation {
  identity: IdentityCheck;
  facts: ResearchFact[];
  conflicts: ResearchConflict[];
  missing: string[];
}

export interface StoredRead<T> { run_id: string; research: T }

const host = (u: string | null | undefined): string => {
  try { return new URL(/^https?:/i.test(u ?? "") ? u! : `https://${u}`).hostname.toLowerCase().replace(/^www\./, ""); } catch { return ""; }
};
const fold = (s: string) => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/&/g, " and ").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const LEGAL = /\b(?:inc|incorporated|ltd|limited|llc|llp|plc|gmbh|corp|corporation|co|company|pvt|private|bv|ab|sas|sa|srl|the|hq)\b/g;
const nameKey = (s: string) => fold(s).replace(LEGAL, " ").replace(/\s+/g, "");
const sameName = (a: string, b: string) => { const x = nameKey(a), y = nameKey(b); return !!x && !!y && (x === y || (Math.min(x.length, y.length) >= 4 && (x.startsWith(y) || y.startsWith(x)))); };
const sameHost = (a: string, b: string) => !!a && !!b && (a === b || a.endsWith(`.${b}`) || b.endsWith(`.${a}`));

/** "Acme | Scheduling for teams" → "Acme"; a title that is all tagline stays as it is. */
export function brandOf(title: string, hostName: string): string {
  const parts = title.split(/\s+[|–—·:-]\s+|\s*\|\s*/).map((s) => s.trim()).filter(Boolean);
  const label = fold(hostName.split(".")[0]).replace(/ /g, "");
  return parts.find((p) => label && fold(p).replace(/ /g, "") === label) ?? parts.find((p) => label && label.startsWith(fold(p).replace(/ /g, "")) && p.length > 2) ?? parts[0] ?? "";
}

const STOP = new Set(["and", "the", "of", "in", "for", "with", "a", "an", "teams", "team", "companies", "company", "businesses", "business", "professionals", "people", "organisations", "organizations", "small", "large", "growing", "modern", "stage", "early", "led"]);
const words = (s: string) => new Set(fold(s).split(" ").filter((w) => w.length > 2 && !STOP.has(w)).map((w) => w.replace(/(?:ies|es|s)$/, "")));
const overlap = (a: string, b: string) => { const x = words(a), y = words(b); if (!x.size || !y.size) return true; for (const w of x) if (y.has(w)) return true; return false; };
/** Two places agree when the more specific one contains the other's town. */
const samePlace = (a: string, b: string) => { const x = fold(a.split(",")[0]), y = fold(b.split(",")[0]); return !!x && !!y && (fold(a).includes(y) || fold(b).includes(x)); };

const asStatement = (v: unknown): SourceStatement | null => {
  const o = v as Partial<SourceStatement> | null;
  return o && typeof o.value === "string" && o.value.trim() && typeof o.quote === "string" && typeof o.url === "string" ? { value: o.value.trim(), quote: o.quote, url: o.url } : null;
};

export function reconcileResearch(input: {
  website: StoredRead<CompanyWebsiteResearch> | null;
  linkedin: StoredRead<CompanyLinkedInResearch> | null;
  /** The person said both pages are theirs, though the addresses differ. */
  confirmed_same?: boolean;
}): Reconciliation {
  const { website, linkedin } = input;
  const w = website?.research ?? null, l = linkedin?.research ?? null;
  const said = (k: StatementKey) => asStatement(w?.statements?.[k]);
  const fromWeb = (s: SourceStatement | null): { value: string; evidence: FactEvidence } | null =>
    s && website ? { value: s.value, evidence: { source: "website", url: s.url, quote: s.quote, run_id: website.run_id } } : null;
  const fromLi = (value: string | undefined, label: string, quote?: string): { value: string; evidence: FactEvidence } | null =>
    value?.trim() && linkedin && l ? { value: value.trim(), evidence: { source: "linkedin", url: l.linkedin_url, quote: quote ?? `${label}: ${value.trim()}`, run_id: linkedin.run_id } } : null;

  const wHost = host(w?.website), lHost = host(l?.website);
  const wName = w ? brandOf(w.company_name ?? "", wHost) : "";
  const lName = l?.company_name ?? "";
  // A shared address settles it. Different addresses are different companies,
  // however alike the names, unless only the ending differs (acme.io / acme.com):
  // asking costs one click, merging two companies costs the whole Brain.
  const label = (h: string) => h.split(".").slice(-2, -1)[0] ?? "";
  const status: IdentityCheck["status"] = !w || !l ? "unknown"
    : input.confirmed_same || sameHost(wHost, lHost) ? "same"
    : wHost && lHost ? (label(wHost) === label(lHost) && nameKey(wName) === nameKey(lName) ? "same" : "different")
    : wName && lName ? (sameName(wName, lName) ? "same" : "different") : "unknown";
  const identity: IdentityCheck = {
    status,
    website: w ? { name: wName || wHost, host: wHost, summary: said("description")?.value ?? w.description ?? "" } : null,
    linkedin: l ? { name: lName, host: lHost, summary: (l.company_description ?? "").slice(0, 200) || l.industry } : null,
  };
  // Two companies are never merged: until the person says which is theirs, only
  // the website they typed is described.
  const useLi = status !== "different";

  const facts: ResearchFact[] = [];
  const conflicts: ResearchConflict[] = [];
  type Side = { value: string; evidence: FactEvidence } | null;
  const add = (f: Omit<ResearchFact, "value" | "evidence">, a: Side, b: Side, o: { same?: (x: string, y: string) => boolean; why?: string; both?: boolean; question?: string } = {}) => {
    const li = useLi ? b : null;
    if (!a && !li) return;
    if (a && li && o.same && !o.same(a.value, li.value)) {
      conflicts.push({ id: f.id, path: f.path, label: o.question ?? f.label, why: o.why ?? "", allow_both: !!o.both, options: [a, li] });
      return;
    }
    facts.push({ ...f, value: (a ?? li)!.value, evidence: [a, li].filter((x): x is NonNullable<Side> => !!x).map((x) => x.evidence) });
  };

  const homeUrl = w?.source_pages?.find((u) => { try { return new URL(u).pathname.replace(/\/+$/, "") === ""; } catch { return false; } }) ?? w?.website ?? "";
  const liServes = l ? audienceIn(l.company_description ?? "") : null;
  const place = (l?.headquarters || (l?.locations?.length === 1 ? l.locations[0] : "")) ?? "";

  add({ id: "name", path: "company.name", group: "Company", label: "Name" },
    wName ? fromWeb({ value: wName, quote: w!.company_name, url: homeUrl }) : null, fromLi(lName, "Name", lName),
    { same: sameName, question: "What is your company called?", why: "Used in every draft your team writes." });
  add({ id: "description", path: "company.description", group: "Company", label: "What you do" },
    fromWeb(said("description")), fromLi(l?.company_description?.slice(0, 400), "About", l?.company_description?.slice(0, 220)));
  add({ id: "serves", path: null, group: "Company", label: "Who you serve" },
    fromWeb(said("serves")), liServes ? fromLi(liServes.value, "About", liServes.quote) : null,
    { same: overlap, both: true, question: "Who do you mainly serve?", why: "This shapes who Agentory looks for, so it matters most." });
  add({ id: "business_model", path: "company.business_model", group: "Company", label: "Business model" }, fromWeb(said("business_model")), null);
  add({ id: "size", path: "company.team_size", group: "Company", label: "Company size" }, null, fromLi(l?.company_size, "Company size"));
  add({ id: "hq", path: "company.location", group: "Company", label: "Headquarters" },
    fromWeb(said("location")), fromLi(place, "Headquarters"),
    { same: samePlace, question: "Where is your headquarters?", why: "Used for time zones and local references in messages." });
  add({ id: "industry", path: null, group: "Company", label: "LinkedIn industry" }, null, fromLi(l?.industry, "Industry"));
  add({ id: "features", path: "positioning.use_cases", group: "Product", label: "What it does" }, fromWeb(said("features")), null);
  add({ id: "pricing", path: "positioning.pricing", group: "Product", label: "Pricing" }, fromWeb(said("pricing")), null);
  add({ id: "integrations", path: null, group: "Product", label: "Works with" }, fromWeb(said("integrations")), null);
  add({ id: "proof", path: "positioning.proof_points", group: "Product", label: "Customer proof" }, fromWeb(said("proof")), null);
  add({ id: "founded", path: "company.founded", group: "Background", label: "Founded" },
    fromWeb(said("founded")), fromLi(l?.founded, "Founded"),
    { same: (a, b) => a === b, question: "When was your company founded?", why: "Your sources give different years." });
  add({ id: "specialties", path: null, group: "Background", label: "Specialties" }, null, fromLi(l?.specialties?.slice(0, 6).join(", "), "Specialties"));

  const has = (id: string) => facts.some((f) => f.id === id) || conflicts.some((c) => c.id === id);
  const missing = ["name", "description", "serves", "business_model", "size", "features"].filter((id) => !has(id));
  return { identity, facts, conflicts, missing };
}

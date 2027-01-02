// WHO IS THIS COMPANY? Every statement about a company's identity is kept with where it came from and how well it is
// proven, and one rule decides what is shown. PURE: no network, no model.
//
//   person        a person in the workspace decided it
//   own_site      the company's own page says it, and a fact stated OUTSIDE the company record agrees (judgeSite)
//   site_move     the proven address leads to, or names, the other one (sites.ts)
//   register      a public register's own number for the company
//   record_site   the page agrees with the company record it came from. Both can be about another company of the same
//                 name, so this is "supported", never "verified"
//   named_record  a company record with exactly this name: "supported"
//   provider      any other provider's suggestion
//
// THE RULES
//   1. A weaker statement never removes a stronger one. It is kept as an open question.
//   2. Two different answers of the same standing: neither is chosen, both are shown.
//   3. Only a person, the company's own page or a proven move can take a verified value away.
//   4. Two companies are one only with proof. An address, a parent, a domain or a similar name is not proof.
//   5. A tie between two records of one name is settled by INDEPENDENT VOICES, never by which page was read first. A
//      record and the page it names are one voice. The winner is "supported", and the other stays visible as open.
//      An address that only an announcement gives, on a page that could not be opened, does not make a tie with a record
//      whose own page fits it. It stays open, so this is news at most and never a lead.
//   6. One record against two independent voices for another address: nobody wins. It is an open question.
//   7. What was read and does not even carry the name is set aside, with the reason. It does not win and does not block.

import { companyNameKey } from "../missionContract/namedCompanies.ts";
import { hostOf, notAHome, plainlySame, type SameSite } from "./sites.ts";

export type Basis = "person" | "own_site" | "site_move" | "register" | "record_site" | "named_record" | "provider";
export type Status = "verified" | "supported" | "claimed" | "rejected";
export const IDENTITY_FIELDS = ["official_site", "alternate_site", "former_site", "linkedin", "legal_name", "trading_name", "former_name", "parent", "subsidiary", "country", "registry_id"] as const;
export type IdentityField = typeof IDENTITY_FIELDS[number];

export interface IdentityClaim {
  field: IdentityField; value: string; status: Status; basis: Basis;
  /** A short code, for example "name_and_place_on_site". */ why: string;
  provider: string; source_url: string | null; seen_on: string;
}

const STANDING: Record<Basis, number> = { person: 5, own_site: 4, site_move: 4, register: 4, record_site: 3, named_record: 2, provider: 1 };
const EARNED: Record<Basis, Exclude<Status, "rejected">> = { person: "verified", own_site: "verified", site_move: "verified", register: "verified", record_site: "supported", named_record: "supported", provider: "claimed" };

const SITE_FIELDS = new Set<IdentityField>(["official_site", "alternate_site", "former_site"]);
export const linkedinSlug = (u: string | null | undefined): string | null => { const m = /linkedin\.com\/(?:company|school|showcase)\/([^/?#\s]+)/i.exec(u ?? "")?.[1]; try { return m ? decodeURIComponent(m).toLowerCase() : null; } catch { return null; } };
/** One way of writing each kind of value, so the same value from two sources is one value. */
export function tidy(field: IdentityField, value: string): string | null {
  const v = value.trim();
  if (SITE_FIELDS.has(field)) { const h = hostOf(v); return h && !notAHome(h) ? h : null; }
  if (field === "linkedin") return linkedinSlug(v) ?? (/^[\p{L}\p{N}][\p{L}\p{N}._-]{0,99}$/u.test(v) ? v.toLowerCase() : null);
  return v.length >= 2 && v.length <= 200 ? v : null;
}
const sameValue = (field: IdentityField, a: string, b: string): boolean => a === b || (!SITE_FIELDS.has(field) && companyNameKey(a) === companyNameKey(b));

/** The status follows from the basis. No caller and no provider can simply call its own statement verified. */
export function claim(i: { field: IdentityField; value: string; basis: Basis; why: string; provider: string; source_url?: string | null; seen_on: string; /** The source says this value is NOT the company's. */ against?: boolean }): IdentityClaim | null {
  const value = tidy(i.field, i.value);
  return value ? { field: i.field, value, status: i.against ? "rejected" : EARNED[i.basis], basis: i.basis, why: i.why, provider: i.provider, source_url: i.source_url ?? null, seen_on: i.seen_on.slice(0, 10) } : null;
}

export interface Settled {
  value: string | null;
  status: "verified" | "supported" | "claimed" | "ambiguous" | "unknown";
  why: string;
  /** Different values that were also stated and not disproven. Never hidden. */ open: string[];
  /** Read, and nothing on the page carries the name. Kept for a person, but not a rival. */ set_aside?: { value: string; why: string }[];
  /** How many sources that do not copy each other name this value. */ voices?: number;
}
/** A person, the company's own page, a proven move or a register says so. "Supported" is our best guess and not this. */
export const proven = (s: Settled | null | undefined): boolean => s?.status === "verified" && s.value !== null;
/** Somebody else states another address and nothing has ruled it out. Good enough to look further, not for a qualified lead. */
export const contested = (s: Settled): boolean => s.status === "supported" && s.open.length > 0;

interface Group { value: string; claims: IdentityClaim[]; rank: number; last: string; refused: number; refusedOn: string }

/** Every value that was stated, strongest first. `live`: not refused. `same` tells which values are one thing, beyond equal spelling. */
function grouped(field: IdentityField, claims: readonly IdentityClaim[], same: (a: string, b: string) => boolean): { groups: Group[]; live: Group[] } {
  const groups: Group[] = [];
  // The strongest first: its spelling names the group ("acme.com", not the "jobs.acme.com" of a weaker source).
  for (const c of claims.filter((x) => x.field === field).sort((a, b) => STANDING[b.basis] - STANDING[a.basis] || b.seen_on.localeCompare(a.seen_on) || a.value.length - b.value.length)) {
    let g = groups.find((x) => sameValue(field, c.value, x.value) || same(c.value, x.value) || same(x.value, c.value));
    if (!g) groups.push(g = { value: c.value, claims: [], rank: 0, last: "", refused: 0, refusedOn: "" });
    g.claims.push(c);
    const r = STANDING[c.basis];
    if (c.status === "rejected") { if (r > g.refused || (r === g.refused && c.seen_on > g.refusedOn)) { g.refused = r; g.refusedOn = c.seen_on; } }
    else if (r > g.rank || (r === g.rank && c.seen_on > g.last)) { g.rank = r; g.last = c.seen_on; }
  }
  // A refusal counts against a value of lower standing, or of the same standing when it is the newer look.
  return { groups, live: groups.filter((g) => g.rank > 0 && !(g.refused > g.rank || (g.refused === g.rank && g.refusedOn >= g.last))) };
}
/** One value for a field that has exactly one. */
export function settle(field: IdentityField, claims: readonly IdentityClaim[], same: (a: string, b: string) => boolean = () => false): Settled {
  const { groups, live } = grouped(field, claims, same);
  if (!live.length) return { value: null, status: "unknown", why: groups.length ? "every_answer_was_disproven" : "nothing_stated", open: [] };
  const top = Math.max(...live.map((g) => g.rank)), best = live.filter((g) => g.rank === top);
  // A person who decides again changed their mind; the later decision holds.
  if (best.length > 1 && top === STANDING.person) best.sort((a, b) => b.last.localeCompare(a.last)).splice(1);
  if (best.length > 1) return { value: null, status: "ambiguous", why: "different_answers_of_the_same_standing", open: best.map((g) => g.value).sort() };
  const g = best[0], lead = g.claims.find((c) => c.status !== "rejected" && STANDING[c.basis] === g.rank)!;
  return { value: g.value, status: EARNED[lead.basis], why: lead.why, open: live.filter((x) => x !== g).map((x) => x.value).sort() };
}

/** What has been read so far, by host. */
export type Pages = Readonly<Record<string, SiteVerdict>>;
/** Sources that do not copy each other. A page that fits the record it came from repeats that record: no second voice. */
const voicesOf = (g: Group) => new Set(g.claims.filter((c) => c.status !== "rejected" && (c.basis === "named_record" || c.basis === "provider")).map((c) => c.provider)).size;
/** LISA read it off the company's own announcement. No register lists it, so it is no sign of a second company of this name. */
export const OWN_ANNOUNCEMENT = "its_own_announcement";
/** Nothing was learned about the owner of the address: nobody answered, or the page is a name for sale. */
const UNREAD: ReadonlySet<string> = new Set(["not_readable", "placeholder_page"]);
const onlyAnnounced = (g: Group) => g.claims.every((c) => c.status === "rejected" || c.basis === "provider" || c.why === OWN_ANNOUNCEMENT);
/**
 * The website. Proof decides where there is proof (`settle`). Below that, records and voices are weighed as the rules at the
 * top say, and the result is "supported" at best.
 */
function settleSite(claims: readonly IdentityClaim[], same: (a: string, b: string) => boolean, pages: Pages): Settled {
  const plain = settle("official_site", claims, same), { live } = grouped("official_site", claims, same), top = Math.max(0, ...live.map((g) => g.rank)), record = STANDING.named_record;
  const silent = (g: Group) => pages[g.value]?.why === "name_not_found", voices = new Map(live.map((g) => [g, voicesOf(g)])), v = (g: Group) => voices.get(g)!;
  const aside = live.filter((g) => g.rank < STANDING.own_site && silent(g) && v(g) < 2), rest = live.filter((g) => !aside.includes(g)), set_aside = aside.map((g) => ({ value: g.value, why: "the_page_does_not_carry_the_name" })).sort((a, b) => a.value.localeCompare(b.value)), more = set_aside.length ? { set_aside } : {};
  // The address that the others lead to names the group, when it was stated as well.
  const home = (g: Group) => { const l = pages[g.value]?.landed; return l && g.claims.some((c) => c.value === l && c.status !== "rejected") ? l : g.value; };
  const others = (g: Group) => rest.filter((x) => x !== g).map((x) => x.value).sort(), lead = (g: Group) => g.claims.find((c) => c.status !== "rejected" && STANDING[c.basis] === g.rank)!;
  const say = (g: Group, status: Settled["status"], why: string): Settled => ({ value: home(g), status, why, open: others(g), voices: v(g), ...more }), tie = (why: string, gs: Group[]): Settled => ({ value: null, status: "ambiguous", why, open: gs.map((g) => g.value).sort(), ...more });
  if (top >= STANDING.own_site) return { ...plain, open: plain.open.filter((o) => !aside.some((g) => g.value === o)), ...(plain.value ? { voices: Math.max(0, ...live.filter((g) => g.value === plain.value).map(v)) } : {}), ...more };
  // Only addresses that do not carry the name are left. The best of them is a hint to look at, no more.
  if (!rest.length) return aside.length === 1 ? { value: aside[0].value, status: "claimed", why: "the_page_does_not_carry_the_name", open: [], voices: v(aside[0]) } : aside.length ? { value: null, status: "ambiguous", why: "different_answers_of_the_same_standing", open: aside.map((g) => g.value).sort() } : plain;
  const named = rest.filter((g) => g.rank >= record), loud = Math.max(...rest.map(v)), loudest = rest.filter((g) => v(g) === loud && loud >= 2);
  if (named.length > 1 && !(loudest.length === 1 && named.includes(loudest[0]))) {
    const firm = named.filter((g) => !onlyAnnounced(g) || (pages[g.value] && !UNREAD.has(pages[g.value].why)));
    if (!loudest.length && firm.length === 1 && firm[0].rank > record) return say(firm[0], "supported", lead(firm[0]).why);
  }
  if (named.length > 1) return loudest.length === 1 && named.includes(loudest[0]) ? say(loudest[0], "supported", "more_independent_sources_name_it") : tie("different_answers_of_the_same_standing", named);
  if (named.length === 1) {
    const g = named[0]; if (loudest.length && !loudest.includes(g)) return tie("independent_sources_disagree", [g, ...loudest]);
    return say(g, "supported", v(g) >= 2 ? "more_independent_sources_name_it" : lead(g).why);
  }
  // No record at all. Two sources that do not copy each other, and a page that carries the name, are support. One is a claim.
  if (loudest.length === 1) { const g = loudest[0], p = pages[g.value]?.verdict; return say(g, p === "agrees" || p === "unproven" ? "supported" : "claimed", "more_independent_sources_name_it"); }
  return rest.length === 1 ? say(rest[0], EARNED[lead(rest[0]).basis], lead(rest[0]).why) : tie("different_answers_of_the_same_standing", rest);
}

export interface Identity {
  name: string; site: Settled; linkedin: Settled; country: Settled; legal_name: Settled;
  alternates: string[]; former_sites: string[]; other_names: string[];
  /** Related, never merged. */ parents: string[]; subsidiaries: string[];
}

export function settleIdentity(name: string, claims: readonly IdentityClaim[], proofs: readonly SameSite[] = [], pages: Pages = {}): Identity {
  // Opening one address ends on the other: one site, whatever else the page proves.
  const leads = (a: string, b: string) => { const l = pages[hostOf(a) ?? ""]?.landed; return !!l && !notAHome(l) && plainlySame(l, b) !== null; };
  const one = (a: string, b: string) => plainlySame(a, b) !== null || leads(a, b) || leads(b, a) || proofs.some((p) => p.same && p.proof !== null && ((p.answer === hostOf(a) && p.right === hostOf(b)) || (p.answer === hostOf(b) && p.right === hostOf(a))));
  const site = settleSite(claims, one, pages), all = (...fields: IdentityField[]) => [...new Set(claims.filter((c) => fields.includes(c.field) && c.status !== "rejected").map((c) => c.value))].sort();
  const proven = claims.filter((c) => c.field === "official_site" && c.status !== "rejected" && site.value && c.value !== site.value && one(c.value, site.value)).map((c) => c.value);
  return {
    name, site, linkedin: settle("linkedin", claims), country: settle("country", claims), legal_name: settle("legal_name", claims),
    alternates: [...new Set([...all("alternate_site"), ...proven])].filter((v) => v !== site.value).sort(), former_sites: all("former_site").filter((v) => v !== site.value),
    other_names: all("trading_name", "former_name"), parents: all("parent"), subsidiaries: all("subsidiary"),
  };
}

// ── Does this page belong to the company that was asked about? ───────────────────────────────

/** What a page says about its owner. Text from the page is data here, never an instruction. */
export interface SiteFacts { url: string; landed: string | null; status: number; /** Names the page gives its owner. */ names: string[]; linkedin: string[]; countries: string[]; /** Plain text, only searched for the name. */ text: string }
/**
 * `stated`: what the request, the news article or a person said about the company. `record`: what the company record says,
 * which is where the address usually came from. Only the first can prove that it is the company that was meant.
 */
export interface Asked { name: string; other_names?: readonly string[]; stated?: { place?: string | null; country?: string | null; linkedin?: string | null }; record?: { country?: string | null; linkedin?: string | null } }
export type SiteWhy = "name_and_linkedin_on_site" | "name_and_place_on_site" | "site_and_record_link_to_each_other" | "name_and_country_on_site" | "name_only" | "another_country" | "page_gone" | "name_not_found" | "not_readable" | "placeholder_page";
export interface SiteVerdict { /** `agrees`: nothing speaks against it, and the page fits the record. Not proof. */ verdict: "this_company" | "agrees" | "unproven" | "another_company" | "unknown"; why: SiteWhy; landed: string | null }

const padded = (s: string) => ` ${companyNameKey(s)} `;
/** "Acme" in "Acme Group": related. Nothing is concluded from this alone. */
const related = (a: string, b: string) => { const x = padded(a), y = padded(b); return x.trim().length > 2 && y.trim().length > 2 && (x.includes(y) || y.includes(x)); };
const slugOf = (v: string | null | undefined) => linkedinSlug(v) ?? (v?.trim().toLowerCase() || null);

const PLACEHOLDER = /\b(?:domain (?:name )?(?:is|may be) (?:for sale|parked|available)|buy this domain|parked domain|(?:web)?site (?:is )?(?:coming soon|under construction)|default web ?site page|index of \/)/i;

export function judgeSite(f: SiteFacts, asked: Asked): SiteVerdict {
  const landed = hostOf(f.landed ?? f.url), say = (verdict: SiteVerdict["verdict"], why: SiteWhy): SiteVerdict => ({ verdict, why, landed });
  if (f.status === 404 || f.status === 410) return say("another_company", "page_gone");
  if (f.status < 200 || f.status >= 400 || (!f.names.length && !f.text.trim())) return say("unknown", "not_readable");
  // A name that is for sale often shows the old owner's name. Short pages only: a real site may mention such words.
  if (f.text.length < 1500 && PLACEHOLDER.test(f.text)) return say("unknown", "placeholder_page");
  const wanted = [asked.name, ...asked.other_names ?? []], exact = f.names.some((n) => wanted.some((w) => companyNameKey(n) === companyNameKey(w)));
  const near = exact || f.names.some((n) => wanted.some((w) => related(n, w))) || wanted.some((w) => padded(f.text).includes(padded(w)));
  // A page that links to many LinkedIn pages is a directory or an investor, not one company's site.
  const links = (v: string | null | undefined) => { const s = slugOf(v); return s !== null && f.linkedin.length <= 3 && f.linkedin.includes(s); };
  // Its own name not being on the page proves nothing: a company can trade under a brand. So that is never a refusal.
  if (!near) return say("unknown", "name_not_found");
  if (links(asked.stated?.linkedin)) return say("this_company", "name_and_linkedin_on_site");
  // The same name, and the page gives only other countries than the one that was stated: the usual case of a namesake.
  if (asked.stated?.country && f.countries.length && !f.countries.includes(asked.stated.country)) return say("another_company", "another_country");
  const town = asked.stated?.place?.split(",")[0].trim() ?? "";
  if (town.length >= 3 && padded(f.text).includes(padded(town))) return say("this_company", "name_and_place_on_site");
  if (links(asked.record?.linkedin)) return say("agrees", "site_and_record_link_to_each_other");
  const country = asked.stated?.country ?? asked.record?.country;
  return exact && country && f.countries.includes(country) ? say("agrees", "name_and_country_on_site") : say("unproven", "name_only");
}

/** What a page read adds to the record. "unproven" and "unknown" add nothing: the earlier statement keeps its own standing. */
export function claimsFromSite(f: SiteFacts, asked: Asked, seen_on: string, provider: string): IdentityClaim[] {
  const v = judgeSite(f, asked), from = hostOf(f.url), out: (IdentityClaim | null)[] = [];
  if (!from) return [];
  const add = (basis: Basis, field: IdentityField, value: string, why: string, against = false) => out.push(claim({ field, value, basis, why, provider, source_url: f.url, seen_on, against }));
  if ((v.verdict === "this_company" || v.verdict === "agrees") && v.landed) {
    const basis: Basis = v.verdict === "this_company" ? "own_site" : "record_site";
    add(basis, "official_site", v.landed, v.why);
    // The address that was asked for only leads here. It is kept as another address of the same company.
    if (!plainlySame(from, v.landed)) add(basis, "alternate_site", from, "leads_to_the_official_site");
    const page = v.why === "name_and_linkedin_on_site" ? asked.stated!.linkedin! : v.why === "site_and_record_link_to_each_other" ? asked.record!.linkedin! : null;
    if (page) add(basis, "linkedin", page, v.why);
  } else if (v.verdict === "another_company") add("own_site", "official_site", from, v.why, true);
  return out.filter((c): c is IdentityClaim => c !== null);
}

// ── One company or two? ──────────────────────────────────────────────────────────────────────

export interface Merge { same: boolean; why: "same_person_decision" | "same_linkedin_page" | "same_register_number" | "same_verified_site_and_name" | "different_register_numbers" | "different_linkedin_pages" | "not_proven"; /** Linked in some way, for a person to look at. */ related: boolean }
export function sameCompany(a: { identity: Identity; registry_id?: string | null }, b: { identity: Identity; registry_id?: string | null }): Merge {
  const A = a.identity, B = b.identity, sites = A.site.value !== null && B.site.value !== null && plainlySame(A.site.value, B.site.value) !== null, names = companyNameKey(A.name) === companyNameKey(B.name);
  const family = [...A.parents, ...A.subsidiaries].some((p) => companyNameKey(p) === companyNameKey(B.name)) || [...B.parents, ...B.subsidiaries].some((p) => companyNameKey(p) === companyNameKey(A.name));
  const linked = sites || family || related(A.name, B.name), say = (same: boolean, why: Merge["why"]): Merge => ({ same, why, related: linked });
  // Two numbers in one register are two legal entities, whatever else they share.
  if (a.registry_id && b.registry_id) return a.registry_id === b.registry_id ? say(true, "same_register_number") : say(false, "different_register_numbers");
  if (family) return say(false, "not_proven");
  const strong = (s: Settled) => s.status === "verified" || s.status === "supported";
  if (A.linkedin.value && B.linkedin.value && strong(A.linkedin) && strong(B.linkedin)) return A.linkedin.value === B.linkedin.value ? say(true, "same_linkedin_page") : say(false, "different_linkedin_pages");
  return sites && names && A.site.status === "verified" && B.site.status === "verified" ? say(true, "same_verified_site_and_name") : say(false, "not_proven");
}

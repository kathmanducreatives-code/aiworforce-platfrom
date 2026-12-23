// SYNTHETIC DISCOVERY FIXTURES (D1/D2 offline acceptance, 2026-12-23).
//
// ⚠ NOTHING HERE IS REAL-WORLD EVIDENCE. Every company, page, domain and number is invented for
// offline tests. Domains use the reserved `.example` TLD, every record carries `_synthetic: true`,
// and no test may present a result built from these as verified. They exist so the engine can be
// exercised end to end before any paid provider call.
//
// SHAPES, NOT CONTENT, COME FROM RECORDINGS:
//   * company records copy the field layout of a real harvestapi/linkedin-company row recorded on
//     Brain TEST (tests/fixtures/lead-v2/size-semantics-replay-2026-09-24/canary_companies.json):
//     id, name, linkedinUrl, website, description, employeeCount, employeeCountRange{start,end},
//     industries[{id,name}], locations[{parsed{text,countryFull}, headquarter}], companyType, foundedOn{year};
//   * prices are the recorded receipt (tests/fixtures/apify-runs/recorded-receipts.json
//     `company_record_one`): $0.004 per company + $0.00005 per start.
//   * REFUSALS below are REPRESENTATIVE of Apify's documented error envelope
//     (`{"error":{"type","message"}}`); the exact type strings Apify returns for each condition
//     are NOT recorded here and must be confirmed in the live acceptance (D1_APIFY_LIVE_ACCEPTANCE_PLAN.md).

export const SYNTHETIC = true as const;

/** Recorded harvestapi/linkedin-company prices (receipt `company_record_one`). */
export const RECORD_PRICING = { "apify-actor-start": 0.00005, "apify-default-dataset-item": 0.004 } as const;

export type CompanyRecord = Record<string, unknown> & { _synthetic: true; name: string; linkedinUrl: string };

export interface RecordSpec {
  slug: string;
  name: string;
  site?: string | null;
  band?: [number, number] | null;
  members?: number | null;
  industry?: string | null;
  hq?: { text: string; country: string } | null;
  /** A second, non-HQ location (a plant). */
  plant?: { text: string; country: string } | null;
  founded?: number | null;
  type?: string;
}

/** One company record in the recorded layout. `null` fields are ABSENT, as the actor omits them. */
export function companyRecord(c: RecordSpec): CompanyRecord {
  const locations = [
    ...(c.hq ? [{ parsed: { text: c.hq.text, countryFull: c.hq.country }, headquarter: true }] : []),
    ...(c.plant ? [{ parsed: { text: c.plant.text, countryFull: c.plant.country }, headquarter: false }] : []),
  ];
  return {
    _synthetic: true,
    id: `syn-${c.slug}`,
    name: c.name,
    linkedinUrl: `https://www.linkedin.com/company/${c.slug}`,
    ...(c.site === null ? {} : { website: `https://${c.site ?? `${c.slug}.example`}` }),
    description: `${c.name} (synthetic test company).`,
    ...(c.members === null ? {} : { employeeCount: c.members ?? ((c.band ?? [51, 200])[0] + 40) }),
    ...(c.band === null ? {} : { employeeCountRange: { start: (c.band ?? [51, 200])[0], end: (c.band ?? [51, 200])[1] } }),
    ...(c.industry === null ? {} : { industries: [{ id: "syn", name: c.industry ?? "Plastics Manufacturing" }] }),
    ...(locations.length ? { locations } : {}),
    companyType: c.type ?? "Privately Held",
    ...(c.founded === null ? {} : { foundedOn: { year: c.founded ?? 1987 } }),
  };
}

const US_HQ = { text: "Columbus, OH, United States", country: "United States of America" };

// ── The AmericanMaid world: one name, every identity case the lookup must handle ─────────────
export const AMERICANMAID = {
  /** The one company with that name: 51–200, US HQ, manufacturing, its own site. */
  exact: companyRecord({ slug: "synthetic-americanmaid-plastics", name: "AmericanMaid Plastics", site: "americanmaid-plastics.example",
    band: [51, 200], members: 140, industry: "Plastics Manufacturing", hq: US_HQ, plant: { text: "Fort Scott, KS, United States", country: "United States of America" } }),
  /** The same company in another legal form: one identity key. */
  legalForm: companyRecord({ slug: "synthetic-americanmaid-plastics", name: "AmericanMaid Plastics, Inc.", site: "americanmaid-plastics.example",
    band: [51, 200], members: 140, industry: "Plastics Manufacturing", hq: US_HQ }),
  /** A DIFFERENT company with the same name (another page): makes the name ambiguous. */
  twin: companyRecord({ slug: "synthetic-americanmaid-plastics-ltd", name: "AmericanMaid Plastics Ltd", site: "americanmaid-ltd.example",
    band: [11, 50], industry: "Plastics Manufacturing", hq: { text: "Toronto, ON, Canada", country: "Canada" } }),
  /** A similar but different name: never the company. */
  similar: companyRecord({ slug: "synthetic-americanmaid-plastics-group", name: "AmericanMaid Plastics Group", site: "americanmaid-group.example", hq: US_HQ }),
  /** The company, but the record declares no size band and no HQ (missing data). */
  noSize: companyRecord({ slug: "synthetic-americanmaid-plastics", name: "AmericanMaid Plastics", site: "americanmaid-plastics.example",
    band: null, members: 140, industry: "Plastics Manufacturing", hq: null }),
  /** The company, far above a 10–200 rule. */
  large: companyRecord({ slug: "synthetic-americanmaid-plastics", name: "AmericanMaid Plastics", site: "americanmaid-plastics.example",
    band: [1001, 5000], members: 2300, industry: "Plastics Manufacturing", hq: US_HQ }),
} as const;

// ── Representative Apify refusals (start answered with a definite 4xx; nothing is created) ─────
// The message strings deliberately contain things that must NEVER reach a user or a log:
// a token, a URL query with a token, and an email. The safe reason must keep the type and the
// sense of the message and drop those.
export interface RefusalCase { id: string; status: number; type: string; message: string; meaning: string }
export const APIFY_REFUSALS: readonly RefusalCase[] = [
  { id: "not_rented", status: 403, type: "actor-is-not-rented", message: "You must rent this Actor before you can run it. Visit https://console.apify.com/actors/x?token=apify_api_SyntheticToken1234567890abcdef to rent it.",
    meaning: "the account has not rented or subscribed to the actor" },
  { id: "usage_limit", status: 402, type: "not-enough-usage-to-run-paid-actor", message: "Monthly usage limit reached for user owner@example.com. Increase your limit to run paid actors.",
    meaning: "the account's monthly spending limit or prepaid usage is exhausted" },
  { id: "bad_token", status: 401, type: "user-or-token-not-found", message: "User was not found or authentication token is not valid (token apify_api_AnotherSynthetic0987654321zyxw).",
    meaning: "the stored key is invalid, revoked or for another account" },
  { id: "forbidden", status: 403, type: "insufficient-permissions", message: "Your token does not have permission to run this Actor. Authorization: Bearer apify_api_ScopedSynthetic000011112222",
    meaning: "a scoped token without permission to run actors" },
  { id: "build_gone", status: 404, type: "record-not-found", message: "Build 0.0.46 of actor harvestapi~linkedin-company was not found.",
    meaning: "the pinned reviewed build no longer exists" },
  { id: "bad_input", status: 400, type: "invalid-input", message: "Input is not valid: Field input.searches must be array",
    meaning: "the actor rejected the input schema" },
];
/** Strings no safe reason may ever contain. */
export const SECRET_MARKERS = ["apify_api_", "owner@example.com", "token=apify", "Bearer apify"] as const;

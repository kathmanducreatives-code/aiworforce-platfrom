// SYNTHETIC BROAD-DISCOVERY DATASETS (ATLAS pre-billing acceptance, 2026-12-23) — version below.
//
// ⚠ NOTHING HERE WAS DISCOVERED LIVE. Every company is invented (`syn-` LinkedIn slugs, `.example`
// domains, `_synthetic: true`). The datasets exist so the real handler, normaliser, ledger and HTTP
// transport can be driven at 10 / 100 / 1,000 companies before any paid call.
//
// SHAPES COME FROM RECORDINGS, CONTENT DOES NOT:
//   * search rows: harvestapi/linkedin-company-search SHORT mode as normalised by
//     hiringActorNormalizers.normalizeLinkedInCompanyCandidate (id, name, linkedinUrl, website,
//     industry, location.linkedinText). Short-mode rows carry NO size band (recorded run 4250f181,
//     108 of 108 rows), so every candidate's size must come from the company record.
//   * records: the recorded harvestapi/linkedin-company layout (apifyCompanies.companyRecord).
//   * prices: recorded receipts (tests/fixtures/apify-runs/recorded-receipts.json): search $0.001
//     start + $0.002 per short-mode company; record $0.00005 start + $0.004 per company.
//     These are the FIXTURE prices; they match the catalogue card read 2026-11-20 but are NOT a
//     verified current Apify price list.
import { companyRecord, type CompanyRecord } from "./apifyCompanies.ts";

export const BROAD_FIXTURE_VERSION = "broad-discovery-synthetic-v1" as const;
export const SEARCH_PRICING = { "apify-actor-start": 0.001, "apify-default-dataset-item": 0.002 } as const;

/** What a synthetic company IS (the ground truth the tests check the engine against). */
export type Kind =
  | "valid"            // US HQ, B2B manufacturing/distribution, 10–200, own domain
  | "wrong_country"    // Canada HQ
  | "wrong_industry"   // software, not manufacturing/distribution
  | "too_large"        // 1001–5000
  | "too_small"        // 2–10
  | "no_size"          // record declares no size band
  | "no_domain"        // no website at all (valid otherwise)
  | "incomplete"       // no HQ, no industry on the record
  | "conflict"         // search row says manufacturing in the US; the record says Canada, 501–1000
  | "excluded_retail"  // consumer retail (an explicit exclusion)
  | "excluded_staffing"// recruitment agency (an explicit exclusion)
  | "excluded_crypto"  // cryptocurrency (an explicit exclusion)
  | "same_name"        // a DIFFERENT company that shares a valid company's name (other page, other city)
  | "legal_variant";   // the SAME company as a valid one, listed again under its legal name (same page)

/** The mix per block of 20 (deterministic): 8 valid, 12 cases the engine must not count as valid. */
const BLOCK: Kind[] = [
  "valid", "valid", "wrong_country", "valid", "wrong_industry", "too_large", "valid", "no_size",
  "valid", "excluded_retail", "no_domain", "valid", "conflict", "excluded_staffing", "valid", "incomplete",
  "same_name", "excluded_crypto", "too_small", "legal_variant",
];
/** Kinds that should end ELIGIBLE (or better) on proven evidence: valid ones and a valid one without a site. */
export const SHOULD_BE_ELIGIBLE = new Set<Kind>(["valid", "no_domain"]);

export interface SyntheticCompany {
  i: number; kind: Kind; slug: string; name: string;
  /** The company-search row (short mode). */
  row: Record<string, unknown>;
  /** The company record (null: the record actor returns nothing for this page). */
  record: CompanyRecord | null;
}

const US = (city: string) => ({ text: `${city}, United States`, country: "United States of America" });
const CA = { text: "Toronto, ON, Canada", country: "Canada" };
const CITIES = ["Dayton, OH", "Tulsa, OK", "Fresno, CA", "Reno, NV", "Akron, OH", "Boise, ID", "Omaha, NE", "Macon, GA"];
const MAKES = ["Fastener", "Valve", "Gear", "Pallet", "Bearing", "Hose", "Mold", "Spring", "Fixture", "Bracket"];
const pad = (n: number) => String(n).padStart(4, "0");

/** One company of the universe, by index. Deterministic: the same index is always the same company. */
export function syntheticCompany(i: number): SyntheticCompany {
  const kind = BLOCK[i % BLOCK.length];
  const city = CITIES[i % CITIES.length];
  const make = MAKES[i % MAKES.length];
  let slug = `syn-co-${pad(i)}`;
  let name = `Synthetic ${make} Works ${pad(i)}`;
  let industry = i % 2 ? "Industrial Machinery Manufacturing" : "Wholesale Distribution";
  let band: [number, number] | null = i % 3 ? [51, 200] : [11, 50];
  let hq: { text: string; country: string } | null = US(city);
  let site: string | null | undefined = `${slug}.example`;
  let rowIndustry = industry, rowCity = `${city}, United States`;
  switch (kind) {
    case "wrong_country": hq = CA; rowCity = "Toronto, Ontario, Canada"; break;
    case "wrong_industry": industry = rowIndustry = "Software Development"; break;
    case "too_large": band = [1001, 5000]; break;
    case "too_small": band = [2, 10]; break;
    case "no_size": band = null; break;
    case "no_domain": site = null; break;
    case "incomplete": hq = null; break;
    case "conflict": hq = CA; band = [501, 1000]; break; // the ROW still says US manufacturing
    case "excluded_retail": industry = rowIndustry = "Retail"; name = `Synthetic Home Goods Store ${pad(i)}`; break;
    case "excluded_staffing": industry = rowIndustry = "Staffing and Recruiting"; name = `Synthetic Talent Recruiters ${pad(i)}`; break;
    case "excluded_crypto": industry = rowIndustry = "Blockchain Services"; name = `Synthetic Crypto Exchange ${pad(i)}`; break;
    case "same_name": {
      // Shares the name of the valid company 3 places earlier, but is a different company.
      const twin = syntheticCompany(i - 3);
      name = twin.name; slug = `${twin.slug}-tx`; site = `${slug}.example`; hq = US("Austin, TX"); rowCity = "Austin, Texas, United States"; break;
    }
    case "legal_variant": {
      // The same company as the valid one 1 place earlier, listed again under its legal name: SAME page.
      const same = syntheticCompany(i - 8);
      return { i, kind, slug: same.slug, name: `${same.name}, LLC`, row: { ...same.row, id: `syn-row-${pad(i)}`, name: `${same.name}, LLC` }, record: same.record };
    }
  }
  const row = { _synthetic: true, id: `syn-row-${pad(i)}`, name, linkedinUrl: `https://www.linkedin.com/company/${slug}`,
    ...(site ? { website: `https://${site}` } : {}), industry: rowIndustry, location: { linkedinText: rowCity } };
  const record = kind === "incomplete"
    ? companyRecord({ slug, name, site, band, hq: null, industry: null })
    : companyRecord({ slug, name, site, band, hq, industry, members: band ? band[0] + 5 : null });
  return { i, kind, slug, name, row, record };
}

/** The first `n` companies (n = 10, 100, 1000 …). */
export const universe = (n: number): SyntheticCompany[] => Array.from({ length: n }, (_, i) => syntheticCompany(i));

/** Ground-truth counts for a universe: what the engine SHOULD find. */
export function truth(u: readonly SyntheticCompany[]) {
  const by: Partial<Record<Kind, number>> = {};
  for (const c of u) by[c.kind] = (by[c.kind] ?? 0) + 1;
  const distinctPages = new Set(u.map((c) => c.slug)).size;
  const eligible = new Set(u.filter((c) => SHOULD_BE_ELIGIBLE.has(c.kind)).map((c) => c.slug)).size;
  return { rows: u.length, distinctPages, eligible, byKind: by };
}

/**
 * How the fake company-search actor answers: the run returns up to `maxItems` rows, assembled
 * from pages of `pageSize` that OVERLAP by `overlap` rows (the actor's own pagination repeats
 * rows across pages), optionally with an empty page. The rows are the universe in order —
 * the LinkedIn filters are noisy, so off-ICP companies come back too (as they do live).
 */
export function searchDataset(u: readonly SyntheticCompany[], maxItems: number, o: { pageSize?: number; overlap?: number; emptyPageAt?: number | null } = {}) {
  const pageSize = o.pageSize ?? 25, overlap = o.overlap ?? 2;
  const out: Record<string, unknown>[] = [];
  let start = 0, page = 0;
  while (out.length < maxItems && start < u.length) {
    if (o.emptyPageAt === page) { page++; continue; }
    const rows = u.slice(start, start + pageSize).map((c) => c.row);
    for (const r of rows) { if (out.length >= maxItems) break; out.push(r); }
    start += pageSize - overlap;
    page++;
  }
  return out;
}

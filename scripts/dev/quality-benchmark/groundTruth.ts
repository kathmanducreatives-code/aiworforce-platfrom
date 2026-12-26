// LISA QUALITY BENCHMARK · GROUND TRUTH (reviewed by hand, 2026-12-26).
//
// Labels were made from the STORED text of each record (title, description, source URL). No page was
// fetched. `size` for well-known companies is the reviewer's general knowledge, NOT provider evidence:
//   over           clearly outside Northwind's 10–200 employees (or stated by the text itself)
//   probably_over  likely outside; unconfirmed
//   unknown        nothing says it is outside: worth one cheap company check
// "useful" = right company + the source supports the claim + an openable original source + size `unknown`.
// It means "worth checking", never "qualified": no company here was verified by a provider.

export type Size = "over" | "probably_over" | "unknown" | "n/a";
export interface SignalLabel {
  id: string;
  /** The company the source is really about; null = the source names no single prospect. */
  company: string | null;
  nameOk: boolean;
  /** Does the stored source support the stored claim? */
  evidence: "supported" | "weak" | "wrong";
  size: Size;
  /** The source page is on the company's own website: its address was available for free. */
  ownSite: string | null;
  duplicateOf?: string;
  note: string;
}
const L = (id: string, company: string | null, nameOk: boolean, evidence: SignalLabel["evidence"], size: Size, ownSite: string | null, note: string, duplicateOf?: string): SignalLabel =>
  ({ id, company, nameOk, evidence, size, ownSite, note, ...(duplicateOf ? { duplicateOf } : {}) });

export const SIGNAL_LABELS: SignalLabel[] = [
  L("f6c050c3", "Daimler Truck North America", true, "supported", "over", null, "stored under its abbreviation, DTNA"),
  L("9d00e4bd", "Oobotic", true, "supported", "unknown", null, "headline only; Melbourne is not resolved to a state"),
  L("e19eae74", "Bayer", true, "supported", "over", null, "governor's release; same project as 4075d99c", "4075d99c"),
  L("4075d99c", "Bayer", true, "supported", "over", "bayer.com", "the company's own release"),
  L("6d73c3c9", "Johnson & Johnson", true, "supported", "over", "jnj.com", "own release stored as independent news"),
  L("5b8407ca", "King Technology", false, "weak", "unknown", null, "name lost: stored as \"Technology\"; monthly roundup, date is the month's first day"),
  L("f4f6e26a", "Fastenal", false, "supported", "over", "fastenal.com", "stored as \"Slated\""),
  L("e5b8f280", "Continental", true, "supported", "over", null, "a warehouse"),
  L("5d0426ea", "Framery", true, "supported", "probably_over", "framery.com", "own release; Finnish company, first US factory"),
  L("81a2bf22", null, false, "weak", "n/a", null, "stored as \"Trump Administration\"; the prospects are grant recipients in the body"),
  L("f500702f", "Toyota", true, "weak", "over", null, "monthly roundup; date is the month's first day"),
  L("60f102fd", "Jabil", true, "supported", "over", null, "state announcement"),
  L("ca0fffb4", "Future Form", true, "supported", "unknown", null, "company release on a newspaper site; warehouse space"),
  L("f2ddd1b8", "stow Group", false, "supported", "probably_over", null, "stored as \"Group\""),
  L("300bc7b0", null, false, "wrong", "n/a", null, "stored as \"Energy\"; the text is about Pirelli and others"),
  L("80841c7b", "Myer Industries", true, "supported", "unknown", null, "$2.3M, 24 jobs"),
  L("18bdd624", "Mayville Engineering", true, "weak", "over", null, "the snippet calls it Belgium-based: the text conflicts with the company"),
  L("34855bc3", "PG Technologies", true, "weak", "unknown", null, "the source is an opaque Google redirect; the original was never identified"),
  L("457b3bb2", "Lockheed Martin", true, "supported", "over", "lockheedmartin.com", "own release"),
  L("876edb95", "Fuyao Glass", true, "wrong", "over", null, "a line in a reference list, dated March 2025, Illinois; stored in Alabama"),
  L("9e615de4", "Eaton", true, "wrong", "over", null, "a line in a reference list, Arkansas; stored in Ohio"),
  L("b18a47c2", "Johnson & Johnson", true, "supported", "over", "jnj.com", "own release, page read; the only stored website"),
  L("73749b8c", "Brunk Industries", true, "supported", "unknown", null, "$31.7M, 64 jobs; page read"),
  L("fbe1521b", "AmericanMaid Plastics", true, "supported", "unknown", null, "about 200 jobs; page read"),
  L("cb3b3ca2", "Gould Industries", true, "weak", "over", null, "Facebook video; the text states over 400 workers already on site"),
];
export const isUseful = (l: SignalLabel) => l.nameOk && l.evidence === "supported" && l.size === "unknown" && !l.duplicateOf;

/** Every distinct search hit: which companies a correct reader may report from it, and whether it must. */
export interface HitLabel { match: RegExp; names: string[]; required: boolean; size: Size }
const H = (match: RegExp, names: string[], required: boolean, size: Size): HitLabel => ({ match, names, required, size });
/** Matched against "title | url"; first match wins; no match = the hit names no company to report. */
export const HIT_LABELS: HitLabel[] = [
  H(/^DTNA to open/, ["DTNA", "Daimler Truck North America"], true, "over"),
  H(/Martin Wheel Opens/, ["Kenda's Martin Wheel", "Martin Wheel", "Kenda"], true, "unknown"),
  H(/^Oobotic/, ["Oobotic"], true, "unknown"),
  H(/new-us-factories-announced-in-july/, ["Toyota"], false, "over"),
  H(/^STOW CELEBRATES|^stow Group/, ["stow Group", "stow", "STOW"], true, "probably_over"),
  H(/John Deere (Announces|to Open)/, ["John Deere"], true, "over"),
  H(/^Austin Powder/, ["Austin Powder"], false, "probably_over"),
  H(/^Mayville/, ["Mayville Engineering", "Mayville Engineering Company"], true, "over"),
  H(/FeedMore WNY/, ["FeedMore WNY"], false, "n/a"),
  H(/^Nestl. USA/, ["Nestlé USA"], true, "over"),
  H(/^La-Z-Boy/, ["La-Z-Boy"], true, "over"),
  H(/^East Penn/, ["East Penn Manufacturing"], true, "over"),
  H(/^Johnson & Johnson/, ["Johnson & Johnson"], true, "over"),
  H(/usda\.gov/, ["AdvanSix"], false, "n/a"),
  H(/^nVent/, ["nVent"], true, "over"),
  H(/^Jabil/, ["Jabil", "Jabil and Siemens"], true, "over"),
  H(/Samsung Biologics/, ["Samsung Biologics"], false, "over"),
  H(/^Bayer/i, ["Bayer"], true, "over"),
  H(/new-us-factories-unveiled-in-september/, ["Pirelli", "King Technology"], false, "over"),
  H(/^Future Form/, ["Future Form"], true, "unknown"),
  H(/Framery/, ["Framery"], true, "probably_over"),
  H(/imts\.com.*2414/, ["Myer Industries"], true, "unknown"),
  H(/^NVIDIA/, ["NVIDIA"], false, "over"),
  H(/^Fastenal/, ["Fastenal"], true, "over"),
  H(/^Wagner Logistics/, ["Wagner Logistics"], true, "probably_over"),
  H(/^Continental breaks/, ["Continental", "Continental Tire"], true, "over"),
  H(/Armstrong County/, ["Brunk Industries"], true, "unknown"),
  H(/^AmericanMaid/, ["AmericanMaid", "AmericanMaid Plastics", "AmericanMaid housewares"], true, "unknown"),
  H(/^Autocam Medical/, ["Autocam Medical"], true, "probably_over"),
  H(/^GlobalFoundries/, ["GlobalFoundries"], true, "over"),
  H(/^Westerman/, ["Westerman"], true, "unknown"),
  H(/Gould Industries/, ["Gould Industries"], true, "over"),
  H(/^Kubota/, ["Kubota Manufacturing of America", "Kubota"], false, "over"),
  H(/^Lockheed Martin/, ["Lockheed Martin"], true, "over"),
  H(/^Applied Atomics/, ["Applied Atomics"], true, "unknown"),
  H(/Greenfield Products/, ["Greenfield Products"], true, "unknown"),
  H(/^New-Indy/, ["New-Indy"], true, "probably_over"),
  H(/^Honda/, ["Honda"], true, "over"),
  H(/^Audi/, ["Audi"], true, "over"),
  H(/^Siemens Invests/, ["Siemens"], true, "over"),
  H(/^PG Technologies/, ["PG Technologies"], true, "unknown"),
];
export const labelFor = (title: string, url: string) => HIT_LABELS.find((l) => l.match.test(`${title} | ${url}`) || l.match.test(url)) ?? null;

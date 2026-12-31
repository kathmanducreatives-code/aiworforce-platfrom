// THE AUTOMATED EVALUATION MODE: the paired test measured against reference data that AI researched and a script checked,
// instead of two people's truth sheets. It is a separate mode with its own name, file and flag. It never fills in, signs
// or replaces a truth sheet, and paired.ts --truth keeps every rule it had.
//
//   automated.ts --task=out/companies.json [--part=first]     prints the task file for scripts/reference-data/reference.ts
//   automated.ts --check=reference.json --companies=out/companies.json [--part=first]    may the test be measured against it?
//                [--score=out/results.json --websites=out/websites.json]                  the score, with this label on it
//
// The paid test reads the same file: run.ts --live=first --automated=reference.json.

import { gates, LABEL, type Reference, show, type Task } from "../../reference-data/reference.ts";
import type { SameSite } from "../../reference-data/sameSite.ts";
import { AGREEMENT, checkCompanies, type Company, COVERAGE, type Customer, customerOf, FIRST_PART, label, NOT_A_FIT, type Results, score, showScore, SIZES, type Truth, unchecked, UNCHECKED } from "./paired.ts";

export const BENCHMARK = "alexandria-paired", MODE = "AUTOMATED EVALUATION: measured against AI-researched reference data, not against human-reviewed ground truth.";
/** The tools under test, and the companies whose data they sell. None of them may supply its own reference. */
export const UNDER_TEST = ["firecrawl.dev", "apify.com", "leadocean.io", "companyenrich.com", "predictleads.com", "hirebase.org", "theirstack.com"];
export const THRESHOLDS = { coverage: COVERAGE, agreement: AGREEMENT, first: FIRST_PART, not_a_fit: NOT_A_FIT };

export function taskFor(cs: readonly Company[], customer: Customer, which: Readonly<Record<string, { which: string; also?: string[] }>>): Task {
  return { benchmark: BENCHMARK, customer, refused_hosts: UNDER_TEST, thresholds: THRESHOLDS,
    entities: cs.map((c) => ({ id: c.id, name: c.name.trim(), which: which[c.name]?.which ?? `A company in ${c.industry.replace(/_/g, " ")}.`, ...(which[c.name]?.also ? { also: which[c.name].also } : {}) })) };
}

/** May this reference stand in for the truth in the automated mode? Counted again here: what the file says about itself is not enough. */
export function checkAutomated(cs: readonly Company[], ref: Reference, customer: Customer, testOn?: string): { problems: string[]; truth: Truth[] } {
  const problems: string[] = [], bad = (p: string) => void problems.push(p);
  if (ref?.kind !== "automated_reference" || ref.human_reviewed !== false || ref.label !== LABEL) return { problems: ["that is not an automated reference with its label"], truth: [] };
  if (ref.benchmark !== BENCHMARK) bad("made for another benchmark");
  if (JSON.stringify([ref.customer.country, ref.customer.min, ref.customer.max]) !== JSON.stringify([customer.country, customer.min, customer.max])) bad("made for another customer profile");
  if (JSON.stringify(ref.thresholds) !== JSON.stringify(THRESHOLDS)) bad("made with other limits than the approved ones");
  if (testOn && ref.made_on > testOn) bad("made after the test");
  if (new Set(ref.passes.map((p) => p.pass)).size < 2) bad("two research passes are needed");
  const ids = ref.items.map((i) => i.id); if (new Set(ids).size !== ids.length) bad("a company is there twice");
  const missing = cs.filter((c) => ref.items.find((i) => i.id === c.id)?.name !== c.name.trim() || !c.name.trim()).map((c) => c.id); if (missing.length) bad(`not researched, or under another name: ${missing.join(", ")}`);
  const mine = ref.parts.find((p) => p.companies === cs.length); if (!mine) bad(`it does not cover these ${cs.length} companies`);
  for (const p of new Set([...ref.problems, ...gates(ref)])) bad(p);
  const truth: Truth[] = [];
  for (const c of cs) {
    const i = ref.items.find((x) => x.id === c.id); if (!i) continue;
    const link = (q: "website" | "country" | "people") => i.evidence.find((e) => e.question === q && e.check.result === "confirmed")?.url ?? "", size = i.size.bands.length === 1 ? i.size.bands[0] as typeof SIZES[number] : null;
    // A company that turns out otherwise is swapped before the test, as for people.
    if (i.country.value && (i.country.value === "US") === c.outside_us) bad(`${c.id}: listed as ${c.outside_us ? "outside the US" : "US"}, but the evidence says ${i.country.value}. Correct the list`);
    if (c.under_20_people && i.size.value === "pass") bad(`${c.id}: listed as under 20 people, but the evidence says otherwise. Replace it, or correct the list`);
    truth.push({ id: c.id, company: label(c), website: i.website.value ? { value: i.website.value, link: link("website") } : { value: "unknown", link: null }, country: i.country.value ? { value: i.country.value, link: link("country") } : { value: "unknown", link: null }, size: size ? { value: size, link: link("people") } : { value: "unknown", link: null }, fits: i.fits, events: [] });
  }
  return { problems, truth };
}

if (import.meta.main) {
  const flag = (n: string) => Deno.args.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3) ?? null, read = (f: string | URL) => JSON.parse(Deno.readTextFileSync(f)), here = (f: string) => new URL(f, import.meta.url);
  const list = flag("task") ?? flag("companies"); if (!list || (!flag("task") && !flag("check"))) { console.error("Use --task=out/companies.json, or --check=reference.json --companies=out/companies.json"); Deno.exit(2); }
  const cs = read(list).companies as Company[], customer = customerOf(read(flag("profile") ?? here("profile.proposed.json")));
  if (flag("check")) {
    const part = flag("part") === "first" ? cs.slice(0, FIRST_PART) : cs, ref = read(flag("check")!) as Reference, results = flag("score") ? read(flag("score")!) as Results : null, x = checkAutomated(part, ref, customer, results?.tested_on);
    console.log(MODE); if (x.truth.length) for (const l of show({ ...ref, problems: [], ready: true }).slice(1, -1)) console.log(l);
    const problems = [...(part.length === cs.length ? checkCompanies(cs) : []), ...x.problems, ...(results && results.measured_against !== "automated_reference" ? ["these results were not made in the automated mode"] : [])];
    console.log(problems.length ? `Not usable:\n  ${problems.join("\n  ")}` : part.length < cs.length ? "The first ten hold up. The paid test needs all of them." : "Usable for the automated evaluation.");
    const proven = flag("websites") ? read(flag("websites")!) as SameSite[] : [], open = results ? unchecked(x.truth, results, proven) : [];
    if (!problems.length && open.length) { console.log(`${UNCHECKED}\n  ${open.join("\n  ")}`); Deno.exit(1); }
    if (!problems.length && results) { for (const l of showScore(score(x.truth, results, proven))) console.log(l); console.log(MODE); }
    Deno.exit(problems.length ? 1 : 0);
  }
  console.log(JSON.stringify(taskFor(flag("part") === "first" ? cs.slice(0, FIRST_PART) : cs, customer, read(here("evidence.links.json")).companies), null, 1));
}

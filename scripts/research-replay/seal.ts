// A SEALED TEST SET. Companies that decide whether the new rules are good enough must be ones nobody tuned the rules on.
// The list and its answers stay in a private file. Only the seal goes into the repository: how many, when, and a hash.
//
//   seal.ts --set=private.json --seen=a.json,b.json --out=seal.json     check the set and write its seal
//   seal.ts --set=private.json --seen=a.json,b.json --check=seal.json   before a test: is it still exactly that set?
//
// private.json: {"companies":[{"id":"s01","name":"…"}], …}. Anything else in the file is sealed with it, so the reference
// answers and the limits cannot be changed after the results are known. `--seen`: every list that was used before.

import { canonical, sha256 } from "../../supabase/functions/_shared/discoveryProviders/alexandria/policy.ts";
import { companyNameKey } from "../../supabase/functions/_shared/missionContract/namedCompanies.ts";

export interface SealedSet { companies: { id: string; name: string }[] }
export interface Seal { kind: "sealed_test_set"; companies: number; sealed_on: string; /** Of the whole private file. */ sha256: string; /** How many companies it was compared with. */ compared_with: number }
/** Fewer than this says little: one company would move a rate by more than five points. */
export const LEAST = 20;

/** Ids only: a problem never repeats a name. */
export function setProblems(set: SealedSet, seen: readonly string[]): string[] {
  const cs = Array.isArray(set?.companies) ? set.companies : [], keys = cs.map((c) => companyNameKey(String(c?.name ?? ""))), old = new Set(seen.map(companyNameKey).filter(Boolean)), out: string[] = [];
  if (cs.length < LEAST) out.push(`${cs.length} companies, at least ${LEAST} needed`);
  const at = (f: (k: string, n: number) => boolean) => cs.filter((_, n) => f(keys[n], n)).map((c) => String(c?.id)).join(", ");
  const empty = at((k) => !k), twice = at((k, n) => !!k && keys.indexOf(k) !== n), used = at((k) => !!k && old.has(k)); 
  if (empty) out.push(`no name: ${empty}`); if (twice) out.push(`listed twice: ${twice}`); if (used) out.push(`used before, so the rules may have been made for it: ${used}`);
  if (!old.size) out.push("no earlier list was given to compare with");
  return out;
}
export const sealOf = async (set: SealedSet, seen: readonly string[], today: string): Promise<Seal> => ({ kind: "sealed_test_set", companies: set.companies.length, sealed_on: today, sha256: await sha256(canonical(set)), compared_with: new Set(seen.map(companyNameKey).filter(Boolean)).size });
export const unbroken = async (set: SealedSet, seal: Seal): Promise<boolean> => seal?.kind === "sealed_test_set" && seal.companies === set.companies.length && seal.sha256 === await sha256(canonical(set));

if (import.meta.main) {
  const flag = (n: string) => Deno.args.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3) ?? null, json = (f: string) => JSON.parse(Deno.readTextFileSync(f));
  if (!flag("set") || !flag("seen") || !flag("out") === !flag("check")) { console.error("Use --set=private.json --seen=a.json,b.json with --out=seal.json or --check=seal.json"); Deno.exit(2); }
  const set = json(flag("set")!) as SealedSet, seen = flag("seen")!.split(",").flatMap((f) => (json(f).companies as { name?: string }[]).map((c) => c.name ?? "")), bad = setProblems(set, seen);
  if (flag("check") && !await unbroken(set, json(flag("check")!))) bad.push("this is not the set that was sealed");
  if (bad.length) { console.log(`Not usable:\n  ${bad.join("\n  ")}`); Deno.exit(1); }
  if (flag("out")) { const s = await sealOf(set, seen, new Date().toISOString().slice(0, 10)); Deno.writeTextFileSync(flag("out")!, JSON.stringify(s, null, 1) + "\n", { createNew: true }); console.log(`Sealed: ${s.companies} companies, ${s.sha256}`); } else console.log("The seal holds.");
}

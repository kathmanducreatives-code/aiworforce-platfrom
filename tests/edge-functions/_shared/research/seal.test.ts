// The sealed test set: not seen before, not changed after.
import { assert, assertEquals as same } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { LEAST, sealOf, setProblems, unbroken } from "../../../../scripts/research-replay/seal.ts";
const set = (n = LEAST, o: Record<string, unknown> = {}) => ({ companies: Array.from({ length: n }, (_, i) => ({ id: `s${i}`, name: `Invented Works ${i}` })), ...o });
Deno.test("a set is refused when it is small, repeats itself, or was used before, and no name is printed", () => {
  same(setProblems(set(), ["Somebody Else"]), []);
  const bad = set(); bad.companies[1].name = "INVENTED WORKS 0, Inc."; bad.companies[2].name = " "; bad.companies[3].name = "Seen Pumps LLC";
  const p = setProblems({ companies: bad.companies.slice(0, 10) }, ["Seen Pumps"]); same(p.length, 4); assert(p.some((x) => x.includes("s1")) && p.some((x) => x.includes("s2")) && p.some((x) => x.includes("used before") && x.includes("s3"))); assert(!/pumps|works/i.test(p.join()));
  same(setProblems(set(), []), ["no earlier list was given to compare with"]);
});
Deno.test("the seal covers the answers and the limits, not only the names", async () => {
  const a = set(LEAST, { limits: { website_right: 0.95 }, truth: [{ id: "s0", fits: true }] }), s = await sealOf(a, ["x y"], "2027-01-01"); same([s.companies, s.compared_with, s.sha256.length], [LEAST, 1, 64]); assert(!JSON.stringify(s).includes("Invented"));
  same([await unbroken(structuredClone(a), s), await unbroken({ ...a, limits: { website_right: 0.5 } } as typeof a, s), await unbroken({ ...a, truth: [] } as typeof a, s), await unbroken(set(LEAST + 1), s)], [true, false, false, false]);
});

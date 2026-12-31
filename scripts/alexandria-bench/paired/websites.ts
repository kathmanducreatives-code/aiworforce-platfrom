// WHICH DIFFERING WEBSITES BELONG TO THE SAME COMPANY? Free page reads, no key. For both modes, after the test and
// before the score. The rules are in scripts/reference-data/sameSite.ts. It does not say which path gave an answer.
//
//   websites.ts --results=out/results.json --reference=reference/reference.json    the automated mode
//   websites.ts --results=out/results.json --truth=out/truth-settled.json          people's truth sheets
//
// Writes out/websites.json. An answer that cannot be proven counts as wrong, unless a person decides otherwise in that
// file: "decision": {"same": true, "reason": "…", "decided_by": "…", "decided_on": "YYYY-MM-DD"}.

import type { Reference } from "../../reference-data/reference.ts";
import { type Follow, followPage, hostOf, plainlySame, proveSame, type SameSite } from "../../reference-data/sameSite.ts";
import type { Results, Sheet } from "./paired.ts";

export async function checkWebsites(known: readonly { id: string; website: string; pages?: string[] }[], r: Results, follow: Follow, today: string, before: readonly SameSite[] = []): Promise<SameSite[]> {
  const todo = new Map<string, () => Promise<SameSite>>();
  for (const x of r.results) {
    const k = known.find((y) => y.id === x.id); if (!x.website || !k || plainlySame(x.website, k.website)) continue;
    // What a person decided stays. Everything else is looked at again.
    const old = before.find((b) => b.id === x.id && b.answer === hostOf(x.website) && b.right === hostOf(k.website) && b.decision);
    todo.set(`${x.id} ${hostOf(x.website)}`, () => proveSame(x.id, x.website!, k.website, follow, today, k.pages ?? []).then((s) => s.same || !old ? s : { ...s, decision: old.decision }));
  }
  return (await Promise.all([...todo.values()].map((f) => f()))).sort((a, b) => a.id.localeCompare(b.id));
}

if (import.meta.main) {
  const flag = (n: string) => Deno.args.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3) ?? null, read = (f: string) => JSON.parse(Deno.readTextFileSync(f)), file = "out/websites.json";
  if (!flag("results") || !(flag("reference") || flag("truth"))) { console.error("Use --results=out/results.json with --reference=reference/reference.json or --truth=out/truth-settled.json"); Deno.exit(2); }
  const known = flag("reference") ? (read(flag("reference")!) as Reference).items.filter((i) => i.website.value).map((i) => ({ id: i.id, website: i.website.value!, pages: i.evidence.filter((e) => e.check.result === "confirmed").map((e) => e.url) })) : (read(flag("truth")!) as Sheet).companies.filter((t) => t.website.value !== "unknown").map((t) => ({ id: t.id, website: t.website.value, pages: [t.website.link!] }));
  let before: SameSite[] = []; try { before = read(file); } catch { /* first time */ }
  const all = await checkWebsites(known, read(flag("results")!) as Results, followPage, new Date().toISOString().slice(0, 10), before); Deno.writeTextFileSync(file, JSON.stringify(all, null, 1) + "\n");
  for (const s of all) console.log(`${s.id} ${s.answer} and ${s.right}: ${s.same ? `the same company (${s.proof})` : s.decision ? `decided by ${s.decision.decided_by}: ${s.decision.same ? "the same" : "not the same"}` : "not proven, counts as wrong"}. ${s.seen}`);
  console.log(`${all.length} differing websites looked at. Written to ${file}.`);
}

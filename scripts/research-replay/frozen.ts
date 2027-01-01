// WHICH RULES WERE TESTED? One fingerprint over every file the fresh check runs on: live.ts with its criteria and limits, and
// everything it imports, directly or not. Change one letter in any of them and the fingerprint is another one.
//
//   frozen.ts            free: prints the fingerprint and how many files it covers
//   frozen.ts --files    also lists them
//
// A commit says what the repository looked like. This says what actually runs on this computer, also after a local edit.

import { sha256 } from "../../supabase/functions/_shared/discoveryProviders/alexandria/policy.ts";

/** Every file a module needs at run time, by following its relative imports. Libraries from elsewhere are pinned by their version. */
export function filesOf(entry: URL, read: (u: URL) => string): Map<string, string> {
  const seen = new Map<string, string>(), todo = [entry];
  for (let u = todo.pop(); u; u = todo.pop()) {
    if (seen.has(u.href)) continue; const text = read(u); seen.set(u.href, text);
    for (const m of text.matchAll(/(?:\bfrom|\bimport)\s*\(?\s*(["'])(\.{1,2}\/[^"']+)\1/g)) todo.push(new URL(m[2], u));
  }
  return seen;
}
/** Twelve characters. `root` only shortens the paths, so the same files give the same fingerprint in every folder. */
export async function fingerprint(entry: URL, root: URL, read: (u: URL) => string): Promise<{ print: string; files: string[] }> {
  const all = [...filesOf(entry, read)].map(([href, text]) => [href.startsWith(root.href) ? href.slice(root.href.length) : href, text] as const).sort(([a], [b]) => a < b ? -1 : 1);
  return { print: (await sha256((await Promise.all(all.map(async ([p, t]) => `${p} ${await sha256(t)}`))).join("\n"))).slice(0, 12), files: all.map(([p]) => p) };
}
export const frozenRules = () => fingerprint(new URL("./live.ts", import.meta.url), new URL("../../", import.meta.url), (u) => Deno.readTextFileSync(u));

if (import.meta.main) { const f = await frozenRules(); console.log(`Rules: ${f.print} (${f.files.length} files)`); if (Deno.args.includes("--files")) for (const x of f.files) console.log(`  ${x}`); }

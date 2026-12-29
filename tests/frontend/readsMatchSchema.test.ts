// Every column a page names in `.from('table').select('a, b')` is in the generated schema types.
// PostgREST refuses the whole read when one column is unknown, and a page then shows "could not be
// loaded" for data that is there (Agents asked for agent_capabilities.enabled until 2026-12-29).
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";

const ROOT = new URL("../../", import.meta.url).pathname;
const types = Deno.readTextFileSync(ROOT + "src/integrations/supabase/types.ts");

/** table → its columns, from the generated `Row` types. */
const columns = new Map<string, Set<string>>();
for (const m of types.matchAll(/^ {6}(\w+): \{\n {8}Row: \{\n([\s\S]*?)\n {8}\}/gm)) {
  columns.set(m[1], new Set([...m[2].matchAll(/^ {10}(\w+)\??:/gm)].map((c) => c[1])));
}

/** Read by no route: an old helper for a tool the app does not ship. */
const UNUSED = new Set(["src/lib/mcp/tools/list-candidates.ts"]);

function* sources(dir: string): Generator<string> {
  for (const e of Deno.readDirSync(ROOT + dir)) {
    const p = `${dir}/${e.name}`;
    if (e.isDirectory) yield* sources(p);
    else if (/\.tsx?$/.test(e.name) && !/\.test\./.test(e.name)) yield p;
  }
}

Deno.test("no page reads a column its table does not have", () => {
  assert(columns.size > 50 && columns.get("agent_capabilities")?.has("capability"), "the generated types were read");
  const wrong: string[] = []; let checked = 0;
  for (const file of sources("src")) {
    if (UNUSED.has(file)) continue;
    const text = Deno.readTextFileSync(ROOT + file);
    for (const m of text.matchAll(/\.from\(\s*['"](\w+)['"](?:\s*as \w+)?\s*\)\s*\.select\(\s*(['"`])([^'"`$]*)\2\s*[,)]/g)) {
      const known = columns.get(m[1]);
      if (!known) continue; // a table newer than the generated types
      // plain names only: no embedded relations, casts, aliases or the `count` aggregate
      let list = m[3]; while (/\([^()]*\)/.test(list)) list = list.replace(/[\w!:]+\s*\([^()]*\)/g, "");
      for (const c of list.split(",").map((x) => x.trim()).filter((x) => /^\w+$/.test(x) && x !== "count")) {
        checked++; if (!known.has(c)) wrong.push(`${file}: ${m[1]}.${c}`);
      }
    }
  }
  assert(checked > 150, `only ${checked} columns were checked`);
  assertEquals(wrong, []);
});

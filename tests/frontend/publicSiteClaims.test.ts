/**
 * The public pages say only what the product does in early access.
 * It reads every file a signed-out visitor sees, found from the routes' own
 * imports, so a section added to the home page is covered without a change here.
 */
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";

const root = new URL("../../", import.meta.url);
const read = (p: string) => Deno.readTextFile(new URL(p, root));
const withoutComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

const PAGES = ["Landing", "GetDemo", "Features", "Pricing"].map((p) => `src/pages/${p}.tsx`);

async function visibleFiles(): Promise<Map<string, string>> {
  const files = new Map<string, string>();
  const queue = [...PAGES, "src/components/Header.tsx"];
  while (queue.length) {
    const path = queue.pop()!;
    if (files.has(path)) continue;
    const text = withoutComments(await read(path));
    files.set(path, text);
    const names = [
      ...[...text.matchAll(/from ["']@\/components\/landing\/([\w-]+)["']/g)].map((m) => m[1]),
      ...(path.includes("/landing/") ? [...text.matchAll(/from ["']\.\/([\w-]+)["']/g)].map((m) => m[1]) : []),
    ];
    for (const name of names) {
      for (const ext of ["tsx", "ts"]) {
        const candidate = `src/components/landing/${name}.${ext}`;
        if (await Deno.stat(new URL(candidate, root)).then(() => true, () => false)) queue.push(candidate);
      }
    }
  }
  files.set("index.html", await read("index.html"));
  // Everything in public/ is served as it is, so a loose page there counts too.
  for await (const e of Deno.readDir(new URL("public/", root))) {
    if (e.isFile && /\.(html|txt|xml)$/.test(e.name)) files.set(`public/${e.name}`, await read(`public/${e.name}`));
  }
  return files;
}

const NOT_TRUE: [RegExp, string][] = [
  [/screening\s?pilot/i, "the old product name"],
  [/recruit|shortlist|applicant/i, "recruiting"],
  [/free trial|14-day|cancel anytime|set up in minutes/i, "a self-service trial"],
  [/testimonial|trusted by|join \d+|hundreds of/i, "customer counts or praise"],
  [/around the clock(?!\.')|24\/7|continuously|overnight/i, "constant monitoring"],
  [/enrich|decision[- ]maker|outreach/i, "contact data or outreach"],
  [/\b(ashby|greenhouse|personio)\b/i, "invented facts about a real company"],
  [/soc ?2|gdpr|iso ?27001/i, "a certification"],
];

Deno.test("public pages make no claim the product does not meet", async () => {
  const files = await visibleFiles();
  assert(files.size > 20, `found only ${files.size} files`);
  const found: string[] = [];
  for (const [path, text] of files) {
    for (const [pattern, what] of NOT_TRUE) {
      const m = text.match(pattern);
      if (m) found.push(`${path}: "${m[0]}" (${what})`);
    }
  }
  assertEquals(found, []);
});

Deno.test("public pages have no dead links, and ask for a demo instead of opening sign-up", async () => {
  for (const [path, text] of await visibleFiles()) {
    assert(!/href(=|: )["']#["']/.test(text), `${path} has a link that goes nowhere`);
    if (path !== "src/components/Header.tsx") assert(!text.includes("navigate('/auth')"), `${path} sends a visitor to sign-up`);
  }
});

Deno.test("the demo request goes to a person, and the page does not claim to have sent it", async () => {
  const page = await read("src/pages/GetDemo.tsx");
  assert(page.includes("`mailto:${CONTACT_EMAIL}?subject="));
  assert(page.includes("It reaches us when you press send there."));
});

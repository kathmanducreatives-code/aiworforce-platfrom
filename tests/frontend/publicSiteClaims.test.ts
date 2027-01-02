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
  assert(page.includes("It reaches us when you press send there."));
  assert(page.includes("cannot confirm that your email") && page.includes("We cannot see from here whether it arrived."));
  assert(!/\bfetch\(|supabase/.test(page), "the page sends nothing itself");

  const { demoRequest, mailto, webMail } = await import("../../src/lib/demoRequest.ts");
  const request = demoRequest({ name: "Ada & Co", company: "Öl? GmbH", website: "", market: "first line\nsecond = line" });
  for (const link of [mailto(request), webMail.gmail(request), webMail.outlook(request)]) {
    assert(link.includes("founders@agentory.space") || link.includes("founders%40agentory.space"), link);
    const values = [...new URL(link).searchParams.values()].join("\n").replace(/\r/g, "");
    assert(values.includes("Early access: Öl? GmbH"), link);
    assert(values.includes("first line\nsecond = line"), link);
  }
});

Deno.test("working, beta and planned are told apart, and both pages read the same list", async () => {
  const { AREAS, STATUS } = await import("../../src/components/landing/capabilities.ts");
  assertEquals(Object.values(STATUS).map((s) => s.label), ["Works today", "Beta", "Planned"]);
  assertEquals(AREAS.map((a) => a.title), ["Company Brain", "Lisa", "Atlas", "Orion", "Lyra", "You stay in control"]);
  for (const area of AREAS) assert(area.items.planned?.length && area.limit, `${area.title} says what it does not do`);
  for (const page of ["src/pages/Features.tsx", "src/components/landing/WhatWorksToday.tsx"]) {
    assert((await read(page)).includes("AREAS"), `${page} reads the list`);
  }
});

Deno.test("examples say they are invented, and prices say they are proposals", async () => {
  for (const name of ["ExpertJourney", "MeetTheTeamSection", "ProductScreening"]) {
    assert((await read(`src/components/landing/${name}.tsx`)).includes("Example · invented data"), name);
  }
  const pricing = await read("src/components/landing/PricingCard.tsx");
  assert(pricing.includes("a proposal, not an offer") && pricing.includes("Proposed price. Not on sale."));
});

Deno.test("the portfolio demo is never linked without saying what it is", async () => {
  const box = (await read("src/components/landing/PortfolioDemo.tsx")).replace(/\s+/g, " ");
  for (const said of ["invented companies and prepared answers", "Nothing in it is live", "planned parts that early access does not include"]) {
    assert(box.includes(said), said);
    assert((await read("public/llms.txt")).includes(said), `llms.txt: ${said}`);
  }
  assert((await read("src/components/landing/Footer.tsx")).includes("'Portfolio demo (invented data)', href: PORTFOLIO_DEMO_URL"));
  const linking = [...await visibleFiles()].filter(([, text]) => /PORTFOLIO_DEMO_URL|agentory-demo\./.test(text)).map(([path]) => path);
  assertEquals(linking.sort(), ["public/llms.txt", "src/components/landing/Footer.tsx", "src/components/landing/PortfolioDemo.tsx"]);
});

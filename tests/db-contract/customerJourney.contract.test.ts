// THE CUSTOMER'S WHOLE JOURNEY, THROUGH THE REAL ENTRY POINTS (launch acceptance, 2027-01-02).
//
//   sign up → workspace → Company Brain → credits → LISA finds news → ORION proposes → a person approves →
//   ATLAS checks the company → the result goes back → ORION recommends → LYRA drafts → a person approves the post
//
// Real: every edge function's own entry point (index.ts), real Postgres, PostgREST, row security and the held
// migrations. Invented: the company, the news and what the providers answer. Nothing leaves this machine: a request
// to any host that is not invented here is refused, and the test fails.
//
// What it does NOT show: that real news is read correctly, that real companies are judged correctly, or that any
// hosted environment is set up like this. It shows whether the parts fit together.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { as, memoryWrite, opts, person } from "./lib/brainMemory.ts";
import { sql } from "./lib/harness.ts";
import { activate, ago, approvedResearch, atlasFn, brainFn, call, check, collab, collabFn, connectApify, contentFn, expansion, expected, grant, leadsOf, lisaFn, newCustomer, type NewsItem, ONBOARDING, orion, paid, scanNow, signalsOf, US, verify, world } from "./lib/launchWorld.ts";
import { companyRecord } from "../fixtures/discovery-synthetic/apifyCompanies.ts";

// ── the made-up world ─────────────────────────────────────────────────────────────────────────
const news = (host: string, path: string, days: number, title: string, description: string): NewsItem => ({ url: `https://${host}/${path}`, date: ago(days), title, description });
world.news = [
  // A good match, reported by its own site and two papers.
  news("cedarridge.example", "news/lima-plant", 7, "Cedar Ridge Fabrication opens Lima plant", "Cedar Ridge Fabrication today opened its new manufacturing plant in Lima, Ohio."),
  news("ohio-plant-news.example", "cedar-ridge-lima", 6, "Cedar Ridge Fabrication opens new manufacturing plant in Lima, Ohio", "Cedar Ridge Fabrication, a metal parts manufacturer, opened a new 90,000-square-foot manufacturing plant in Lima, Ohio."),
  news("midwest-metal-weekly.example", "cedar-ridge-expansion", 5, "Cedar Ridge Fabrication expands with new Ohio plant", "Cedar Ridge Fabrication has opened a second manufacturing plant in Lima, Ohio. The metal fabricator said production started this month."),
  // The right kind of company, far too large.
  news("tallgrassmotor.example", "news/wichita", 6, "Tallgrass Motor Works opens Wichita plant", "Tallgrass Motor Works opened a new manufacturing plant in Wichita, Kansas."),
  news("plains-industry-daily.example", "tallgrass-wichita", 5, "Tallgrass Motor Works opens new manufacturing plant in Wichita, Kansas", "Tallgrass Motor Works, a vehicle parts manufacturer, opened a new manufacturing plant in Wichita, Kansas."),
  // An industry this customer said it never sells to.
  news("luckyharbor.example", "news/biloxi", 6, "Lucky Harbor Casino opens new facility in Biloxi, Mississippi", "Lucky Harbor Casino, a gambling operator, opened a new facility in Biloxi, Mississippi."),
  news("gulf-coast-business.example", "lucky-harbor", 5, "Lucky Harbor Casino expands with new Biloxi facility", "Lucky Harbor Casino has opened a second gambling facility in Biloxi, Mississippi."),
  // One paper only.
  news("one-paper.example", "bright-anvil", 4, "Bright Anvil Tooling opens new plant in Dayton, Ohio", "Bright Anvil Tooling, a manufacturer, opened a new manufacturing plant in Dayton, Ohio."),
];
world.companies = [
  { record: companyRecord({ slug: "cedar-ridge-fabrication", name: "Cedar Ridge Fabrication", site: "cedarridge.example", band: [51, 200], members: 130, industry: "Industrial Machinery Manufacturing", hq: US("Toledo, OH, United States") }),
    site: "Cedar Ridge Fabrication manufactures welded steel frames for equipment makers and industrial distributors. We work with OEM customers across the Midwest.", reads: "b2b_service" },
  { record: companyRecord({ slug: "tallgrass-motor-works", name: "Tallgrass Motor Works", site: "tallgrassmotor.example", band: [10001, 50000], members: 21000, industry: "Motor Vehicle Parts Manufacturing", hq: US("Wichita, KS, United States") }), site: null, reads: "unknown" },
];

Deno.test("a new customer goes from sign-up to a qualified company, a recommendation and an approved post", opts, async () => {
  // 1 · Sign-up: one workspace, owned by this person, empty Brain, no credits. A second visit makes no second workspace.
  const { p, ws, mine } = await newCustomer();
  assertEquals((await mine.rpc("provision_workspace_for_user", { _user_id: p.id })).data, ws);
  const [s0] = await sql`select (select role from public.workspace_members where workspace_id = ${ws} and user_id = ${p.id}) as role, (select onboarding_completed from public.company_brain where workspace_id = ${ws}) as done`;
  assertEquals({ ...s0 }, { role: "owner", done: false });

  // 2 · Onboarding: what the person typed is their Company Brain, ready to use.
  const brain = await activate(p, ws);
  assertEquals([brain.status, brain.body.activated], [200, true], JSON.stringify(brain.body).slice(0, 400));

  // 3 · Without credits LISA sends nothing and says so. With credits it looks.
  const [dry, none] = await paid(() => scanNow(p, ws, "journey-dry-01"));
  assertEquals([dry.body.results[0].status, none], ["budget_exhausted", {}]);
  assertEquals((await grant(ws, 50)).error, null);
  const [scan, looked] = await paid(() => scanNow(p, ws, "journey-scan-01"));
  assertEquals(scan.body.results[0].status, "ok");
  assert(looked["firecrawl/search"] >= 1);

  // 4 · LISA: three reports of one plant are one signal from independent sources; one paper alone is not enough.
  const signals = await signalsOf(p, ws), cedar = expansion(signals, "Cedar Ridge Fabrication");
  assertEquals(signals.filter((x) => x.company.name === "Cedar Ridge Fabrication" && x.category === "expansion").length, 1);
  assertEquals([cedar.verification, expansion(signals, "Bright Anvil Tooling").verification], ["corroborated", "single_source"]);

  // 5 · ORION proposes work on the signal it trusts and not on the others.
  const board = (await collab(p, ws, { action: "board" })).body.board.items as { company: string; signal_id: string; trusted: boolean; blocked: string | null; actions: unknown[] }[];
  const offered = (name: string) => board.some((x) => x.company === name && x.actions.length > 0);
  assertEquals(["Cedar Ridge Fabrication", "Tallgrass Motor Works", "Bright Anvil Tooling"].map(offered), [true, true, false]);
  await expected("an industry excluded during onboarding is also kept out of LISA's and ORION's suggestions", () => assertEquals(offered("Lucky Harbor Casino"), false));

  // 6 · Approved, and ATLAS needs the customer's own provider key before it can plan.
  const h = await approvedResearch(p, ws, cedar.id);
  const [noKey, freePlan] = await paid(() => call(atlasFn, p, { action: "strategy_plan", ...h.ask }));
  assertEquals([noKey.status, noKey.body.status, freePlan["apify/start"] ?? 0], [409, "blocked", 0]);
  await connectApify(ws);

  // 7 · ATLAS finds the company and saves it, undecided: an excluded industry is ruled out on the company's own website, not on a label.
  const [found, bought] = await paid(() => check(p, h.ask));
  assertEquals([found.run.body.status, found.run.body.outcome.needsVerification, found.run.body.outcome.qualified], ["completed", 1, 0]);
  assertEquals(bought["apify/start"], 2);
  const [lead] = await leadsOf(ws);
  assertEquals([lead.name, lead.domain, lead.status], ["Cedar Ridge Fabrication", "cedarridge.example", "new"]);
  assertEquals((await collab(p, ws, { action: "atlas_sync", handoff_id: h.atlas })).body.synced, false, "an undecided company is not a result");

  // 8 · The website check decides it, and the result goes back to ORION with its reasons.
  const [done, rebought] = await paid(() => verify(p, ws, lead.id));
  assertEquals(done.run.body.counts, { qualified: 1, pending: 0, rejected: 0 });
  assertEquals((await collab(p, ws, { action: "atlas_sync", handoff_id: h.atlas })).body.status, "completed");

  await expected("the company record bought minutes ago is used again, not bought again", () => assertEquals(rebought["apify/start"], 1));

  // 9 · ORION has the qualified company with the reason and the source, for this workspace only.
  const facts = (await orion(p, ws))!.facts.map((f) => f.text);
  assert(facts.some((f) => f.includes("Cedar Ridge Fabrication (ATLAS lead record): Lead qualified")), facts.join("\n"));
  assert(facts.some((f) => f.includes("Cedar Ridge Fabrication (LISA signal)") && f.includes("source cedarridge.example")));

  // 10 · LYRA: one unpublished draft with its sources. It is approved only after a person finished it.
  await collab(p, ws, { action: "decide", handoff_id: h.lyra, decision: "approve" });
  const [draft, wrote] = await paid(() => collab(p, ws, { action: "lyra_draft", handoff_id: h.lyra }));
  assertEquals([draft.body.published, wrote], [false, {}]);
  const again = await collab(p, ws, { action: "lyra_draft", handoff_id: h.lyra });
  const items = await sql`select id, status, body, current_version_id from public.content_item where workspace_id = ${ws}`;
  assertEquals([items.length, items[0].status], [1, "draft"], JSON.stringify(again.body));
  for (const u of ["https://cedarridge.example/news/lima-plant", "https://ohio-plant-news.example/cedar-ridge-lima"]) assert(items[0].body.includes(u), "the draft names its sources");
  const item = { workspace_id: ws, content_item_id: items[0].id };
  const checked = await call(contentFn, p, { action: "check", ...item });
  await expected("an unfinished draft (\"[Your point of view here …]\") cannot be approved", () => assert((checked.body.findings as unknown[]).length > 0));
  const ok = await call(contentFn, p, { action: "approve", ...item, version_id: items[0].current_version_id, acknowledged: (checked.body.findings as { id: string }[]).map((f) => f.id) });
  assertEquals([ok.status, ok.body.status], [200, "approved"], JSON.stringify(ok.body));
});

Deno.test("what the customer ruled out stays out, and asking twice buys nothing twice", opts, async () => {
  const { p, ws } = await newCustomer();
  await activate(p, ws); await grant(ws, 50); await connectApify(ws);
  await scanNow(p, ws, "journey-scan-02");
  const signals = await signalsOf(p, ws);

  // Ruled out on the Company Brain page: the signal stays out, and nothing can be proposed for it.
  const casino = expansion(signals, "Lucky Harbor Casino");
  await memoryWrite(ws, p, "set", { kind: "preference", category: "exclusions", fact_key: "exclusion.industry:gambling", value_type: "object", value: { type: "industry", value: "Gambling" } });
  assertEquals((await collab(p, ws, { action: "propose", signal_id: casino.id })).body.results ?? [], []);

  // Too large: ATLAS rejects it on the evidence, and ORION is told.
  const h = await approvedResearch(p, ws, expansion(signals, "Tallgrass Motor Works").id);
  const first = await check(p, h.ask);
  assertEquals([first.run.body.outcome.rejected, first.run.body.outcome.qualified], [1, 0]);

  // The same approval again, and the same scan again: nothing is bought.
  const [, rerun] = await paid(() => call(atlasFn, p, { action: "strategy_run", ...h.ask, approval: first.approval }));
  assertEquals(rerun["apify/start"] ?? 0, 0, "an approved run is bought once");
  const [, rescan] = await paid(() => scanNow(p, ws, "journey-scan-02"));
  assertEquals(rescan, {}, "the same scan request is sent once");

  await expected("a company ATLAS rejected is saved, so the research ends and ORION knows the answer", async () => {
    assertEquals((await collab(p, ws, { action: "atlas_sync", handoff_id: h.atlas })).body.synced ?? true, true);
    assertEquals((await leadsOf(ws)).map((l) => l.status), ["rejected"]);
  });
});

Deno.test("another customer and a viewer cannot see or spend", opts, async () => {
  const { p, ws } = await newCustomer();
  await activate(p, ws); await grant(ws, 50); await connectApify(ws);
  await scanNow(p, ws, "journey-scan-03");
  const cedar = expansion(await signalsOf(p, ws), "Cedar Ridge Fabrication");
  const stranger = await person(), viewer = await person();
  await sql`insert into public.workspace_members (workspace_id, user_id, role) values (${ws}, ${viewer.id}, 'viewer')`;
  const spend: [string, typeof brainFn, Record<string, unknown>][] = [
    ["scan", lisaFn, { action: "scan_now", workspace_id: ws, request_id: "journey-scan-04" }],
    ["propose", collabFn, { action: "propose", workspace_id: ws, signal_id: cedar.id }],
    ["run", atlasFn, { action: "strategy_run", approval: { plan_hash: "0".repeat(64), apify_usd: 0.25, leadocean_records: 0, token: "x" }, workspace_id: ws, walk_id: "journey-x", query: "Qualify Cedar Ridge Fabrication", requested_count: 1, signal_id: cedar.id, max_apify_usd: 0.25, max_leadocean_records: 0 }],
    ["brain", brainFn, { action: "activate", workspace_id: ws, patch: ONBOARDING, change_origin: "manual_edit" }],
  ];
  for (const who of [stranger, viewer]) for (const [name, fn, body] of spend) {
    const [r, n] = await paid(() => call(fn, who, body));
    assert(r.status === 403 || r.status === 404, `${name}: ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
    assertEquals(n["apify/start"] ?? n["firecrawl/search"] ?? 0, 0);
  }
  for (const [fn, body] of [[lisaFn, { action: "signals", workspace_id: ws }], [collabFn, { action: "board", workspace_id: ws }]] as const) {
    assert([403, 404].includes((await call(fn, stranger, body)).status), "a stranger reads nothing");
    assertEquals((await call(fn, viewer, body)).status, 200, "a viewer may read");
  }
  assertEquals(await orion(stranger, ws), null);
});

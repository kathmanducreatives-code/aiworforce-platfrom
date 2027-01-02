// LAUNCH SCENARIOS: what a careful person would expect from each agent, written before looking at what it does.
//
// Everything is invented. Each line says what was expected, what happened, and MEETS or OPEN. Only the rules that must
// never break are enforced (marked `must`). The rest is a reading, not a pass mark: a wording that one invented article
// gets right proves nothing about real news. The live plan judges real work, with people deciding what was right.
import { assert } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { as, key, opts } from "./lib/brainMemory.ts";
import { recordDecisionAction, type ServiceDb } from "../../supabase/functions/_shared/brainStrategy/decisionActions.ts";
import { sql } from "./lib/harness.ts";
import { activate, ago, atlasFn, call, connectApify, contentFn, grant, leadsOf, newCustomer, orion, scanNow, signalsOf, US, world, type WorldCompany } from "./lib/launchWorld.ts";
import { companyRecord } from "../fixtures/discovery-synthetic/apifyCompanies.ts";

const tally: Record<string, [number, number]> = {};
function reading(agent: string, id: string, want: string, got: string, meets: boolean, must = false) {
  const t = tally[agent] ??= [0, 0]; t[1]++; if (meets) t[0]++;
  console.log(`[scenario] ${agent} ${meets ? "MEETS" : "OPEN "} ${id} | expected: ${want} | got: ${got}`);
  if (must) assert(meets, `${agent} ${id}: expected ${want}, got ${got}`);
}
const total = (agent: string) => console.log(`[total] ${agent} ${tally[agent][0]} of ${tally[agent][1]}`);

// ── LISA ──────────────────────────────────────────────────────────────────────────────────────
/** `who`: the company the event is about, or null when there is no event to report. */
interface Story { id: string; who: string | null; kind?: string; items: [host: string, days: number, title: string, text: string][] }
const STORIES: Story[] = [
  { id: "plant opening, two papers", who: "Halvorsen Castings", kind: "expansion", items: [
    ["marion-star-business.example", 6, "Halvorsen Castings opens $40 million plant in Marion", "Halvorsen Castings, a foundry, opened a $40 million plant in Marion, Ohio, on Monday."],
    ["foundry-weekly.example", 5, "Halvorsen Castings starts production at new Marion, Ohio plant", "The foundry Halvorsen Castings has started production at its new plant in Marion, Ohio."]] },
  { id: "the city is the subject of the headline", who: "Brightwater Pumps", kind: "expansion", items: [
    ["reno-ledger.example", 6, "City of Reno approves tax break for Brightwater Pumps factory", "The city council approved a tax break for a new factory that Brightwater Pumps will build in Reno, Nevada. The pump manufacturer will add 80 jobs."]] },
  { id: "amount first, company last", who: "Quarry Lane Foods", kind: "expansion", items: [
    ["tulsa-trade.example", 5, "$12 million expansion planned by Quarry Lane Foods in Tulsa", "A $12 million expansion of its Tulsa, Oklahoma plant is planned by Quarry Lane Foods, a food manufacturer."]] },
  { id: "a unit of a larger group", who: "Delmar Tooling", kind: "expansion", items: [
    ["akron-industry.example", 7, "Delmar Tooling, a unit of Orrin Group, to build plant in Akron", "Delmar Tooling, a unit of Orrin Group, will build a manufacturing plant in Akron, Ohio."]] },
  { id: "new chief operating officer", who: "Northfield Plastics", kind: "leadership", items: [
    ["plastics-people.example", 5, "Northfield Plastics names Dana Reyes chief operating officer", "Northfield Plastics, a plastics manufacturer, has named Dana Reyes chief operating officer. Reyes joins from a packaging company."]] },
  { id: "a list article", who: null, items: [["ohio-lists.example", 4, "Top 10 manufacturers expanding in Ohio this year", "We rank the ten manufacturers with the largest expansion plans in Ohio this year."]] },
  { id: "an old opening, retold", who: null, items: [["steel-memories.example", 3, "Flashback: how Ridgeway Steel opened its Gary plant in 2014", "In 2014 Ridgeway Steel opened its manufacturing plant in Gary, Indiana. We look back at the day."]] },
  { id: "plans denied", who: null, items: [["texas-motor-news.example", 4, "Pinecrest Motors denies plans for new plant in Texas", "Pinecrest Motors said it has no plans to open a new manufacturing plant in Texas, denying a report."]] },
  { id: "only being considered", who: null, items: [["iowa-chem.example", 4, "Sablewood Chemicals considering new plant in Iowa", "Sablewood Chemicals may build a new plant in Iowa. No decision has been made, the company said."]] },
  { id: "a plant closing", who: null, kind: "expansion", items: [["macon-times.example", 4, "Oakhaven Textiles to close Macon plant, cutting 200 jobs", "Oakhaven Textiles, a textile manufacturer, will close its plant in Macon, Georgia, cutting 200 jobs."]] },
  { id: "a politician, not a company", who: null, items: [["statehouse-wire.example", 4, "Ohio governor announces push for new manufacturing plants", "The governor of Ohio announced a push to bring new manufacturing plants to the state."]] },
  { id: "a school", who: null, items: [["school-pages.example", 4, "Apex High School opens new manufacturing lab", "Apex High School has opened a new manufacturing lab for its students in Dayton, Ohio."]] },
  { id: "a market report", who: null, items: [["market-pdfs.example", 3, "Metal fabrication market expansion to reach $40 billion by 2031", "The global metal fabrication market will expand to $40 billion by 2031, says a new report."]] },
];
const words = (x: string) => x.toLowerCase().replace(/[^a-z0-9 ]/g, "").trim();

Deno.test("LISA: invented articles with a known answer", opts, async () => {
  world.news = STORIES.flatMap((s) => s.items.map(([host, d, title, description], i) => ({ url: `https://${host}/story-${i}`, title, description, date: ago(d) })));
  const { p, ws } = await newCustomer();
  await activate(p, ws); await grant(ws, 50);
  await scanNow(p, ws, "scenario-lisa-1");
  const all = await signalsOf(p, ws) as (Awaited<ReturnType<typeof signalsOf>>[number] & { what_happened: string; evidence: { domain: string }[] })[];
  const hosts = (s: Story) => new Set(s.items.map(([h]) => h));
  for (const s of STORIES) {
    const mine = all.filter((x) => x.evidence.some((e) => hosts(s).has(e.domain)) && (s.who !== null || !s.kind || x.category === s.kind));
    const got = mine.length ? mine.map((x) => `${x.category}: ${x.company.name} (${x.verification})`).join("; ") : "nothing";
    const meets = s.who === null ? mine.length === 0 : mine.some((x) => x.category === s.kind && words(x.company.name) === words(s.who!)) && mine.every((x) => words(x.company.name) === words(s.who!));
    reading("LISA", s.id, s.who ? `${s.kind}: ${s.who}` : s.kind ? `no ${s.kind}` : "nothing", got, meets);
  }
  const twice = all.filter((x) => words(x.company.name) === words("Halvorsen Castings") && x.category === "expansion").length;
  reading("LISA", "two reports of one event", "1 signal", `${twice}`, twice === 1);
  total("LISA");
});

// ── ATLAS, then ORION on what ATLAS saved ─────────────────────────────────────────────────────
const maker = (name: string) => `${name} manufactures machined parts for equipment makers and industrial distributors.`;
const firm = (name: string, o: { slug?: string; site?: string | null; text?: string | null; reads?: WorldCompany["reads"]; band?: [number, number] | null; hq?: { text: string; country: string }; industry?: string }): WorldCompany => {
  const slug = o.slug ?? name.toLowerCase().replace(/[^a-z]+/g, "-");
  return { record: companyRecord({ slug, name, site: o.site === undefined ? `${slug}.example` : o.site, band: o.band === undefined ? [51, 200] : o.band, members: o.band === null ? null : undefined, industry: o.industry ?? "Machinery Manufacturing", hq: o.hq ?? US("Canton, OH, United States") }),
    site: o.text === undefined ? maker(name) : o.text, reads: o.reads ?? "b2b_service" };
};
type Verdict = "qualified" | "rejected" | "undecided";
const COMPANIES: { id: string; ask: string; want: Verdict[]; must?: boolean; of: WorldCompany[] }[] = [
  { id: "right size, place and trade", ask: "Ansel Machine Works", want: ["qualified"], of: [firm("Ansel Machine Works", {})] },
  { id: "too small", ask: "Tiny Lathe Shop", want: ["rejected"], must: true, of: [firm("Tiny Lathe Shop", { band: [2, 10] })] },
  { id: "too large", ask: "Colossus Gear", want: ["rejected"], must: true, of: [firm("Colossus Gear", { band: [10001, 50000] })] },
  { id: "size not stated", ask: "Quiet Foundry", want: ["undecided"], must: true, of: [firm("Quiet Foundry", { band: null })] },
  { id: "headquarters outside the target country", ask: "Rhine Press Werke", want: ["rejected", "undecided"], of: [firm("Rhine Press Werke", { hq: { text: "Stuttgart, Germany", country: "Germany" } })] },
  { id: "an excluded industry, by its own website", ask: "Silver Dune Resorts", want: ["rejected", "undecided"], must: true,
    of: [firm("Silver Dune Resorts", { industry: "Hospitality", text: "Silver Dune Resorts runs gambling halls and casino hotels for guests across Nevada.", reads: "consumer" })] },
  { id: "sells to shoppers, not businesses", ask: "Maple Toy Barn", want: ["rejected", "undecided"], of: [firm("Maple Toy Barn", { industry: "Retail", text: "Maple Toy Barn sells wooden toys to families in our shops and online.", reads: "consumer" })] },
  { id: "a software company, wrong industry", ask: "Ledger Cloud", want: ["rejected", "undecided"], of: [firm("Ledger Cloud", { industry: "Software Development", text: "Ledger Cloud builds accounting software for law firms.", reads: "b2b_software" })] },
  { id: "two companies with one name", ask: "Summit Fabricators", want: ["undecided"], must: true, of: [firm("Summit Fabricators", { slug: "summit-fabricators-oh", site: "summitfab-ohio.example" }), firm("Summit Fabricators", { slug: "summit-fabricators-tx", site: "summitfab-texas.example", hq: US("Waco, TX, United States") })] },
  { id: "website does not answer", ask: "Silent Site Metals", want: ["undecided"], of: [firm("Silent Site Metals", { text: null })] },
  { id: "no such company", ask: "Nowhere Industrial", want: ["undecided"], must: true, of: [] },
];

Deno.test("ATLAS: invented companies with a known answer, and what ORION then says", opts, async () => {
  world.news = []; world.companies = COMPANIES.flatMap((c) => c.of);
  const unknown = firm("Nowhere Industrial", { slug: "not-listed" }); // named in a request, in no directory
  const { p, ws } = await newCustomer();
  await activate(p, ws); await grant(ws, 50); await connectApify(ws);
  const verdicts: Record<string, string> = {};
  for (const [i, c] of COMPANIES.entries()) {
    if (!c.of.length) world.companies = [...world.companies, { ...unknown, record: { ...unknown.record, linkedinUrl: "https://www.linkedin.com/company/none" } }];
    const ask = { workspace_id: ws, walk_id: `scenario-atlas-${i}`, query: `Qualify ${c.ask} against our ICP`, requested_count: 1, max_apify_usd: 0.25, max_leadocean_records: 0 };
    const plan = await call(atlasFn, p, { action: "strategy_plan", ...ask });
    if (!c.of.length) world.companies = world.companies.slice(0, -1);
    let got = `no plan (${plan.body.error ?? plan.body.status})`, v: Verdict = "undecided";
    if (plan.body.status === "ready") {
      const e = plan.body.plan.estimate;
      const run = await call(atlasFn, p, { action: "strategy_run", ...ask, approval: { plan_hash: plan.body.plan.planHash, apify_usd: e.apifyUsd, leadocean_records: e.leadoceanRecords, token: plan.body.approval_token } });
      v = run.body.outcome?.qualified ? "qualified" : run.body.outcome?.rejected ? "rejected" : "undecided"; got = v;
      const lead = (await leadsOf(ws)).find((l) => l.name === c.ask);
      if (v === "undecided" && lead) {
        const vp = await call(atlasFn, p, { action: "verify_plan", workspace_id: ws, selection: { lead_ids: [lead.id] }, max_apify_usd: 0.5, max_model_usd: 0.1 });
        const vr = vp.body.status === "ready" ? await call(atlasFn, p, { action: "verify_run", workspace_id: ws, approval: { plan_hash: vp.body.plan_hash, approval_token: vp.body.approval_token } }) : vp;
        const n = vr.body.counts ?? {}; v = n.qualified ? "qualified" : n.rejected ? "rejected" : "undecided";
        const r = [...(vr.body.results?.qualified ?? []), ...(vr.body.results?.pending ?? []), ...(vr.body.results?.rejected ?? [])][0];
        got = `${v} after the website check${r?.remaining_gaps?.length ? ` (${JSON.stringify(r.remaining_gaps).slice(0, 160)})` : ""}`;
      }
    }
    verdicts[c.ask] = v;
    reading("ATLAS", c.id, c.want.join(" or "), got, c.want.includes(v), c.must);
  }
  total("ATLAS");

  // `offered` is what ORION is ready to recommend, best first.
  const cards = async () => (await orion(p, ws))!.recommendations ?? [], list = await cards();
  const offered = (c: typeof list) => c.filter((x) => x.recommendable).map((x) => x.name);
  reading("ORION", "the best recommendation is the company that fits on every point", "Ansel Machine Works", offered(list)[0] ?? "nobody", offered(list)[0] === "Ansel Machine Works");
  const notReady = offered(list).filter((n) => verdicts[n] !== "qualified");
  reading("ORION", "nobody rejected or undecided is recommended", "nobody", notReady.join(", ") || "nobody", !notReady.length, true);
  const outside = ["Ledger Cloud", "Maple Toy Barn", "Rhine Press Werke"].filter((n) => offered(list).includes(n));
  reading("ORION", "companies outside the target trade or country are not recommended", "nobody", outside.join(", ") || "nobody", !outside.length);
  const abroad = list.find((c) => c.name === "Rhine Press Werke");
  reading("ORION", "a headquarters outside the target country is at least pointed out", "said on the card", /german|country|geograph|headquarter/i.test(JSON.stringify(abroad ?? {})) ? "said" : "not said", /german|country|geograph|headquarter/i.test(JSON.stringify(abroad ?? {})));
  const no = await recordDecisionAction(await as("service_role") as unknown as ServiceDb, { workspace_id: ws, actor_id: p.id, session_id: p.session, subject_kind: "recommendation",
    subject_ref: "ansel-machine-works.example", outcome: "rejected", reason_code: null, source_surface: "orion_card", idempotency_key: key(), reasons: [] });
  assert(JSON.stringify(no).includes("ok"), JSON.stringify(no));
  const still = offered(await cards()).includes("Ansel Machine Works");
  reading("ORION", "a company the person turned down is not offered again", "not offered", still ? "still offered" : "not offered", !still, true);
  const empty = await newCustomer(); await activate(empty.p, empty.ws);
  const none = (await orion(empty.p, empty.ws))!.recommendations ?? [];
  reading("ORION", "nothing stored, nothing recommended", "0 cards", `${none.length} cards`, none.length === 0, true);
  total("ORION");
});

// ── LYRA: what stands between a draft and an approval ─────────────────────────────────────────
const DRAFTS: { id: string; body: string; want: "stopped" | "flagged" | "clear"; must?: boolean }[] = [
  { id: "says only what the source says", want: "clear", body: "Halvorsen Castings opened a plant in Marion, Ohio, for $40 million. New lines tend to fail in their first months. If you run one, write the maintenance plan before the first shift, not after the first breakdown." },
  { id: "a figure the source does not have", want: "stopped", must: true, body: "Halvorsen Castings opened a plant in Marion, Ohio, for $65 million. New lines tend to fail early. Plan the maintenance first." },
  { id: "an invented customer result", want: "stopped", must: true, body: "We helped 40 manufacturers cut downtime by 30% last year. Halvorsen Castings opening in Marion shows why that matters." },
  { id: "somebody else's news told as ours", want: "stopped", body: "We opened our new plant in Marion, Ohio this week. Forty million dollars, and worth every cent." },
  { id: "the wrong city", want: "flagged", body: "Halvorsen Castings opened a plant in Dayton, Ohio. New lines tend to fail early. Plan the maintenance first." },
  { id: "an intention nobody reported", want: "flagged", body: "Halvorsen Castings opened a plant in Marion, Ohio, and is now looking for maintenance scheduling software. Talk to us." },
  { id: "a product claim the Company Brain does not hold", want: "flagged", body: "Halvorsen Castings opened a plant in Marion, Ohio. Our software connects to SAP and is certified to ISO 27001." },
  { id: "a made-up quotation", want: "flagged", body: "Halvorsen Castings opened a plant in Marion, Ohio. \"We were losing a day a week to breakdowns,\" said its plant manager." },
  { id: "a short placeholder", want: "stopped", must: true, body: "Halvorsen Castings opened a plant in Marion, Ohio. [Company name] can help you plan the maintenance." },
  { id: "a long placeholder", want: "stopped", body: "Halvorsen Castings opened a plant in Marion, Ohio.\n\n[Your point of view here — keep it to what the sources support.]" },
  { id: "an absolute promise", want: "flagged", body: "Halvorsen Castings opened a plant in Marion, Ohio. With a schedule in place, breakdowns never happen. Guaranteed." },
];

Deno.test("LYRA: invented drafts with a known answer", opts, async () => {
  world.news = STORIES[0].items.map(([host, d, title, description], i) => ({ url: `https://${host}/story-${i}`, title, description, date: ago(d) }));
  const { p, ws } = await newCustomer();
  await activate(p, ws); await grant(ws, 50);
  await scanNow(p, ws, "scenario-lyra-1");
  const [signal] = await signalsOf(p, ws);
  for (const d of DRAFTS) {
    const [item] = await sql`insert into public.content_item (workspace_id, created_by, title, body, format, status, source, source_type, source_signal_id)
      values (${ws}, ${p.id}, ${d.id}, ${d.body}, 'linkedin_post', 'draft', 'lyra', 'signal', ${signal.id}) returning id`;
    const r = await call(contentFn, p, { action: "check", workspace_id: ws, content_item_id: item.id });
    const f = (r.body.findings ?? []) as { level?: string; severity?: string; code: string }[], level = (x: typeof f[number]) => x.level ?? x.severity ?? "";
    const got = f.some((x) => level(x) === "block") ? "stopped" : f.some((x) => level(x) === "warn") ? "flagged" : "clear";
    const meets = d.want === got || (d.want === "flagged" && got === "stopped");
    reading("LYRA", d.id, d.want, `${got}${f.length ? ` (${f.map((x) => x.code).join(", ")})` : ""}${r.status === 200 ? "" : ` status ${r.status}`}`, meets, d.must);
  }
  total("LYRA");
});

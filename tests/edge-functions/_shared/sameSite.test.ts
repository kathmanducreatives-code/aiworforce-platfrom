// When are two web addresses the same company? Only with proof the sites themselves give. Every address here is invented.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { byPerson, declaredHosts, type Follow, hostOf, isRight, type Landing, plainlySame, proveSame, type SameSite, wasChecked } from "../../../scripts/reference-data/sameSite.ts";
import { checkWebsites } from "../../../scripts/alexandria-bench/paired/websites.ts";
import { armScore, type Result, type Results, score, type Truth, unchecked } from "../../../scripts/alexandria-bench/paired/paired.ts";

const DAY = "2027-01-10";
/** A small invented web: where each front page leads, and what it says. */
const WEB: Record<string, Partial<Landing> & { status?: number }> = {
  "acme.example": { text: '<link rel="canonical" href="https://www.acme.example/"><link rel="alternate" hreflang="de" href="https://acme-de.example/"><a href="https://partner.example">our partner</a>' },
  "old-acme.example": { hosts: ["old-acme.example", "acme.example"] }, "campaign.example": { hosts: ["campaign.example", "track.example", "shop.acme.example"] },
  "acme-de.example": { text: "Willkommen" }, "partner.example": { text: '<link rel="canonical" href="https://acme.example/"> We love Acme' }, "acme.test-lookalike.example": { text: "Acme" }, "acme-fan.example": { text: "All about Acme" },
  "moved.example": { hosts: ["moved.example", "newname.example"] }, "newname.example": { text: "New name" }, "login.example": { hosts: ["login.example", "facebook.com"] }, "blocked.example": { status: 403 }, "blocked-de.example": { status: 403 },
};
const follow: Follow = (u) => { const h = hostOf(u)!, w = WEB[u] ?? WEB[h]; return w ? Promise.resolve({ status: 200, hosts: [h], text: "", ...w }) : Promise.reject(new Error("no such host")); };
const prove = (a: string, b: string, pages: string[] = []) => proveSame("c1", a, b, follow, DAY, pages);

Deno.test("proof: the same host, a part of the site, a redirect either way, or the site naming another edition of itself", async () => {
  for (const [a, b, proof] of [["https://www.Acme.example/about?x=1", "acme.example", "same_host"], ["http://acme.example", "https://acme.example/", "same_host"], ["careers.acme.example", "acme.example", "subdomain"], ["old-acme.example", "acme.example", "leads_there"], ["campaign.example", "acme.example", "leads_there"], ["newname.example", "moved.example", "led_from_there"], ["acme-de.example", "acme.example", "declared"]]) {
    const s = await prove(a, b); assertEquals([s.same, s.proof], [true, proof], `${a} ${b}`);
  }
});

Deno.test("never proof: the same name, a link, the other site's own claim, a shared host, a dead or refusing site", async () => {
  for (const [a, b] of [["acme-fan.example", "acme.example"], ["acme.other", "acme.example"], ["partner.example", "acme.example"], ["blocked-de.example", "blocked.example"], ["gone.example", "acme.example"], ["notacme.example", "acme.example"], ["acme.example.evil.example", "acme.example"], ["facebook.com", "login.example"], ["https://www.linkedin.com/company/acme", "acme.example"], ["not an address", "acme.example"], ["", "acme.example"]]) {
    const s = await prove(a, b); assertEquals([s.same, s.proof, s.decision], [false, null, null], `${a} ${b}`);
  }
  // Even when the site's own page points at a shared host, that host is nobody's address.
  WEB["points-away.example"] = { text: '<link rel="canonical" href="https://www.linkedin.com/company/x">' }; assertEquals((await prove("linkedin.com", "points-away.example")).same, false);
  // "Under" a shared host or a public ending says nothing, in either direction.
  for (const [a, b] of [["one.github.io", "github.io"], ["one.co.uk", "co.uk"], ["acme.wixsite.com", "wixsite.com"], ["wixsite.com", "acme.wixsite.com"], ["acme.example", "careers.acme.example"]]) assertEquals(plainlySame(a, b), null, `${a} ${b}`);
  assertEquals(plainlySame("one.github.io", "one.github.io"), "same_host"); assertEquals(plainlySame("one.github.io", "two.github.io"), null);
  assertEquals(declaredHosts('<a href="https://x.example">x</a><link rel="stylesheet" href="https://cdn.example/a.css"><link rel="alternate" type="application/rss+xml" href="https://feed.example/">'), [], "only canonical and hreflang");
});

Deno.test("a site that refuses its front page can still speak through a page of its own that was read before", async () => {
  WEB["https://blocked.example/legal"] = { hosts: ["blocked.example"], text: '<link rel="alternate" hreflang="de" href="https://blocked-de.example/legal">' }; WEB["https://acme-fan.example/x"] = { hosts: ["acme-fan.example"], text: '<link rel="canonical" href="https://blocked-de.example/">' };
  assertEquals((await prove("blocked-de.example", "blocked.example", ["https://blocked.example/legal"])).proof, "declared");
  assertEquals((await prove("blocked-de.example", "blocked.example", ["https://acme-fan.example/x"])).same, false, "a page of somebody else does not count");
});

const known = (id: string, website: string): Truth => ({ id, website: { value: website, link: "https://register.example/1" }, country: { value: "US", link: "https://register.example/1" }, size: { value: "51-200", link: "https://register.example/1" }, fits: true, events: [] });
const row = (id: string, arm: Result["arm"], website: string | null): Result => ({ id, arm, website, fits: true, claims: [], credits: 0, held: 0, usd: 0, seconds: 1, bought_twice: 0, failures: { seen: 0, labelled_right: 0 } });
const both = (w: Record<string, string | null>): Results => ({ tested_on: DAY, judges: ["Pat", "Sam"], judges_saw_the_path: false, credits_by_tool: {}, results: Object.entries(w).flatMap(([id, x]) => [row(id, "today", x), row(id, "with_alexandria", x)]) });

Deno.test("the score: a proven address is right on both paths, an unproven one stays wrong and still ends the test", async () => {
  const truth = [known("c1", "https://www.acme.example"), known("c2", "acme.example"), known("c3", "acme.example")], r = both({ c1: "https://old-acme.example", c2: "acme-fan.example", c3: "partner.example" });
  assertEquals(unchecked(truth, r), ["c1: https://old-acme.example", "c2: acme-fan.example", "c3: partner.example"]);
  const sites = await checkWebsites(truth.map((t) => ({ id: t.id, website: t.website.value })), r, follow, DAY); assertEquals(sites.map((s) => [s.id, s.same]), [["c1", true], ["c2", false], ["c3", false]]); assertEquals(unchecked(truth, r, sites), []);
  const s = armScore(truth, r.results.filter((x) => x.arm === "today"), sites); assertEquals([s.website_right, s.website_wrong], [1, 2]);
  assertEquals(score(truth, r, sites).verdict, "stop"); assertEquals(armScore(truth, r.results.filter((x) => x.arm === "today")).website_wrong, 3, "without proof, nothing is forgiven");
});

Deno.test("a proof counts only for its own company and its own two addresses, and only a person can decide the rest", async () => {
  const s = await prove("old-acme.example", "acme.example"); assert(isRight("c1", "https://www.old-acme.example/", "acme.example", [s]));
  for (const [id, a, b] of [["c2", "old-acme.example", "acme.example"], ["c1", "older-acme.example", "acme.example"], ["c1", "old-acme.example", "partner.example"]]) { assert(!isRight(id, a, b, [s])); assert(!wasChecked(id, a, b, [s])); }
  assert(!isRight("c1", "old-acme.example", "acme.example", [{ ...s, proof: null }]), "a hand-made 'same' without proof");
  const open = await prove("acme-fan.example", "acme.example"), d = (x: Partial<NonNullable<SameSite["decision"]>>) => isRight("c1", "acme-fan.example", "acme.example", [{ ...open, decision: { same: true, reason: "the imprint names the same firm", decided_by: "Pat Doe", decided_on: DAY, ...x } }]);
  assert(d({})); assert(!d({ same: false })); assert(!d({ decided_by: "Claude" })); assert(!d({ decided_by: "" })); assert(!d({ reason: "ok" })); assert(!d({ decided_on: "today" })); assert(!byPerson({ reason: "long enough reason", decided_by: "AI reviewer", decided_on: DAY }));
  const kept = await checkWebsites([{ id: "c1", website: "acme.example" }], both({ c1: "acme-fan.example" }), follow, DAY, [{ ...open, decision: { same: true, reason: "the imprint names the same firm", decided_by: "Pat Doe", decided_on: DAY } }]); assertEquals(kept[0].decision?.decided_by, "Pat Doe", "looking again does not lose a person's decision");
});

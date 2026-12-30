// WHAT A PAGE REALLY COST. Firecrawl serves some addresses through paid data providers at 1 to 40
// credits. We refuse them; if one is served anyway, the real price is recorded, never 1 credit.
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { documentCredits, documentsCredits } from "../../../supabase/functions/_shared/firecrawlCostModel.ts";
import { firecrawlPageSource } from "../../../supabase/functions/_shared/lisa/providers.ts";
import { runTool } from "../../../supabase/functions/_shared/toolRegistry.ts";

Deno.test("an ordinary page keeps the published price; a provider's page gets the provider's", () => {
  for (const m of [undefined, null, {}, { statusCode: 200 }, { provider: null }]) assertEquals(documentCredits(m, 1), { credits: 1, basis: "published_rate", provider: null });
  assertEquals(documentCredits({ provider: { id: "apollo", creditsCost: 11 } }, 1), { credits: 11, basis: "provider_reported_credits", provider: "apollo" });
  assertEquals(documentCredits({ provider: { id: "apollo", creditsCost: 11 } }, 5).credits, 15, "a format surcharge is added on top");
  assertEquals(documentCredits({ provider: { id: "a", creditsCost: 0 } }, 1).credits, 0);
  // A provider without a readable price is the documented maximum, not a cheap guess.
  for (const p of ["apollo", {}, { id: "a", creditsCost: "11" }, { creditsCost: -1 }, { creditsCost: NaN }]) assertEquals(documentCredits({ provider: p }, 1).credits, 40, JSON.stringify(p));
  assertEquals(documentsCredits([{ metadata: {} }, { metadata: { provider: { creditsCost: 8 } } }, null], 1), { credits: 10, basis: "provider_reported_credits" });
  assertEquals(documentsCredits([], 1), { credits: 0, basis: "published_rate" });
});

Deno.test("LISA: a social address is never sent, and an unexpected provider price reaches her meter", async () => {
  const sent: string[] = [];
  const src = (metadata: unknown, markdown = "text") => firecrawlPageSource("k", ((_u: string, i: RequestInit) => { sent.push(JSON.parse(String(i.body)).url); return Promise.resolve(new Response(JSON.stringify({ data: { markdown, metadata } }))); }) as unknown as typeof fetch);
  assertEquals((await src({}).fetch("https://www.linkedin.com/company/acme", {})).status, "refused");
  assertEquals(sent.length, 0);
  assertEquals((await src({}).fetch("https://acme.example/news", {})).credits, 1);
  const p = { provider: { id: "p", creditsCost: 21 } };
  assertEquals((await src(p).fetch("https://acme.example/news", {})).credits, 21);
  assertEquals((await src(p, "").fetch("https://acme.example/news", {})).credits, 21);
  assertEquals((await src({ ...p, statusCode: 404 }).fetch("https://acme.example/news", {})).credits, 21);
});

Deno.test("scrape_url: refuses a social address in every mode and records a provider's price", async () => {
  const real = globalThis.fetch, key = Deno.env.get("FIRECRAWL_API_KEY"), sent: string[] = [];
  Deno.env.set("FIRECRAWL_API_KEY", "k");
  let reply: unknown = {};
  globalThis.fetch = ((u: string | URL | Request) => { sent.push(String(u)); return Promise.resolve(new Response(JSON.stringify(reply))); }) as typeof fetch;
  // The bookkeeping client accepts everything and finds nothing.
  const settled: unknown[] = [];
  const db: unknown = new Proxy(() => {}, { get: (_t, k) => k === "then" ? (ok: (v: unknown) => void) => ok({ data: null, error: null }) : k === "rpc" ? rpc : db, apply: () => db });
  const rpc = (fn: string, a: Record<string, unknown>) => { if (fn === "credits_finalize") settled.push(a.p_actual); return Promise.resolve({ data: { ok: true, transaction_id: "t1", balance_after: 5 }, error: null }); };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- a test double
  const run = async (i: unknown) => await runTool("scrape_url", i, { admin: db, agent_slug: "scout", workspace_id: "w" } as any) as { ok: boolean; error?: string; data?: any };
  try {
    for (const x of [{}, { mode: "map" }, { max_pages: 3 }]) {
      const r = await run({ url: "https://www.linkedin.com/in/someone", ...x });
      assertEquals([r.ok, r.error], [false, "social_page_not_read"]);
    }
    assertEquals([sent.filter((u) => u.includes("firecrawl")).length, settled], [0, [0, 0, 0]], "nothing sent, and the user's credit goes back");
    reply = { data: { markdown: "x", metadata: {} } };
    assertEquals((await run({ url: "https://acme.example" })).data.firecrawl_cost.credits, 1);
    reply = { data: { markdown: "x", metadata: { provider: { id: "p", creditsCost: 11 } } } };
    const paid = (await run({ url: "https://acme.example" })).data.firecrawl_cost;
    assertEquals([paid.credits, paid.basis], [11, "provider_reported_credits"]);
    reply = { data: [{ markdown: "x", metadata: { provider: { creditsCost: 8 } } }, { markdown: "y", metadata: {} }] };
    assertEquals((await run({ url: "https://acme.example", max_pages: 2 })).data.firecrawl_cost.credits, 9);
  } finally {
    globalThis.fetch = real;
    if (key === undefined) Deno.env.delete("FIRECRAWL_API_KEY"); else Deno.env.set("FIRECRAWL_API_KEY", key);
  }
});

Deno.test("Company Brain setup: neither the page read nor the site map asks for a social address", async () => {
  const brain = await Deno.readTextFile(new URL("../../../supabase/functions/generate-company-brain-draft/index.ts", import.meta.url));
  assertEquals(brain.match(/if \(!allowedScrapeUrl\(url\)\) return/g)?.length, 2);
});

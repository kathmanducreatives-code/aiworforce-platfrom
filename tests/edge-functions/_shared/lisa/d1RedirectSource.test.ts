// D1 stage 1 (2026-12-19, run plan:613fe2de): Firecrawl news hits came back as
// https://www.google.com/goto?url=<opaque token>, and one was stored as a signal's source_url.
// A redirect is not an original source: it is unwrapped when it carries the publisher URL and
// dropped before it can become a signal when it does not. Offline, $0.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { extract } from "../../../../supabase/functions/_shared/lisa/extract.ts";
import { buildSignals } from "../../../../supabase/functions/_shared/lisa/pipeline.ts";
import { firecrawlSource } from "../../../../supabase/functions/_shared/lisa/providers.ts";
import { isRedirectUrl, originalSourceUrl } from "../../../../supabase/functions/_shared/lisa/sourceQuality.ts";
import type { LisaCategory, WatchSubject } from "../../../../supabase/functions/_shared/lisa/types.ts";
import { brainFrom } from "./lisaFixtures.ts";

const NOW = new Date("2026-12-19T12:00:00Z");
const market = (categories: LisaCategory[]): WatchSubject => ({ kind: "market", domain: null, name: "ICP: Manufacturing", origin: "icp",
  categories, industries: ["Manufacturing"], geographies: ["United States"] } as unknown as WatchSubject);
// The shape seen on the hosted run (token shortened).
const OPAQUE = "https://www.google.com/goto?url=CAES0gEBxCJF17NGcw0I4l6hLnCsQGY8UUl0JwO_3_WDKFZR3MoKvW90&gsessionid=yOIsLyMb";
const TITLE = "PG Technologies is investing nearly 85-million dollars to open a new manufacturing plant in Ohio";

Deno.test("D1 redirect · opaque Google News links are redirects with no recoverable source", () => {
  assert(isRedirectUrl(OPAQUE));
  assert(isRedirectUrl("https://google.com/goto?gsessionid=x&url=CAES"));
  assertEquals(originalSourceUrl(OPAQUE), null);
  assertEquals(originalSourceUrl("https://news.google.com/rss/articles/CBMiXmh0dHBz?oc=5"), null);
});

Deno.test("D1 redirect · a redirect that carries the publisher URL is unwrapped; ordinary pages are untouched", () => {
  assertEquals(originalSourceUrl("https://www.google.com/url?q=https%3A%2F%2Fwww.daytondailynews.com%2Fbusiness%2Fplant&sa=U"),
    "https://www.daytondailynews.com/business/plant");
  assertEquals(originalSourceUrl("https://duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.org%2Fa"), "https://example.org/a");
  // A redirect pointing at another redirect is still not an original source.
  assertEquals(originalSourceUrl(`https://www.google.com/url?q=${encodeURIComponent(OPAQUE)}`), null);
  for (const u of ["https://www.imts.com/read/article-details.cfm?articleid=2414&type=1", "https://www.google.com/about/careers",
    "https://www.facebook.com/wsoctv/posts/1603136371853286/", "https://cloud.google.com/blog/x"]) {
    assertEquals(originalSourceUrl(u), u);
    assert(!isRedirectUrl(u), u);
  }
});

Deno.test("D1 redirect · extract drops a redirect hit before it can become a signal", () => {
  const subject = market(["expansion"]);
  const ex = extract({ url: OPAQUE, title: TITLE, description: TITLE, published_at: null } as never, subject, "expansion");
  assertEquals(ex.observations.length, 0);
  assertEquals(ex.dropped.map((d) => d.reason), ["redirect_not_original"]);
  // The same story at the publisher's own URL still becomes a signal whose source is that URL.
  const ok = extract({ url: "https://www.daytondailynews.com/business/pg-technologies-plant", title: TITLE, description: TITLE, published_at: null } as never, subject, "expansion");
  assertEquals(ok.observations.length, 1);
  const { signals } = buildSignals("ws", subject, ok.observations, brainFrom(), NOW, "lisa_v2_on_demand", "firecrawl");
  assert(signals.every((s) => !isRedirectUrl(s.source_url)), "no redirect source");
});

Deno.test("D1 redirect · the Firecrawl adapter unwraps recoverable news redirects and passes opaque ones on to be dropped", async () => {
  const body = { success: true, creditsUsed: 2, data: {
    news: [{ url: "https://www.google.com/url?q=https%3A%2F%2Fwww.example-news.com%2Fplant", title: "t1" }, { url: OPAQUE, title: "t2" }],
    web: [{ url: "https://www.example-maker.com/news/plant", title: "t3" }] } };
  const f = (() => Promise.resolve(new Response(JSON.stringify(body), { status: 200 }))) as unknown as typeof fetch;
  const r = await firecrawlSource("k", f).search("q", { limit: 10 });
  assertEquals(r.hits.map((h) => h.url), ["https://www.example-news.com/plant", OPAQUE, "https://www.example-maker.com/news/plant"]);
  const subject = market(["expansion"]);
  assertEquals(extract(r.hits[1], subject, "expansion").dropped[0]?.reason, "redirect_not_original");
});

// The same-company proof itself lives in the product (research/sites.ts), so the reference data and the product can
// never disagree about it. This file only adds the free page reader that a person's computer uses.

import { allowedScrapeUrl } from "../../supabase/functions/_shared/firecrawlRequestGuard.ts";
import { type Follow, hostOf } from "../../supabase/functions/_shared/research/sites.ts";

export * from "../../supabase/functions/_shared/research/sites.ts";

export const followPage: Follow = async (url) => {
  const hosts: string[] = [];
  for (let u = url, n = 0; n < 8; n++) {
    if (!/^https?:/.test(u) || !allowedScrapeUrl(u)) return { status: 0, hosts, text: "leads to an address that is not allowed" };
    const h = hostOf(u); if (!h) return { status: 0, hosts, text: "not an address" }; if (hosts.at(-1) !== h) hosts.push(h);
    const a = await fetch(u.replace(/^http:/, "https:"), { redirect: "manual", signal: AbortSignal.timeout(20_000), headers: { "user-agent": "Mozilla/5.0 (compatible; reference-check/1.0)", accept: "text/html,*/*", "accept-language": "en" } }), to = a.headers.get("location");
    if (a.status >= 300 && a.status < 400 && to) { await a.body?.cancel(); u = new URL(to, u).href; continue; }
    if (a.status !== 200) { await a.body?.cancel(); return { status: a.status, hosts, text: "" }; }
    return { status: 200, hosts, text: (await a.text()).slice(0, 3_000_000) };
  }
  return { status: 0, hosts, text: "too many redirects" };
};

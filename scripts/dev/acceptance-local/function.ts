// The UNMODIFIED lead-pipeline edge function on a local port, with every provider simulated.
// Its fetch reaches the local gateway only: Apify and LeadOcean are answered here from fictional data,
// and any other address throws, so no paid call, hosted project or model is reachable.
import { ACTOR_BUILDS } from "../../../supabase/functions/_shared/leadPipeline/actorBuilds.ts";
import { LEADOCEAN_BASE } from "../../../supabase/functions/_shared/discoveryProviders/adapters/leadocean.ts";
import { loPage, loPerson } from "../../../tests/edge-functions/_shared/discoveryProviders/fixtures.ts";
import { fakeApify } from "../atlas-sim/fakeApifyAsync.ts";

const real = globalThis.fetch.bind(globalThis);
const GATEWAY = Deno.env.get("SUPABASE_URL")!;
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(GATEWAY)) throw new Error("local gateway only");

const rec = (slug: string, name: string, site: string) => ({
  id: `li-${slug}`, name, linkedinUrl: `https://www.linkedin.com/company/${slug}`, website: `https://${site}`, description: `${name} makes machined parts.`,
  employeeCount: 85, employeeCountRange: { start: 51, end: 200 }, companyType: "Privately Held",
  locations: [{ headquarter: true, city: "Columbus", country: "US", parsed: { text: "Columbus, United States", countryFull: "United States" } }],
});
/** What the simulated actor returns, by the name or page the pipeline asks for. */
const RECORDS = [
  rec("acme-industrial", "Acme Industrial", "acme-industrial.com"),
  rec("gco-unrelated", "Gco", "acme-industrial.com"), // claims Acme's website: must never be admitted
  rec("borealis-tooling-uk", "Borealis Tooling", "borealis-tooling.co.uk"), // right name, another website
  rec("duneworks", "Duneworks", "duneworks-mfg.com"),
];
const calls: { provider: string; what: string }[] = [];
const apify = fakeApify({
  builds: Object.fromEntries(Object.values(ACTOR_BUILDS).map((b) => [b.actorId, b.build])),
  plan: (_a, input) => {
    const names = (input.searches as string[] | undefined) ?? [], pages = (input.companies as string[] | undefined) ?? [];
    const items = RECORDS.filter((r) => pages.includes(r.linkedinUrl) || names.some((n) => r.name === n || (n === "Acme Industrial" && r.name === "Gco")));
    return { durationS: 2, items, pricing: { "apify-actor-start": 0.00005, "apify-default-dataset-item": 0.004 } };
  },
});
const PEOPLE = [
  { id: "1", name: "Pat One", title: "Founder", company: "Gco", domain: "acme-industrial.com", employees: 134, country: "United States" },
  { id: "2", name: "Sam Two", title: "CEO", company: "Local Data Unit", domain: "acme-industrial.com", employees: 58, country: "United States" },
];
globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (url.startsWith(`${GATEWAY}/`)) return real(input, init);
  if (url.startsWith("https://api.apify.com/")) {
    const body = String(init?.body ?? "");
    if (init?.method === "POST") calls.push({ provider: "apify", what: body.slice(0, 200) });
    if (body.includes("Copperline")) {
      return Promise.resolve(new Response(JSON.stringify({ error: { type: "record-not-found", message: "Actor build was not found" } }), { status: 404 }));
    }
    return apify.fetch(url, init as never);
  }
  if (url.startsWith(`${LEADOCEAN_BASE}/`)) {
    calls.push({ provider: "leadocean", what: String(init?.body ?? "").slice(0, 200) });
    return Promise.resolve(new Response(JSON.stringify(loPage(PEOPLE.map(loPerson))), { headers: { "Content-Type": "application/json" } }));
  }
  calls.push({ provider: "REFUSED", what: new URL(url).host });
  return Promise.reject(new Error(`acceptance-local: refused ${new URL(url).host}`));
}) as typeof fetch;

const serve = Deno.serve.bind(Deno);
Object.defineProperty(Deno, "serve", { value: (handler: (r: Request) => Promise<Response>) =>
  serve({ hostname: "127.0.0.1", port: Number(Deno.env.get("FUNCTION_PORT")), onListen: () => console.log("function ready") },
    (r) => new URL(r.url).pathname === "/__calls" ? Response.json(calls) : handler(r)) });
await import("../../../supabase/functions/lead-pipeline/index.ts");

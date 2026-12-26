// LISA + ATLAS QUALITY BENCHMARK (offline: no network, no provider, no model, no database).
//   deno run --node-modules-dir=none -A scripts/dev/quality-benchmark/run.ts [--before <engine checkout>] [--out <file.json>]
import { hostedScorecard, queryCoverage, replayHits } from "./lisa.ts";
import { HOSTED_ATLAS, routing, simulated } from "./atlas.ts";
globalThis.fetch = (() => { throw new Error("network disabled in the quality benchmark"); }) as typeof fetch;
const arg = (n: string) => { const i = Deno.args.indexOf(n); return i >= 0 ? Deno.args[i + 1] : undefined; };
const root = new URL("../../../", import.meta.url).pathname, before = arg("--before");
const lisa = async (r: string) => ({ replay: await replayHits(r), queries: await queryCoverage(r) });
const result = { version: "quality-1", mode: "OFFLINE: recorded hits, stored records, simulated providers. Not live accuracy.",
  lisa: { hosted: await hostedScorecard(), ...(before ? { before: await lisa(before) } : {}), now: await lisa(root) },
  atlas: { hosted: HOSTED_ATLAS, simulated: await simulated(), routing: routing() } };
const text = JSON.stringify(result, null, 1) + "\n";
const out = arg("--out"); if (out) await Deno.writeTextFile(out, text);
const n = result.lisa.now.replay;
console.log(`hosted: ${result.lisa.hosted.useful}/${result.lisa.hosted.signals} useful, $${result.lisa.hosted.usdPerUseful} each`);
for (const [k, x] of Object.entries({ ...(result.lisa.before ? { before: result.lisa.before.replay } : {}), now: n })) console.log(`replay ${k}: found ${x.recall.found}/${x.recall.of}, small ${x.recallSmall.found}/${x.recallSmall.of}, wrong names ${x.wrongName}, websites ${x.withWebsite}/${x.reported}, high ${JSON.stringify(x.highBand)}, missed ${x.missed.join(", ")}`);
console.log("simulated ATLAS", JSON.stringify(result.atlas.simulated));
for (const r of result.atlas.routing) console.log(`${r.companySearch ? "search on " : "search off"} ${r.reviewOnly ? "review-only" : "strict     "} ${r.request.padEnd(24)} ${r.status} ${r.strategy ?? "-"} ${r.contactsBeforeCheck ? "CONTACTS FIRST" : ""} ${r.steps.map((s) => s.split(".")[1]).join(" > ")} $${r.usd}+${r.records}`);

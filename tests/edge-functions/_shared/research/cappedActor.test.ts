// A configured Apify actor runs only inside a reservation and a price limit. Nothing is sent.
import { assert, assertEquals as same } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { type CappedRun, priceLimit, runCapped } from "../../../../supabase/functions/_shared/research/cappedActor.ts";
import { memoryMeter } from "../../../../supabase/functions/_shared/research/gateway.ts";

const run = (o: Partial<CappedRun> = {}): CappedRun => ({ workspace: "w1", label: "radar", actor: "someone~some-actor", token: "secret-token", input: { searchTerms: ["pumps"] }, maxItems: 25, maxUsd: 0.1, seconds: 60, now: new Date("2027-01-01T10:00:00Z"), ...o });
const world = (answer: () => Response | Promise<Response>, month = 1) => { const sent: { url: string; init: RequestInit }[] = [], clock = { now: run().now }, meter = memoryMeter(month, () => clock.now); return { sent, meter, go: (r: CappedRun) => { clock.now = r.now; return runCapped(r, { meter, fetch: (url, init) => { sent.push({ url, init }); return Promise.resolve(answer()); } }); } }; };
const ok = () => new Response(JSON.stringify([{ a: 1 }, null, [1], "x", { b: 2 }]));

Deno.test("the limit goes to Apify, the token goes in the header, and only objects come back", async () => {
  const t = world(ok), r = await t.go(run()); same(r, { ok: true, rows: [{ a: 1 }, { b: 2 }], usd: 0.1 }); const u = new URL(t.sent[0].url);
  same([u.searchParams.get("maxTotalChargeUsd"), u.searchParams.get("maxItems"), u.searchParams.get("timeout")], ["0.10000", "25", "60"]); assert(!t.sent[0].url.includes("secret-token")); same((t.sent[0].init.headers as Record<string, string>).Authorization, "Bearer secret-token"); same(t.meter.rows[0].held, 0.1);
});
Deno.test("no limit, no token, no credit or a strange actor: not sent", async () => {
  for (const [o, why] of [[{ maxUsd: 0 }, "no_price_limit"], [{ maxUsd: NaN }, "no_price_limit"], [{ maxUsd: 50 }, "no_price_limit"], [{ maxItems: 5000 }, "no_price_limit"], [{ seconds: 9999 }, "no_price_limit"], [{ token: "" }, "not_configured"], [{ actor: "../../users/me" }, "not_configured"], [{ actor: "a~b?token=x" }, "not_configured"]] as const) { const t = world(ok), r = await t.go(run(o)); same([r.ok === false && r.why, t.sent.length, t.meter.rows.length], [why, 0, 0], JSON.stringify(o)); }
  const poor = world(ok, 0.05), r = await poor.go(run()); same([r.ok === false && r.why, poor.sent.length], ["over_the_month", 0]);
});
Deno.test("one attempt: unclear is held at the limit, refused is free, and the same run is not started twice in a day", async () => {
  for (const bad of [() => { throw new Error("gone"); }, () => new Response("x", { status: 500 }), () => new Response("not json")]) { const t = world(bad), r = await t.go(run()), again = await t.go(run()); same([r, again.ok === false && again.why, t.sent.length, t.meter.rows[0].held], [{ ok: false, why: "charge_unclear", usd: 0.1 }, "charge_unclear", 1, 0.1]); }
  for (const status of [401, 402, 403, 404]) { const t = world(() => new Response("{}", { status })); same([await t.go(run()), t.meter.rows[0].held], [{ ok: false, why: "refused", usd: 0 }, 0]); }
  const both = world(ok), many = await Promise.all([both.go(run()), both.go(run()), both.go(run())]); same([many.filter((x) => x.ok).length, both.sent.length], [1, 1]); await both.go(run({ now: new Date("2027-01-02T10:00:01Z") })); same(both.sent.length, 2);
});
Deno.test("a limit that cannot be read is zero", () => { same(["0.25", "5", " 1 ", "", undefined, "1e3", "-1", "9", "unlimited", "0.12345"].map(priceLimit), [0.25, 5, 1, 0, 0, 0, 0, 0, 0, 0]); });

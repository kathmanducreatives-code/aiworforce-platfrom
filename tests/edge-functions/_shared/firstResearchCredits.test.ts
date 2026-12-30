// Ten credits for a new account's first research: once per person, and only when due.
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { FIRST_RESEARCH_PER_DAY, firstResearchOffer, grantFirstResearch, type FirstResearchDeps, type FirstResearchInput } from "../../../supabase/functions/_shared/companyBrainResearch/firstResearchCredits.ts";

const NOW = Date.parse("2026-12-30T10:00:00Z");
function world(o: Partial<FirstResearchDeps> = {}) {
  const w = { grants: [] as string[], person: { id: "p", email_confirmed_at: "2026-12-30T09:00:00Z", created_at: "2026-12-30T09:00:00Z", app_metadata: {} as Record<string, unknown> } };
  const d: FirstResearchDeps = {
    enabled: true, now: () => NOW, hasLedger: (ws) => Promise.resolve(w.grants.includes(ws)), onboarded: () => Promise.resolve(false), grantedSince: () => Promise.resolve(0),
    mark: (_id, m) => { w.person.app_metadata = { first_research: m }; return Promise.resolve(); },
    grant: (ws, amount) => { if (!w.grants.includes(ws)) w.grants.push(ws); return Promise.resolve(amount === 10); }, ...o,
  };
  const i = (ws = "a", role = "owner"): FirstResearchInput => ({ person: w.person, role, workspaceId: ws });
  return { w, d, i };
}

Deno.test("a new owner gets ten, once", async () => {
  const { w, d, i } = world();
  assertEquals([await firstResearchOffer(i(), d), w.grants], [10, []]); // asking grants nothing
  assertEquals([await grantFirstResearch(i(), d), await grantFirstResearch(i(), d), w.grants], [10, 0, ["a"]]);
});
Deno.test("a second workspace, or one made after deleting the first, gets nothing", async () => {
  const { w, d, i } = world();
  await grantFirstResearch(i("a"), d); w.grants = []; // the ledger went with the workspace; the account remembers
  assertEquals([await grantFirstResearch(i("b"), d), w.grants], [0, []]);
});
Deno.test("not due: switched off, not the owner, unconfirmed, older account, used workspace, finished Brain, daily limit", async () => {
  const no = async (o: Partial<FirstResearchDeps>, person = {}, role = "owner") => { const { w, d, i } = world(o); Object.assign(w.person, person); return [await grantFirstResearch(i("a", role), d), w.grants.length, Object.keys(w.person.app_metadata).length]; };
  for (const r of await Promise.all([
    no({ enabled: false }), no({}, {}, "admin"), no({}, {}, "viewer"), no({}, { email_confirmed_at: null }), no({}, { created_at: "2026-11-01T00:00:00Z" }), no({}, { created_at: null }),
    no({ hasLedger: () => Promise.resolve(true) }), no({ onboarded: () => Promise.resolve(true) }), no({ grantedSince: () => Promise.resolve(FIRST_RESEARCH_PER_DAY) }),
    no({ hasLedger: () => Promise.reject(new Error("down")) }),
  ])) assertEquals(r, [0, 0, 0]);
});
Deno.test("no mark, no money; and an interrupted grant can finish in the same workspace only", async () => {
  const a = world({ mark: () => Promise.reject(new Error("down")) });
  assertEquals([await grantFirstResearch(a.i(), a.d), a.w.grants], [0, []]);
  const b = world(); const grant = b.d.grant; b.d.grant = () => Promise.reject(new Error("down"));
  assertEquals(await grantFirstResearch(b.i("a"), b.d), 0);
  b.d.grant = grant;
  assertEquals([await grantFirstResearch(b.i("b"), b.d), await grantFirstResearch(b.i("a"), b.d), b.w.grants], [0, 10, ["a"]]);
});

// D1 · the Signals card offers "Qualify with ATLAS" only where the server's hand-off can pass, and the
// plan/run bodies carry the canonical signal id the server rebuilds the hand-off from.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { atlasHandoffOffer } from "../../src/lib/signalAtlasHandoff.ts";
import { planStrategy, runStrategy, type Invoke } from "../../src/lib/strategyDiscovery.ts";
import { parseStrategyRequest } from "../../supabase/functions/_shared/leadPipeline/service.ts";

const SIG = "6F2B1C3D-0000-4000-8000-00000000AB01";
const base = { store: "signal_events", id: SIG, company: "Brightline Machining", typeLabel: "Expansion", isFixture: false, prospectTone: "unknown" };

Deno.test("offer: canonical, real, named, not a confirmed mismatch → one-company qualify plan", () => {
  assertEquals(atlasHandoffOffer(base), {
    signalId: SIG.toLowerCase(),
    query: "Qualify Brightline Machining against our ICP after its expansion signal",
    messageId: `signal-${SIG.toLowerCase()}`,
  });
});

Deno.test("offer: never for a legacy radar row, a fixture, a confirmed mismatch, an unnamed company or a malformed id", () => {
  assertEquals(atlasHandoffOffer({ ...base, store: "radar_signals" }), null);
  assertEquals(atlasHandoffOffer({ ...base, isFixture: true }), null);
  assertEquals(atlasHandoffOffer({ ...base, prospectTone: "mismatch" }), null);
  assertEquals(atlasHandoffOffer({ ...base, company: "  " }), null);
  assertEquals(atlasHandoffOffer({ ...base, company: null }), null);
  assertEquals(atlasHandoffOffer({ ...base, id: "not-a-uuid" }), null);
});

Deno.test("plan and run bodies carry signal_id, the server parses it, and a plan without one is unchanged", async () => {
  const sent: Record<string, unknown>[] = [];
  const planBody = { status: "ready", plan: { status: "ready", strategy: "leadocean_only", steps: [], estimate: { apifyUsd: 0, leadoceanRecords: 5 }, planHash: "h1", rationale: [] }, approval_token: "tok" };
  const invoke: Invoke = async <T,>(_n: string, b: unknown) => { sent.push(b as Record<string, unknown>); return { data: planBody as T, error: null }; };
  const offer = atlasHandoffOffer(base)!;
  const req = { workspaceId: "b808bdab-224a-4dff-84e1-35273cd2b2d7", messageId: offer.messageId, query: offer.query, choice: "auto" as const, requestedCount: 1, signalId: offer.signalId };
  const p = await planStrategy(invoke, req);
  assert(p.ok);
  await runStrategy(invoke, req, p.value);
  const [plan, run] = sent;
  assertEquals([plan.signal_id, run.signal_id], [offer.signalId, offer.signalId], "the same signal on plan and run");
  assertEquals([parseStrategyRequest(plan)!.signalId, parseStrategyRequest(run)!.signalId], [offer.signalId, offer.signalId]);
  assertEquals(parseStrategyRequest(plan)!.requestedCount, 1, "one company");
  sent.length = 0;
  await planStrategy(invoke, { ...req, signalId: null });
  assertEquals("signal_id" in sent[0], false, "no signal → no signal_id sent (chat discovery unchanged)");
});

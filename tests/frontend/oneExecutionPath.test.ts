// ONE EXECUTION PATH (2026-12-01): when the discovery panel is on a mission card, its plan
// (limits, provider isolation, signed approval) is the only way to run; the legacy Start that sent
// the request to orchestrate outside that plan is withdrawn and the card says it is planning only.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { strategyDiscoveryActive } from "../../src/lib/strategyDiscoveryMock.ts";

Deno.test("the panel owns execution exactly when it renders: flag on (or a dev simulation) and a request", () => {
  assertEquals(strategyDiscoveryActive("Find 5 companies", { VITE_STRATEGY_DISCOVERY: "true" }), true);
  assertEquals(strategyDiscoveryActive("Find 5 companies", { DEV: true, VITE_STRATEGY_DISCOVERY_MOCK: "server" }), true);
  assertEquals(strategyDiscoveryActive("Find 5 companies", {}), false, "flag off: the legacy card keeps its Start");
  assertEquals(strategyDiscoveryActive("  ", { VITE_STRATEGY_DISCOVERY: "true" }), false);
  assertEquals(strategyDiscoveryActive("Find 5 companies", { VITE_STRATEGY_DISCOVERY_MOCK: "server" }), false, "a production build never simulates");
});

Deno.test("the mission card withdraws Start while the panel owns execution, and says it is planning only", () => {
  const src = Deno.readTextFileSync(new URL("../../src/components/chat/workspace/bubbles/WorkflowConfirmationCard.tsx", import.meta.url));
  assert(/const discoveryOwnsRun = !!mission && !!messageId && strategyDiscoveryActive\(originalRequest\)/.test(src));
  assert(/if \(discoveryOwnsRun\) return;/.test(src), "handleStart refuses while the panel owns execution");
  assert(/\{!discoveryOwnsRun && <Button/.test(src), "the Start button is not rendered");
  assert(/data-testid="planning-only"/.test(src), "the planning-only state is shown");
  assert(/!discoveryOwnsRun && <ProviderDiscoveryPanel/.test(src), "no competing provider panel");
  assert(/data-testid="spend-in-plan"/.test(src), "spend is stated once, by the plan");
});

Deno.test("the planning-only note sits above the discovery panel it points to, and the closed panel names no provider", () => {
  const card = Deno.readTextFileSync(new URL("../../src/components/chat/workspace/bubbles/WorkflowConfirmationCard.tsx", import.meta.url));
  const note = card.indexOf('data-testid="planning-only"');
  const panel = card.indexOf("<StrategyDiscoveryPanel ");
  assert(note > 0 && panel > 0 && note < panel, "the note renders directly before the panel");
  assert(/Open the discovery plan below/.test(card), "the note points down to the panel");
  assert(!/Review the discovery plan below/.test(card), "the old copy pointed below the panel, at nothing");
  assert(/Spend: set and approved in the discovery plan above/.test(card), "the spend line follows the panel, so it points up");
  const panelSrc = Deno.readTextFileSync(new URL("../../src/components/discovery/StrategyDiscoveryPanel.tsx", import.meta.url));
  assert(/data-testid="strategy-discovery-open"/.test(panelSrc));
  assert(!/Discover with Apify \/ LeadOcean/.test(panelSrc), "a fixed provider pair read as if 'LeadOcean only' were ignored");
});

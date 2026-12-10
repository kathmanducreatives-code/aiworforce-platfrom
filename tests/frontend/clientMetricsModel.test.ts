// Stage F — Client Metrics shows only numbers it has. Missing values are "—", never 0 or "$N/A".
import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  clientAverages, clientTotals, fastestToFill, formatDays, formatMoney, topByPlacements,
  type ClientMetric,
} from "../../src/lib/clientMetricsModel.ts";

const c = (id: string, placements: number, avgTimeToFill: number | null, costPerHire: number | null, activePositions = 0): ClientMetric =>
  ({ id, clientName: id.toUpperCase(), placements, avgTimeToFill, costPerHire, activePositions });

Deno.test("per-client averages skip placements without the value", () => {
  assertEquals(clientAverages([]), { avgTimeToFill: null, costPerHire: null });
  assertEquals(clientAverages([{ time_to_fill_days: 10, cost_per_hire: null }, { time_to_fill_days: null, cost_per_hire: "3000" }, { time_to_fill_days: 20, cost_per_hire: 0 }]),
    { avgTimeToFill: 15, costPerHire: 3000 });
});

Deno.test("totals are placement-weighted and ignore clients without data", () => {
  const t = clientTotals([c("a", 3, 10, 4000, 2), c("b", 1, 30, null, 0), c("new", 0, null, null, 1)]);
  assertEquals(t.placements, 4);
  assertEquals(t.avgTimeToFill, 15, "(10*3 + 30*1) / 4; the new client is not a 0-day fill");
  assertEquals(t.avgCostPerHire, 4000, "only placements that carry a cost");
  assertEquals([t.activePositions, t.clientsHiring], [3, 2]);
  assertEquals(clientTotals([c("new", 0, null, null)]).avgCostPerHire, null);
});

Deno.test("leaderboards never rank missing data and never mutate the table's order", () => {
  const list = [c("new", 0, null, null), c("slow", 2, 40, null), c("fast", 5, 12, null)];
  const before = list.map((x) => x.id);
  assertEquals(fastestToFill(list).map((x) => x.id), ["fast", "slow"]);
  assertEquals(topByPlacements(list).map((x) => x.id), ["fast", "slow"]);
  assertEquals(list.map((x) => x.id), before);
});

Deno.test("formatting: missing is an em dash, never $N/A", () => {
  assertEquals(formatMoney(null), "—");
  assertEquals(formatMoney(12400), "$12,400");
  assertEquals([formatDays(null), formatDays(1), formatDays(9)], ["—", "1 day", "9 days"]);
});

Deno.test("the page renders from the model and carries no invented claims", () => {
  const page = Deno.readTextFileSync(new URL("../../src/pages/ClientMetrics.tsx", import.meta.url));
  assert(!page.includes("N/A"), "no $N/A");
  assert(!page.includes("Fast turnaround"), "no badge that claims speed regardless of data");
  assert(!/clients\s*\n?\s*\.sort\(/.test(page), "no in-place sort of state during render");
  assert(page.includes("<PageHeader") && page.includes("ag-glass"), "shared header and surface");
  assert(page.includes('role="alert"') && page.includes("could not be loaded"), "a failed load says so instead of showing an empty list");
  assert(!/#[0-9A-Fa-f]{6}\b/.test(page), "colours come from tokens");
});

// THE STORED DISCOVERY RANK IS AN OUTREACH ORDER, NEVER COMPANY FIT (SHARED_CONTRACT.md section 4).
// It may order a list; it may not decide, qualify, colour or describe a company.
/* eslint-disable @typescript-eslint/no-explicit-any -- hand-built rows, not the full LeadRow */
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { deriveLeadDecisionState, OUTREACH_RANGES, outreachRange, outreachRangeLabel, sortRows } from "../../src/lib/leadLibrary/leadDecisionState.ts";

import { buildLeadCard, isOutreachOrder } from "../../src/lib/workbench/leadCard.ts";
import { EMPTY_WORKBENCH_FILTERS, filterChips } from "../../src/lib/workbench/leadFilters.ts";
import { WORKBENCH_EXPORT_COLUMNS } from "../../src/lib/workbench/leadExport.ts";

const src = { discoveryMethod: "lead_pipeline:leadocean", sourceType: "note", headline: "h" };
const row = (over: any = {}): any => ({
  id: "a1", accountStatus: "new", engagementStatus: "not_contacted", contactReadiness: "missing", sources: [], alternateRecipients: [],
  selectedRecipient: null, opener: null, lastActivity: null, updatedAt: null, tags: [], lists: [], strongestSource: src, fitScore: null, ...over,
});

Deno.test("the ranges are numbers and never quality words", () => {
  assertEquals([85, 65, 45, 20, 0, null].map(outreachRange), ["80-100", "60-79", "40-59", "0-39", "0-39", "none"]);
  for (const r of OUTREACH_RANGES) assert(!/strong|good|soft|poor|fit/i.test(outreachRangeLabel(r)), r);
});

Deno.test("changing only the score never changes the decision, stage, next action or reason", () => {
  for (const accountStatus of ["new", "researching", "qualified", "disqualified", "soft_mismatch", "archived"]) {
    for (const strongestSource of [src, null]) {
      const seen = new Set([null, 0, 20, 45, 65, 95].map((fitScore) => JSON.stringify(deriveLeadDecisionState(row({ fitScore, accountStatus, strongestSource })))));
      assertEquals(seen.size, 1, `${accountStatus}: ${[...seen].join("\n")}`);
    }
  }
});

Deno.test("recommended order: decision first; the outreach order only breaks ties", () => {
  const rows = [
    row({ id: "founder-with-phone", fitScore: 95 }),
    row({ id: "qualified-low", fitScore: 12, accountStatus: "qualified" }),
    row({ id: "unranked", fitScore: null }),
    row({ id: "low", fitScore: 10 }),
  ];
  const states = new Map(rows.map((r) => [r.id, deriveLeadDecisionState(r)]));
  assertEquals(sortRows(rows, states, "recommended").map((r) => r.id), ["qualified-low", "founder-with-phone", "low", "unranked"]);
  assertEquals(sortRows(rows, states, "outreach").map((r) => r.id), ["founder-with-phone", "qualified-low", "low", "unranked"]);
});

Deno.test("the library and the company desk never call the number fit, and the stored field keeps its name", async () => {
  const read = (p: string) => Deno.readTextFile(new URL(`../../src/${p}`, import.meta.url));
  for (const p of ["components/leads/library/FilterBar.tsx", "components/leads/library/Toolbar.tsx", "components/leads/library/LeadTable.tsx", "components/leads/desk/CompanyInbox.tsx", "components/leads/desk/CompanyIntelPanel.tsx", "lib/leadLibrary/leadDecisionState.ts", "lib/leadLibrary/companyRecord.ts", "lib/leadLibrary/types.ts"]) {
    const code = await read(p);
    for (const old of [/Account fit/, /Strongest fit/, /(Strong|Good|Soft|Poor) fit/, /fitBand/i, /fitTier/i, />Fit</, /`Fit \$/]) assert(!old.test(code), `${p}: ${old}`);
  }
  assert((await read("components/leads/library/FilterBar.tsx")).includes('label: "Outreach order"'));
  assert((await read("lib/leadLibrary/canonicalLeadView.ts")).includes("representative?.fit_score"));
});

Deno.test("the chat table: a discovery lead's number is an order, never a match; analyst-scored rows keep their band", () => {
  const found: any = { company_name: "Acme", fit_score: 92, raw: { raw: { agentory_pipeline: { rank: { score: 92 } } } } };
  const scored: any = { company_name: "Beta", fit_score: 92, raw: { raw: { analyst_verdict: "x" } } };
  assertEquals([isOutreachOrder(found), buildLeadCard(found).fit, buildLeadCard(found).fitLabel], [true, 92, "Outreach order"]);
  assertEquals([isOutreachOrder(scored), buildLeadCard(scored).fitLabel], [false, "Strong match"]);
  assertEquals(buildLeadCard({ ...found, fit_score: null }).fitLabel, null);
  const f = { ...EMPTY_WORKBENCH_FILTERS, minFit: 60 };
  assertEquals([filterChips(f, "Order")[0].label, filterChips(f)[0].label], ["Order 60+", "Fit 60+"]);
  const col = WORKBENCH_EXPORT_COLUMNS.find(([h]) => h === "Qualification score")!;
  assertEquals([col[2](found), col[2](scored), col[2]({ ...found, final_overall_fit: 81 })], ["", 92, 81], "the export never calls the order a qualification score");
});

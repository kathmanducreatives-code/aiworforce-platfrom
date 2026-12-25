// RUN FAILURE REPORTING + OBSERVATION CLOCK (offline, $0). The reason/redaction unit tests are
// Account 2's (providerFailureReason.test.ts); these cover the lookup end and graph freshness.
//
// 1. The D1 AmericanMaid run (2026-12-23) was refused by Apify at its start; the ledger held $0, but
//    the run report said only "company lookup failed (ApifyRefusal); counted at its worst case" —
//    the cause was lost and the report disagreed with the ledger. A refusal before any start now
//    costs $0 and keeps its message.
// 2. Observation authority was judged by the wall clock, so fixtures expired on a calendar date.
//    It is now judged as of `observed_at`; the evidence graph still judges freshness at its `now`.
import { assert, assertEquals, assertFalse, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { ApifyRefusal } from "../../../../supabase/functions/_shared/leadPipeline/apifyInvoker.ts";
import { lookupNamedCompanies } from "../../../../supabase/functions/_shared/leadPipeline/namedCompanyLookup.ts";
import type { ActorInvoker } from "../../../../supabase/functions/_shared/discoveryProviders/adapters/apify.ts";
import { observationFromCompany, type ObservationContext } from "../../../../supabase/functions/_shared/candidateObservation.ts";
import { buildCompanyEvidenceGraph, isStale } from "../../../../supabase/functions/_shared/evidenceGraph.ts";
import { normalizeLinkedInCompanyEnriched } from "../../../../supabase/functions/_shared/hiringActorNormalizers.ts";

const NOW = new Date("2026-12-23T12:00:00Z");

Deno.test("the named-company lookup reports a refused start at $0 with its cause (the AmericanMaid run shape)", async () => {
  const invoke: ActorInvoker = async () => { throw new ApifyRefusal("apify refused the start (409): execution_failed"); };
  const out = await lookupNamedCompanies([{ name: "AmericanMaid" }], invoke, { maxUsd: 0.25, now: NOW, idPrefix: "t" });
  assertEquals(out.spentUsd, 0);
  assertStringIncludes(out.stopped!, "apify refused the start (409): execution_failed");
  assertStringIncludes(out.stopped!, "nothing was charged");
  assertEquals(out.companies, []);
});

Deno.test("observation authority is judged as of observed_at: an old fixture is still a valid observation of its day", () => {
  const observed = "2026-09-24T12:00:00.000Z";
  const ctx: ObservationContext = { capability: "company_enrichment", actor_key: "apify_linkedin_company_details", provider: "apify", route_id: null,
    plan_version: null, provider_call_id: "pc", mission_id: "m", observed_at: observed };
  const company = normalizeLinkedInCompanyEnriched({ name: "Prairie Metalworks", website: "https://prairiemetal.com", employeeCount: 40,
    linkedinUrl: "https://www.linkedin.com/company/prairie-metalworks", industry: "Machinery Manufacturing" });
  const ev = observationFromCompany(company, ctx).evidence;
  assert(ev.length > 0);
  // As of the day it was observed, nothing it says is stale …
  for (const e of ev) assertFalse(isStale(e, new Date(observed)), `${e.evidence_id} stale at its own observation`);
  // … and the graph, judged months later, marks the time-limited claims stale (freshness still enforced).
  const LATER = new Date("2027-01-15T00:00:00Z");
  const later = buildCompanyEvidenceGraph("prairiemetal.com", ev, { now: LATER });
  const limited = ev.filter((e) => e.valid_until !== null);
  assert(limited.length > 0, "at least one claim has a validity window");
  for (const e of limited) assert(isStale(e, LATER), `${e.evidence_id} valid_until ${e.valid_until} is past at ${LATER.toISOString()}`);
  assert(JSON.stringify(later).includes("stale"), "the graph reports staleness at its own now");
});

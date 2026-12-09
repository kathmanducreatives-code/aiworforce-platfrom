// Northwind as the LISA Firecrawl pilot workspace (2026-12-02): plan readiness and run-time source selection
// are decided PER WORKSPACE, so enabling LISA's own Firecrawl key for Northwind changes nothing for the
// Fixture Lab (synthetic only) and nothing for ATLAS (which reads only LISA_FIXTURE_WORKSPACES).
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { lisaPlanReadiness, selectLisaSource } from "../../../../supabase/functions/_shared/lisa/fixtureMode.ts";
import { providerReadiness } from "../../../../supabase/functions/_shared/lisa/providers.ts";

const NORTHWIND = "b808bdab-224a-4dff-84e1-35273cd2b2d7";
const FIXTURE = "88def1a7-a9b8-4445-9ea1-f42aece359bb";
const TODAY = { LISA_V2_ENABLED: "true", LISA_V2_WORKSPACES: FIXTURE, LISA_FIXTURE_MODE: "true", LISA_FIXTURE_WORKSPACES: FIXTURE };
const PILOT = { ...TODAY, LISA_V2_WORKSPACES: `${FIXTURE},${NORTHWIND}`, LISA_PROVIDER_WORKSPACES: NORTHWIND, LISA_FIRECRAWL_API_KEY: "k",
  LISA_RUN_MAX_REQUESTS: "12", LISA_RUN_MAX_USD: "1.00", LISA_RUN_MAX_CANDIDATES: "30" };
const env = (m: Record<string, string>) => (k: string) => m[k];

Deno.test("today: a Northwind plan is NOT labelled fixture mode (it used to be, from the project-wide flag)", () => {
  assertEquals(lisaPlanReadiness(env(TODAY), NORTHWIND), { lisa: false, fixture_mode: false, source_reading: false });
  assertEquals(lisaPlanReadiness(env(TODAY), FIXTURE), { lisa: true, fixture_mode: true, source_reading: false });
});

Deno.test("pilot settings: Northwind plans and runs are live Firecrawl; the Fixture Lab stays synthetic-only", () => {
  assertEquals(lisaPlanReadiness(env(PILOT), NORTHWIND), { lisa: true, fixture_mode: false, source_reading: false });
  const nw = selectLisaSource(env(PILOT), NORTHWIND);
  assert(nw.ok && nw.mode === "provider");
  assertEquals(lisaPlanReadiness(env(PILOT), FIXTURE), { lisa: true, fixture_mode: true, source_reading: false });
  const fx = selectLisaSource(env(PILOT), FIXTURE);
  assert(fx.ok && fx.mode === "fixture", "the Fixture Lab never reaches the live provider");
  const st = providerReadiness(PILOT, false, NORTHWIND);
  assertEquals([st.search.state, st.jobs.state], ["available", "disabled"], "no Apify");
});

Deno.test("the shared FIRECRAWL_API_KEY alone never enables LISA anywhere", () => {
  const shared = { ...TODAY, FIRECRAWL_API_KEY: "shared", LISA_V2_WORKSPACES: `${FIXTURE},${NORTHWIND}`, LISA_PROVIDER_WORKSPACES: NORTHWIND };
  assertEquals(lisaPlanReadiness(env(shared), NORTHWIND).lisa, false);
  assertEquals(selectLisaSource(env(shared), NORTHWIND).ok, false);
});

Deno.test("a key without Northwind in LISA_PROVIDER_WORKSPACES runs nothing there", () => {
  const unlisted = { ...PILOT, LISA_PROVIDER_WORKSPACES: "" };
  assertEquals(lisaPlanReadiness(env(unlisted), NORTHWIND).lisa, false);
  assertEquals(selectLisaSource(env(unlisted), NORTHWIND).ok, false);
});

Deno.test("ATLAS isolation: lead-pipeline's synthetic set comes only from LISA_FIXTURE_WORKSPACES / ATLAS_SYNTHETIC_ONLY_WORKSPACES", () => {
  const src = Deno.readTextFileSync(new URL("../../../../supabase/functions/lead-pipeline/index.ts", import.meta.url));
  assert(/env\("LISA_FIXTURE_WORKSPACES"\)/.test(src) && /env\("ATLAS_SYNTHETIC_ONLY_WORKSPACES"\)/.test(src));
  assert(!/LISA_(PROVIDER_WORKSPACES|V2_WORKSPACES|FIRECRAWL_API_KEY)/.test(src), "lead-pipeline never reads the pilot settings");
});

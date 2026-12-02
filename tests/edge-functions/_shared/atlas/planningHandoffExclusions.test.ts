// CHAT SIGNAL → ATLAS PLANNING HANDOFF uses the EFFECTIVE canonical exclusions (2026-12-02).
//
// Defect: pilot-chat built the planning handoff from `contract.exclusions.industries` — approved
// MEMORY only — so a PROFILE-excluded industry (Northwind: Consumer retail) passed the handoff while
// the qualification check rejected it. The handoff now reads the same `exclusion_refs` (profile +
// approved memory, with provenance), each kind to its own matcher. Real loader → atlasView → handoff.
import { assert, assertEquals, assertFalse, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { loadCompanyBrainContext } from "../../../../supabase/functions/_shared/companyBrainContextLoader.ts";
import { atlasView } from "../../../../supabase/functions/_shared/companyBrainAgentViews.ts";
import { handoffScopeOf, planningHandoff } from "../../../../supabase/functions/_shared/specialistTurns.ts";
import type { CanonicalSignalRow } from "../../../../supabase/functions/_shared/signalHandoff.ts";
import { KESTREL_ROW } from "../../_helpers/kestrelFixture.ts";

const WS = "b808bdab-224a-4dff-84e1-35273cd2b2d7";
const NOW = new Date("2026-12-02T12:00:00Z");
type Row = Record<string, unknown>;

function db(tables: Record<string, Row[]>) {
  return {
    from(t: string) {
      let rows = [...(tables[t] ?? [])];
      // deno-lint-ignore no-explicit-any
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const q: any = {
        select: () => q, order: () => q, limit: () => q,
        eq: (c: string, v: unknown) => { rows = rows.filter((r) => r[c] === v); return q; },
        in: (c: string, vs: unknown[]) => { rows = rows.filter((r) => vs.includes(r[c])); return q; },
        then: (res: (v: unknown) => unknown) => Promise.resolve({ data: rows, error: null }).then(res),
      };
      return q;
    },
  };
}

/** Northwind's shape: profile excludes Consumer retail (+ company types); approved memory excludes Crypto. */
const TABLES = {
  company_brain: [{ workspace_id: WS, onboarding_completed: true, updated_at: "2026-11-01T00:00:00Z",
    profile: { schema_version: 2, company: { name: "Northwind (fictional)" },
      target_customer: { industries: ["Manufacturing", "Logistics"], geography: ["United States"], company_size: { min: 20, max: 500 },
        disqualifiers: { industries: ["Consumer retail"], company_types: ["Agency", "Non-profit"], domains: [], keywords: [], titles: [] } } } }],
  company_brain_memory: [{ id: "mem-crypto", workspace_id: WS, kind: "preference", category: "exclusions", fact_key: "exclusion.industry:crypto",
    scope: "workspace", scope_ref: null, value_type: "object", value: { type: "industry", value: "Crypto" }, version: 1,
    source_type: "user_provided", verification_status: "user_confirmed", confidence: "high", lifecycle_status: "active",
    persistence: "permanent", approval_status: "approved", created_by_kind: "user", updated_at: "2026-11-05T00:00:00Z" }],
};

async function contract() {
  const r = await loadCompanyBrainContext(db(TABLES) as never, WS, { skipMembershipCheck: true, now: NOW });
  assert(r.ok && r.context, "the real loader builds the canonical context");
  return atlasView(r.context, NOW);
}

const signal = (name: string, domain: string, industry: string): CanonicalSignalRow => ({
  ...(KESTREL_ROW as unknown as CanonicalSignalRow), workspace_id: WS, subject_key: domain,
  normalized_value: { ...(KESTREL_ROW.normalized_value as Record<string, unknown>), company_name: name, company_domain: domain, company_industry: industry },
});

Deno.test("a PROFILE-excluded industry entering the chat signal handoff is refused, with its provenance", async () => {
  const c = await contract();
  const h = planningHandoff(signal("Harbor Outlet Stores", "harbor-outlet.example.test", "Consumer Retail"), WS, c);
  assertFalse(h.ok, "Consumer retail is excluded by the profile: no discovery handoff");
  if (!h.ok) {
    assertEquals(h.reason, "excluded");
    assertStringIncludes(h.detail, "excluded industry Consumer retail");
    assertStringIncludes(h.detail, "Company Brain profile");
  }
});

Deno.test("an APPROVED-MEMORY industry exclusion is refused too, naming the memory (crypto = cryptocurrency)", async () => {
  const h = planningHandoff(signal("Ledgerline", "ledgerline.example.test", "Cryptocurrency"), WS, await contract());
  assertFalse(h.ok);
  if (!h.ok) assertStringIncludes(h.detail, "approved memory mem-crypto");
});

Deno.test("company-type exclusions are NOT flattened into industries; an in-ICP company passes with exclusions checked", async () => {
  const c = await contract();
  const scope = handoffScopeOf(c)!;
  assertEquals(scope.excluded_industries!.map((x) => x.toLowerCase()).sort(), ["consumer retail", "crypto"]);
  assertFalse(scope.excluded_industries!.some((x) => /agency|non-profit/i.test(x)), "company types keep their own kind");
  assert(scope.refs.some((r) => r.kind === "company_type" && r.value === "Agency" && r.source === "profile"), "company types are preserved with provenance");
  const ok = planningHandoff(signal("Kestrel Fixture Fabrication", "kestrel-fixture.example.test", "Manufacturing"), WS, c);
  assert(ok.ok);
  if (ok.ok) {
    assertEquals(ok.handoff.exclusion_check.checked, true);
    assertEquals(ok.handoff.recommended_discovery_action.mode, "dry_run_only", "the fixture stays dry-run only");
  }
});

Deno.test("no Brain contract: the handoff says exclusions were NOT checked (never 'checked, none matched')", () => {
  const h = planningHandoff(signal("Kestrel Fixture Fabrication", "kestrel-fixture.example.test", "Manufacturing"), WS, null);
  assert(h.ok);
  if (h.ok) assertEquals(h.handoff.exclusion_check.checked, false);
});

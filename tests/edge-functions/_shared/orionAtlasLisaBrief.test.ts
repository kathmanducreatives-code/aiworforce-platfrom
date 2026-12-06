// ORION's brief over ATLAS discovery leads and LISA market signals:
//  - an ATLAS lead is "verified" only when ATLAS verified it; otherwise it is never called qualified;
//  - a LISA signal about a company in the Lead Library backs that lead even without an account link;
//  - the next steps name the agent that does them (ATLAS verify / research, LYRA draft), each opening
//    the place where that agent's own approval gate lives, each with its evidence.
import { assert, assertEquals, assertFalse, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { atlasVerification, collectExecutiveContext } from "../../../supabase/functions/_shared/executiveBriefContext.ts";
import { synthesizeExecutiveBrief, renderExecutiveBriefMarkdown } from "../../../supabase/functions/_shared/executiveBrief.ts";

const A = "b808bdab-224a-4dff-84e1-35273cd2b2d7";
const NOW = new Date("2026-12-06T08:00:00.000Z");
const day = (d: number) => new Date(NOW.getTime() - d * 86_400_000).toISOString();
type Row = Record<string, unknown>;

function fakeDb(tables: Record<string, Row[]>) {
  return {
    from(table: string) {
      let rows = [...(tables[table] ?? [])];
      const q = {
        select() { return q; },
        eq(c: string, v: unknown) { rows = rows.filter((r) => r[c] === v); return q; },
        in(c: string, vs: unknown[]) { rows = rows.filter((r) => vs.includes(r[c])); return q; },
        gte(c: string, v: string) { rows = rows.filter((r) => String(r[c] ?? "") >= v); return q; },
        order() { return q; },
        limit(n: number) { rows = rows.slice(0, n); return q; },
        then(res: (v: { data: unknown; error: unknown }) => unknown) { return Promise.resolve({ data: rows, error: null }).then(res); },
      };
      return q;
    },
  };
}

// PostgREST returns the JSON-path selects under their aliases; the fake rows carry them the same way.
const lead = (id: string, acc: string, extra: Row = {}) => ({ id, workspace_id: A, account_id: acc, status: "new", fit_score: 0.7, lead_type: "lead_pipeline",
  atlas_qualification: "pending", atlas_verdict: null, created_at: day(3), updated_at: day(1), ...extra });

function world(): Record<string, Row[]> {
  return {
    company_brain: [{ workspace_id: A, onboarding_completed: true, profile: { company: { name: "Northwind" }, who_we_sell_to: "US manufacturers", icp: { industries: ["Manufacturing"] }, goals: ["win manufacturers expanding capacity"] } }],
    accounts: [
      { id: "acc-1", workspace_id: A, name: "Kettle Valve Works", industry: "Manufacturing" },
      { id: "acc-2", workspace_id: A, name: "Harbor Fabrication Inc.", industry: "Manufacturing" },
      { id: "acc-3", workspace_id: A, name: "Maple Goods", industry: "Manufacturing" },
    ],
    lead_candidates: [
      lead("lead-1", "acc-1"),
      lead("lead-2", "acc-2"),
      lead("lead-3", "acc-3", { atlas_verdict: "qualified", atlas_qualification: "eligible", status: "qualified", atlas_verified_at: day(1) }),
    ],
    signal_events: [
      // LISA market signals carry no account: the company is named.
      { id: "sig-1", workspace_id: A, account_id: null, signal_type: "expansion", lifecycle_status: "active", confidence: "high", provider: "firecrawl",
        source_url: "https://news.example/harbor-plant", occurred_at: day(2), created_at: day(2), dedupe_key: "e1",
        normalized_value: { title: "Harbor Fabrication to open new plant in Ohio", company_name: "Harbor Fabrication",
          lisa: { verification: { level: "corroborated", independent_sources: 2 }, relevance: { why_it_matters: "A new plant needs suppliers.", score: 80 } } } },
      { id: "sig-2", workspace_id: A, account_id: null, signal_type: "funding", lifecycle_status: "active", confidence: "high", provider: "firecrawl",
        source_url: "https://news.example/oak", occurred_at: day(1), created_at: day(1), dedupe_key: "e2",
        normalized_value: { title: "Oak Precision raises $20M to expand production", company_name: "Oak Precision",
          lisa: { verification: { level: "corroborated", independent_sources: 2 }, relevance: { why_it_matters: "Capital for new lines.", score: 75 } } } },
    ],
    content_item: [], approvals: [], task_plans: [], tasks: [],
  };
}

Deno.test("atlasVerification: verified only on ATLAS's own verdict; other lead types unchanged", () => {
  assertEquals(atlasVerification({ lead_type: "lead_pipeline", atlas_verdict: "qualified" })?.verification, "verified");
  assertEquals(atlasVerification({ lead_type: "lead_pipeline", atlas_verdict: "pending", atlas_qualification: "eligible", status: "qualified" })?.verification, "pending");
  assertEquals(atlasVerification({ lead_type: "lead_pipeline", atlas_qualification: "pending" })?.verification, "pending");
  assertEquals(atlasVerification({ lead_type: "manual" }), null);
});

Deno.test("ORION never calls unverified ATLAS leads qualified; names the verification step and who does it", async () => {
  const ctx = await collectExecutiveContext(fakeDb(world()), A, { now: NOW });
  const b = synthesizeExecutiveBrief(ctx);
  assertStringIncludes(b.summary, "3 leads (1 verified, 2 awaiting verification)");
  assertFalse(/qualified lead/.test(b.summary));
  const kettle = ctx.leads.find((l) => l.id === "lead-1")!;
  assert(kettle.reasons.some((r) => r.includes("not verified yet")));
  assert(kettle.reasons.some((r) => r.includes("provider-reported industry")));
  assertEquals(kettle.source_confidence, "low");
  const maple = ctx.leads.find((l) => l.id === "lead-3")!;
  assert(maple.reasons.some((r) => r.includes("verified by ATLAS")));
  const verify = b.recommended_actions.find((r) => r.id === "R-atlas-verify")!;
  assertStringIncludes(verify.action, "Ask ATLAS to verify 2 discovery leads");
  assertEquals(verify.evidence.map((e) => e.id).sort(), ["lead-1", "lead-2"]);
});

Deno.test("a LISA signal backs the ATLAS lead for the same company by name; an unknown company gets ATLAS research + LYRA draft, with sources", async () => {
  const ctx = await collectExecutiveContext(fakeDb(world()), A, { now: NOW });
  const b = synthesizeExecutiveBrief(ctx);
  const harbor = b.opportunities.find((o) => o.title.includes("Harbor"));
  assert(harbor, JSON.stringify(b.opportunities.map((o) => o.title)));
  assert(harbor!.evidence.some((e) => e.id === "sig-1"), "the plant news backs the Harbor lead");
  const research = b.recommended_actions.find((r) => r.action.startsWith("Ask ATLAS to research Oak Precision"));
  assert(research, JSON.stringify(b.recommended_actions.map((r) => r.action)));
  assertEquals(research!.evidence[0].id, "sig-2");
  assertFalse(b.recommended_actions.some((r) => r.action.includes("research Harbor")), "a company already in the Library is not re-researched");
  const lyra = b.recommended_actions.filter((r) => r.action.startsWith("Ask LYRA"));
  assert(lyra.length >= 1 && lyra.every((r) => r.evidence.length === 1));
  for (const r of b.recommended_actions) assert(r.evidence.length > 0, `${r.action} has no evidence`);
  const md = renderExecutiveBriefMarkdown(b);
  assertFalse(/qualified lead/.test(md));
});

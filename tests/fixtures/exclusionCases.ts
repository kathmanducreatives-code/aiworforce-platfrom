// ONE TABLE OF COMPANIES AND COMPANY BRAIN EXCLUSIONS, asked of ORION and of ATLAS. Both read the same
// stored rows through the same loader, so a difference in the answer is a difference in the rule.
// Fictional companies; nothing here is called over the network.
type Row = Record<string, unknown>;
export const WS = "aaaaaaaa-0000-4000-8000-0000000000a1";
export const NOW = new Date("2026-12-27T12:00:00Z");

export type Outcome = "excluded" | "pending" | "allowed";
export interface ExclusionCase {
  what: string;
  /** Approved Company Brain exclusions: [type, value]. */
  rules: [string, string][];
  /** What a provider says. */
  company: { name: string; domain: string; label: string; place: string };
  /** What the company's own record says once ATLAS has read it. */
  record: { industry: string; hq: string };
  before: Outcome;
  after: Outcome;
}
const COMPANY = { name: "Harbor Freight Tools", domain: "harborfreight.example", label: "Logistics", place: "Austin, Texas, United States" };
const RECORD = { industry: "Truck Transportation", hq: "Austin, Texas, United States" };
const c = (what: string, rules: [string, string][], company: Partial<ExclusionCase["company"]>, record: Partial<ExclusionCase["record"]>, before: Outcome, after: Outcome): ExclusionCase =>
  ({ what, rules, company: { ...COMPANY, ...company }, record: { ...RECORD, ...record }, before, after });

export const CASES: ExclusionCase[] = [
  c("no rule touches it", [["industry", "Crypto"]], {}, {}, "pending", "allowed"),
  c("its website is excluded", [["company", "harborfreight.example"]], {}, {}, "excluded", "excluded"),
  c("a site under the excluded website", [["company", "harborfreight.example"]], { domain: "eu.harborfreight.example" }, {}, "excluded", "excluded"),
  c("a website that only ends alike", [["company", "freight.example"]], {}, {}, "pending", "allowed"),
  c("its exact name is excluded", [["company", "harbor freight tools"]], {}, {}, "excluded", "excluded"),
  c("the name differs only by its legal form", [["company", "Harbor Freight Tools"]], { name: "Harbor Freight Tools GmbH" }, {}, "pending", "pending"),
  c("the same name on another website than the rules give", [["company", "Harbor"], ["company", "harbor.example"]], { name: "Harbor", domain: "harbordental.example" }, {}, "pending", "pending"),
  c("a longer name containing the excluded one", [["company", "Harbor"]], {}, {}, "pending", "allowed"),
  c("only a provider puts it in the excluded place", [["geography", "Germany"]], { place: "Berlin, Germany" }, {}, "pending", "allowed"),
  c("its verified headquarters is in the excluded place", [["geography", "Germany"]], {}, { hq: "Berlin, Germany" }, "pending", "excluded"),
  c("a city the resolver has no table for", [["geography", "Lagos"]], {}, { hq: "Lagos, Nigeria" }, "pending", "excluded"),
  c("a verified headquarters outside a city it has no table for", [["geography", "Lagos"]], {}, {}, "pending", "allowed"),
  c("a verified headquarters too broad to tell", [["geography", "Texas"]], { place: "United States" }, { hq: "United States" }, "pending", "pending"),
  c("only a provider's label names the industry", [["industry", "Crypto"]], { label: "Cryptocurrency" }, {}, "pending", "allowed"),
  c("its own record names the industry", [["industry", "Crypto"]], { label: "Cryptocurrency" }, { industry: "Cryptocurrency" }, "pending", "excluded"),
  c("only a provider's label contains the keyword", [["keyword", "casino"]], { label: "Casino equipment" }, {}, "pending", "allowed"),
  c("its own record contains the keyword", [["keyword", "casino"]], { label: "Casino equipment" }, { industry: "Casino equipment" }, "pending", "excluded"),
  c("the keyword is in its name", [["keyword", "casino"]], { name: "Riverside Casino Supply" }, {}, "excluded", "excluded"),
  c("only a provider's label says staffing and recruiting", [["industry", "Recruitment agencies"]], { label: "Staffing and Recruiting" }, {}, "pending", "allowed"),
  c("its own record says staffing and recruiting", [["industry", "Recruitment agencies"]], { label: "Staffing and Recruiting" }, { industry: "Staffing and Recruiting" }, "pending", "excluded"),
  c("human resources services are not recruitment agencies", [["industry", "Recruitment agencies"]], {}, { industry: "Human Resources Services" }, "pending", "allowed"),
];

export const PROFILE = {
  schema_version: 2, company: { name: "DockFlow (fictional)", description: "Dock scheduling software" },
  target_customer: { industries: ["Logistics"], geography: ["United States"], disqualifiers: { industries: [], company_types: [], titles: [], domains: [], keywords: [] } },
  icp: { industries: ["Logistics"] },
};
const at = "2026-12-20T00:00:00.000Z";
const memory = ([type, value]: [string, string], n: number): Row => ({
  id: `m-${n}`, workspace_id: WS, kind: "preference", category: "exclusions", fact_key: `exclusion.${type}:${value.toLowerCase()}`, scope: "workspace", scope_ref: null,
  value_type: "object", value: { type, value }, version: 1, source_type: "user_provided", source_ref: null, source_url: null, verification_status: "user_confirmed",
  confidence: "high", lifecycle_status: "active", persistence: "persistent", approval_status: "not_required", created_by_kind: "user", created_by_agent: null,
  approved_by: null, proposal_id: null, observed_at: at, review_at: null, expires_at: null, updated_at: at, redacted_at: null, reason: null,
});

/** A PostgREST-shaped read-only database holding one workspace's Company Brain and decisions. */
export function brainDb(rules: [string, string][], o: { failing?: string[]; decisions?: Row[]; profile?: Row } = {}) {
  const tables: Record<string, Row[]> = {
    company_brain: [{ workspace_id: WS, profile: o.profile ?? PROFILE, updated_at: at, onboarding_completed: true }],
    company_brain_memory: rules.map(memory), company_brain_revisions: [], company_brain_memory_proposals: [],
    brain_decision_events: (o.decisions ?? []).map((d) => ({ workspace_id: WS, ...d })),
  };
  return {
    from(table: string) {
      let rows = [...(tables[table] ?? [])];
      const bad = o.failing?.includes(table) ? { data: null, error: { message: "timeout" } } : null;
      // deno-lint-ignore no-explicit-any
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const q: any = {
        select: () => q, lte: () => q, order: () => q,
        eq(k: string, v: unknown) { rows = rows.filter((r) => r[k] === v); return q; },
        in(k: string, vs: unknown[]) { rows = rows.filter((r) => vs.includes(r[k])); return q; },
        limit(n: number) { rows = rows.slice(0, n); return q; },
        maybeSingle: () => Promise.resolve(bad ?? { data: rows[0] ?? null, error: null }),
        then: (ok: (v: unknown) => unknown, no?: (e: unknown) => unknown) => Promise.resolve(bad ?? { data: rows, error: null }).then(ok, no),
      };
      return q;
    },
  } as never;
}
export const decision = (domain: string, outcome: "accepted" | "rejected", day: number): Row =>
  ({ id: `d-${day}`, subject_kind: "recommendation", subject_ref: domain, outcome, decided_at: `2026-12-${String(day).padStart(2, "0")}T09:00:00.000Z` });

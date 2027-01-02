// OPPORTUNITY SCENARIOS: fictional companies ("northwind-shape" copies only the shape of a saved set:
// ten unverified companies that differ in contact title and phone). `expect` was written from the
// product rules, not from the output. Days are ages in days; null = the source gives no date.
export type Known = "proven" | "reported" | "unknown";
export interface CCompany {
  name: string;
  /** What is stored about each required rule: size 10-200, HQ in the US, manufacturing. */
  size?: "ok" | "bad" | "conflict"; sizeBy?: Known; hq?: "ok" | "bad"; hqBy?: Known; label?: string | null;
  title?: string | null; phone?: boolean | null; roleVerified?: boolean; blocked?: boolean;
  verdict?: "qualified" | "pending" | "rejected"; stale?: boolean; excluded?: string;
  /** The exclusion only a provider's label points to: verify first, never excluded (owner rule, 2026-12-27). */
  labelled?: string;
  /** The day a person on the team said "Good fit", when that decision stands. */
  approved?: string;
  /** The provider's employee count: read by learned preferences only. */
  employees?: string;
  signals?: Array<{ type: string; title: string; days: number | null; level: "corroborated" | "single_source" | "contradicted"; handoff?: boolean }>;
}
type Action = "prioritize_for_review" | "research" | "qualify_further" | "exclude";
export interface CScenario {
  id: string; asks: string; companies: CCompany[];
  learned?: Array<{ feature: string; key: string; direction: "prefer" | "deprioritize" }>;
  /** Pairs that must hold in the order: the first above the second. */
  above: Array<[string, string]>;
  /** Names the evidence does not separate: they must be reported as tied. */
  tied?: string[][];
  /** With an approved preference: who comes first inside the tie. */
  first?: string;
  action: Record<string, Action>;
}
const ok = { size: "ok", sizeBy: "proven", hq: "ok", hqBy: "proven", label: "Machinery Manufacturing" } as const;
const verified = { ...ok, verdict: "qualified" } as const;
const plant = (n: string, days: number | null, level: "corroborated" | "single_source" | "contradicted" = "corroborated", handoff = false) => ({ type: "expansion", title: `${n} opens a second plant`, days, level, handoff });
const FOUNDER = { title: "Founder & CEO", phone: true } as const;

export const COMPARISONS: CScenario[] = [
  { id: "strong-fit-no-contact", asks: "A verified company with a current reason to act must lead even though nobody is on file.",
    companies: [
      { name: "Tallgrass Metalworks", ...verified, signals: [plant("Tallgrass Metalworks", 12)] },
      { name: "Aldine Castings", ...verified, ...FOUNDER },
    ],
    above: [["Tallgrass Metalworks", "Aldine Castings"]], action: { "Tallgrass Metalworks": "prioritize_for_review", "Aldine Castings": "research" } },
  { id: "unsuitable-with-contact", asks: "A founder with a listed phone must not lift a company that fails, or is reported to fail, a required rule.",
    companies: [
      { name: "Bigfield Industries", ...ok, size: "bad", ...FOUNDER, signals: [plant("Bigfield Industries", 5)] },
      { name: "Fern & Fig Goods", ...FOUNDER, label: "Consumer Retail", labelled: "industry consumer retail" },
      { name: "Quayside Outlet Group", ...FOUNDER, label: "Metal Manufacturing", excluded: "company Quayside Outlet Group" },
      { name: "Overline Fabrication", size: "bad", sizeBy: "reported", label: "Metal Manufacturing", ...FOUNDER },
      { name: "Redfern Tooling", size: "ok", sizeBy: "reported", label: "Metal Manufacturing" },
    ],
    above: [["Redfern Tooling", "Overline Fabrication"], ["Overline Fabrication", "Bigfield Industries"], ["Redfern Tooling", "Fern & Fig Goods"], ["Fern & Fig Goods", "Bigfield Industries"], ["Fern & Fig Goods", "Quayside Outlet Group"]],
    action: { "Bigfield Industries": "exclude", "Fern & Fig Goods": "qualify_further", "Quayside Outlet Group": "exclude", "Overline Fabrication": "qualify_further", "Redfern Tooling": "qualify_further" } },
  { id: "unverified-strong-signal", asks: "A fresh, corroborated event does not replace verification, but it decides which unverified company to check first.",
    companies: [
      { name: "Harbor Fasteners", ...verified },
      { name: "Granite Fork Works", label: "Metal Manufacturing", signals: [plant("Granite Fork Works", 4)] },
      { name: "Orchard Tooling", label: "Metal Manufacturing", ...FOUNDER },
    ],
    above: [["Harbor Fasteners", "Granite Fork Works"], ["Granite Fork Works", "Orchard Tooling"]],
    action: { "Harbor Fasteners": "research", "Granite Fork Works": "qualify_further", "Orchard Tooling": "qualify_further" } },
  { id: "stale-signals", asks: "An old or undated event is not a reason to act now, and a newer event must not be hidden by the old one that created the lead.",
    companies: [
      { name: "Bayline Supply", ...verified, ...FOUNDER, signals: [plant("Bayline Supply", 410)] },
      { name: "Kestrel Forge", ...verified, title: "CEO", phone: false, signals: [plant("Kestrel Forge", null, "single_source")] },
      { name: "Lakeshore Molding", ...verified, signals: [plant("Lakeshore Molding", 300, "corroborated", true), { type: "leadership_change", title: "Lakeshore Molding names a new COO", days: 9, level: "corroborated" }] },
    ],
    above: [["Lakeshore Molding", "Bayline Supply"], ["Lakeshore Molding", "Kestrel Forge"]], tied: [["Bayline Supply", "Kestrel Forge"]],
    action: { "Bayline Supply": "research", "Kestrel Forge": "research", "Lakeshore Molding": "prioritize_for_review" } },
  { id: "conflicting-evidence", asks: "Disagreeing sources stay unresolved, a contradicted event is no signal, and an out-of-date verification is not current.",
    companies: [
      { name: "Ridgeway Machining", ...ok, size: "conflict", ...FOUNDER, signals: [plant("Ridgeway Machining", 6)] },
      { name: "Summit Presswork", ...verified, ...FOUNDER, signals: [plant("Summit Presswork", 5, "contradicted", true)] },
      { name: "Vexley Tooling", ...verified, stale: true, ...FOUNDER, signals: [plant("Vexley Tooling", 8)] },
      { name: "Corriente Steel", ...verified, signals: [plant("Corriente Steel", 20, "single_source")] },
    ],
    above: [["Corriente Steel", "Summit Presswork"], ["Summit Presswork", "Ridgeway Machining"], ["Summit Presswork", "Vexley Tooling"]],
    action: { "Ridgeway Machining": "qualify_further", "Summit Presswork": "research", "Vexley Tooling": "qualify_further", "Corriente Steel": "prioritize_for_review" } },
  { id: "learned-preference", asks: "An approved preference may order equals; it must never lift a company past a required rule or an exclusion.",
    learned: [{ feature: "industry_family", key: "manufacturing", direction: "deprioritize" }],
    companies: [
      { name: "Dover Presses", ...verified },
      { name: "Birch Mechanical", label: "HVAC services", ...FOUNDER },
      { name: "Quarry Services", label: "HVAC services", ...FOUNDER, excluded: "company Quarry Services" },
    ],
    above: [["Dover Presses", "Birch Mechanical"], ["Birch Mechanical", "Quarry Services"]],
    action: { "Dover Presses": "research", "Birch Mechanical": "qualify_further", "Quarry Services": "exclude" } },
  { id: "learned-inside-tie", asks: "Between two companies the evidence does not separate, an approved size preference decides.",
    learned: [{ feature: "size_band", key: "11-50", direction: "prefer" }],
    companies: [{ name: "Alder Machining", ...verified, employees: "72" }, { name: "Willow Machining", ...verified, employees: "14" }],
    above: [], tied: [["Alder Machining", "Willow Machining"]], first: "Willow Machining", action: { "Alder Machining": "research", "Willow Machining": "research" } },
  { id: "northwind-shape", asks: "Ten companies with the same unverified facts must be reported as not separated, whoever is on file.",
    companies: ["A", "B", "C", "D"].map((x): CCompany => ({ name: `Founder Phone ${x}`, label: "Manufacturing", ...FOUNDER }))
      .concat(["E", "F"].map((x) => ({ name: `Founder Only ${x}`, label: "Manufacturing", title: "Founder", phone: false })))
      .concat(["G", "H", "I", "J"].map((x) => ({ name: `Phone Only ${x}`, label: "Manufacturing", title: "Plant Supervisor", phone: true }))),
    above: [], tied: [["Founder Phone A", "Founder Phone B", "Founder Phone C", "Founder Phone D", "Founder Only E", "Founder Only F", "Phone Only G", "Phone Only H", "Phone Only I", "Phone Only J"]],
    action: { "Founder Phone A": "qualify_further", "Phone Only J": "qualify_further" } },
];

// Labelled development examples. Fictional companies, written for this set. `expect` follows the same
// rule as the holdout: yes = target industry + place inside the market + a buying trigger;
// unproven = part of the market is not stated; no = anything else.
const ALL6 = ["Hiring growth", "New funding", "Leadership changes", "Product launches", "Market expansion", "Technology adoption"];
const US4 = { industries: ["Manufacturing", "Distribution", "Field Services", "Contracting"], geography: ["United States"] };
export const GOALS = {
  northwind: { text: "Acquire 20 new B2B customers in the United States within the next 90 days.", brain: { target_customer: US4, triggers: { declared: ALL6 } } },
  field_texas: { text: "Win 15 field service customers in Texas within 90 days", brain: { target_customer: US4, triggers: { declared: ["Market expansion", "Hiring growth"] } } },
  mfg_midwest: { text: "Win 10 manufacturing customers in the Midwest that are appointing new leaders", brain: { target_customer: US4, triggers: { declared: ALL6 } } },
  monitor: { text: "Monitor competitors for pricing changes, product launches, new funding and market expansion.", brain: { target_customer: US4, triggers: { declared: ALL6 } } },
} as const;
export type GoalKey = keyof typeof GOALS;
type L = "yes" | "unproven" | "no";
const D = (id: string, category: string | null, text: string, northwind: L, field_texas: L, mfg_midwest: L) => ({ id, category, text, expect: { northwind, field_texas, mfg_midwest, monitor: "no" as L } });
export const DEV = [
  D("d01", "expansion", "Tallgrass Metalworks, a metal parts manufacturer, opens a second plant in Dayton, Ohio", "yes", "no", "no"),
  D("d02", "leadership_change", "Indiana manufacturer Redfern Castings appoints new chief executive", "yes", "no", "yes"),
  D("d03", "leadership_change", "Redfern Castings, a manufacturer in Austin, Texas, appoints new chief executive", "yes", "no", "no"),
  D("d04", "hiring", "Bluebonnet HVAC is hiring 40 technicians across Texas", "yes", "yes", "no"),
  D("d05", "expansion", "Pine State Plumbing opens a branch in Portland, Maine", "yes", "no", "no"),
  D("d06", "expansion", "Corriente Electrical Services expands with a new office in Houston, Texas", "yes", "yes", "no"),
  D("d07", "expansion", "Wholesale distributor Harbor Fasteners opens a branch in Tampa, Florida", "yes", "no", "no"),
  D("d08", "technology", "Kansas general contractor Ridgeway Builders implements a new ERP", "yes", "no", "no"),
  D("d09", "expansion", "St. Brendan Hospital opens a new clinic in Columbus, Ohio, to serve customers within the United States", "no", "no", "no"),
  D("d10", "funding", "Quillbase raises $20M Series A for its construction scheduling software in New York", "no", "no", "no"),
  D("d11", "expansion", "Burger chain Patty Lane opens 12 locations across the United States within the next year", "no", "no", "no"),
  D("d12", "expansion", "Ostsee Maschinenbau, a machinery manufacturer, opens a new plant in Germany, in 2027", "no", "no", "no"),
  D("d13", "expansion", "Join us: Tallgrass Metalworks, a manufacturer, opens a new plant", "unproven", "no", "no"),
  D("d14", null, "Ohio manufacturer Tallgrass Metalworks wins community service award", "no", "no", "no"),
  D("d15", "hiring", "Regional bank to hire 200 people in Dallas, Texas", "no", "no", "no"),
  D("d16", "product_launch", "University in Michigan launches new degree in manufacturing leadership", "no", "no", "no"),
  D("d17", "expansion", "Manufacturer Andes Plasticos expands across Latin America", "no", "no", "no"),
  D("d18", "expansion", "Roofing contractor Summit Tops opens a new location", "unproven", "unproven", "no"),
  D("d19", "leadership_change", "Family-owned machinery maker names new CEO", "unproven", "no", "unproven"),
  D("d20", "expansion", "Retailer Fern & Fig opens a distribution center in Memphis, Tennessee", "no", "no", "no"),
  D("d21", "expansion", "Industrial supply distributor Keystone Bolt expands in Pennsylvania", "yes", "no", "no"),
  D("d22", "hiring", "Lone Prairie Landscaping to hire crews in San Antonio, Texas", "yes", "yes", "no"),
  D("d23", "leadership_change", "Wisconsin plastics manufacturer Lakeshore Molding names new COO", "yes", "no", "yes"),
  D("d24", "funding", "Manufacturing analytics platform Gaugewell raises Series B in Chicago", "no", "no", "no"),
];

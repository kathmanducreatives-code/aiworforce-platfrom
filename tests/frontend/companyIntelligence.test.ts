// THE COMPANY DESK SAYS ONLY WHAT IS STORED: a reported value is never shown as verified, an unverified or
// soft-fit account never reads as ready to contact, and opening a company starts nothing. Pure; no DOM.
/* eslint-disable @typescript-eslint/no-explicit-any -- hand-built rows, not the full LeadRow */
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { bestPerson, decisionStatus, nextStep, openRequirements, personStatus, readCompanyRecord, sourceName, timingEvidence, verificationStatus } from "../../src/lib/leadLibrary/companyRecord.ts";
import { countByKey, matchesCounter } from "../../src/lib/leadLibrary/leadDecisionState.ts";

const read = (p: string) => Deno.readTextFileSync(new URL(`../../${p}`, import.meta.url));
// deno-lint-ignore no-explicit-any
const row = (over: any = {}, record: any = {}): any => ({
  id: "a1", accountStatus: "new", sources: [], alternateRecipients: [], selectedRecipient: null, ...over,
  canonical: { record: { verdict: null, decidedAt: null, checks: [], gaps: [], facts: [], signals: [], verification: null, blockers: [], people: [], sourceKey: null, ...record } },
});
// deno-lint-ignore no-explicit-any
const state = (over: any = {}): any => ({ decision: "contact", lifecycle: "qualified", fitBand: "strong", buyerState: "verified", researchState: "ready", outreachState: "none", accountQualified: true, ...over });
const check = (dimension: string, status: string) => ({ id: dimension, dimension, status, reason: "", source: null, sourceKey: null, url: null, observedAt: null });

Deno.test("stored source keys become names people know; engine rules are never a source", () => {
  assertEquals(sourceName("lead_pipeline:leadocean"), "LeadOcean");
  assertEquals(sourceName("icp_relevance"), null);
  assertEquals(sourceName(null), null);
});

Deno.test("an open requirement asks for verification, whatever the score says", () => {
  const r = row({}, { gaps: ["company_size"], checks: [check("company_size", "unknown")] });
  assert(openRequirements(r).length > 0);
  assertEquals(verificationStatus(r).tone, "attention");
  assertEquals(decisionStatus(r, state()).label, "Verify first");
  assertEquals(nextStep(r, state()).kind, "verify", "verification comes before outreach");
});

Deno.test("a verified company still says which facts are only reported", () => {
  const fact = (id: string, basis: string) => ({ id, label: id, value: "x", basis, basisText: "", source: null, sourceKey: null, url: null, quote: null, observedAt: null, note: null });
  const r = row({}, { verification: { at: null, stale: false, gaps: [], identity: "match" }, facts: [fact("company_size", "reported"), fact("industry", "verified")] });
  assertEquals(verificationStatus(r).label, "Verified");
  assert(/company size reported only/.test(verificationStatus(r).note ?? ""), verificationStatus(r).note ?? "");
});

Deno.test("stale, conflicting and absent verification never read as verified", () => {
  const v = (o: object) => ({ at: null, stale: false, gaps: [], identity: null, ...o });
  for (const rec of [{ verification: v({ stale: true }) }, { verification: v({ identity: "conflict" }) }, {}]) assert(verificationStatus(row({}, rec)).tone !== "positive");
  assertEquals(verificationStatus(row({}, { verdict: "rejected", verification: v({}) })).tone, "negative");
});

Deno.test("a soft or unqualified account is not shown as one to contact", () => {
  const s = state({ decision: "watch", fitBand: "soft", accountQualified: false });
  assertEquals(decisionStatus(row(), s).label, "Watch");
  assert(decisionStatus(row(), s).tone !== "positive");
  assert(!["opener", "follow_up"].includes(nextStep(row(), s).kind));
});

Deno.test("a found contact is shown, and shown as unverified", () => {
  const p = { id: "p", name: "Miguel Ferrer", title: "Director", email: null, phone: null, linkedinUrl: null, verified: false, role: null };
  assertEquals(bestPerson(row({}, { people: [p] }))?.name, "Miguel Ferrer");
  assert(personStatus(p).tone !== "positive");
});

Deno.test("a company record is not timing evidence, and a missing record stays missing", () => {
  assertEquals(timingEvidence(row({ sources: [{ sourceType: "company_record", headline: "h", publishedAt: null, url: null, discoveryMethod: "leadocean" }] })), []);
  // deno-lint-ignore no-explicit-any
  const empty = (readCompanyRecord as any)({ leadRaw: null, accountRaw: null, accountSource: null, reported: { industry: null, employees: null, location: null }, people: [] });
  assert(empty === null || (empty.verdict === null && empty.verification === null && empty.signals.length === 0 && empty.facts.every((f: { value: unknown }) => !f.value)), "nothing is filled in");
});

Deno.test("a pipeline count is always the number of rows it opens", () => {
  const all = [state(), state({ accountQualified: false, lifecycle: "watch", decision: "watch" }), state({ lifecycle: "draft_ready", outreachState: "draft_ready" })];
  for (const k of ["all", "qualified", "buyer_ready", "draft_ready", "contacted"] as const) assertEquals(countByKey(all, k), all.filter((s) => matchesCounter(s, k)).length);
});

Deno.test("opening or switching a company starts no provider work", () => {
  const panel = read("src/components/leads/desk/CompanyIntelPanel.tsx");
  for (const m of panel.matchAll(/useEffect\(\(\) => \{[\s\S]*?\n?\s*\}, \[[^\]]*\]\)/g)) assert(!/act\.run\(|setVerifying\(true\)|invoke\(/.test(m[0]), "no effect may start work");
  assertEquals([...panel.matchAll(/act\.run\("/g)].length, 2, "research and decision-makers, from their buttons only");
  assert(/onClick=\{\(\) => act\.run\("research_company"\)\}/.test(panel) && /onClick=\{\(\) => act\.run\("find_decision_makers"\)\}/.test(panel));
  const hook = read("src/components/leads/library/useLeadActions.ts");
  assert(hook.includes("createLeadActionController") && hook.includes("planLeadDetailAction") && !hook.includes("useEffect"), "same guards, no automatic run");
});

Deno.test("a failed read of approvals or plans is an error, never an empty list", () => {
  const o = read("src/lib/orchestration.ts");
  for (const f of ["fetchPendingApprovals", "fetchPlans"]) assert(new RegExp(`console\\.error\\('${f}', error\\); throw error;`).test(o), f);
  assert(read("src/pages/AwaitingYou.tsx").includes("isReady && !error && visible.length === 0"));
  assert(read("src/pages/EmailSequences.tsx").includes("loadError ?"));
});

Deno.test("no sparkle icons, and a border's opacity modifier scales the hairline", () => {
  const walk = (d: string): string[] => [...Deno.readDirSync(new URL(`../../${d}`, import.meta.url))].flatMap((e) => e.isDirectory ? walk(`${d}/${e.name}`) : /\.tsx?$/.test(e.name) ? [`${d}/${e.name}`] : []);
  assertEquals(walk("src").filter((f) => /\bSparkles\b|\bWand2\b/.test(read(f))), []);
  assert(/border: 'rgb\([^']*calc\(0\.08 \* <alpha-value>\)\)'/.test(read("tailwind.config.ts")));
});

Deno.test("one atmosphere: emerald light everywhere, movement on the Overview only, stars never behind a table", () => {
  const a = read("src/styles/agentory-ambient.css");
  assert(/\[data-variant='dashboard'\] \.ag-ambient__pool--a \{ animation/.test(a) && !/\n {2}\.ag-ambient__pool--[ab] \{ animation/.test(a), "only the dashboard's light moves");
  assert(/:not\(\[data-variant='dashboard'\]\) \.ag-ambient__stars \{[^}]*transparent 46%/.test(a), "stars end before the content");
});

Deno.test("a keyboard-focus outline uses a colour, never the shadow token (which draws nothing)", () => {
  const walk = (d: string): string[] => [...Deno.readDirSync(new URL(`../../${d}`, import.meta.url))].flatMap((e) => e.isDirectory ? walk(`${d}/${e.name}`) : e.name.endsWith(".css") ? [`${d}/${e.name}`] : []);
  assertEquals(walk("src").filter((f) => /outline:[^;}]*--ag-focus-ring/.test(read(f))), []);
});

// Research-led setup: what is asked, what is still needed, what is saved.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  buildResearchPatch, maxCredits, picksFrom, questionsFor, settledForDraft, sizeBands, SOURCE_MAX_CREDITS, topicsFrom, unmet, validLinkedIn, validSite,
  type Reconciliation,
} from "../../src/lib/researchOnboarding.ts";
import { goalCode } from "../../src/lib/workflows/goalCode.ts";
import { recommendWorkflows } from "../../src/lib/workflows/recommend.ts";
import { SOURCE_MAX_CREDITS as SERVER_MAX } from "../../supabase/functions/_shared/companyBrainResearch/authorizedResearch.ts";

const read = (p: string) => Deno.readTextFile(new URL(`../../${p}`, import.meta.url));
const ev = { source: "website" as const, url: "https://a.example", quote: "q", run_id: "w" };
const facts: Reconciliation = {
  identity: { status: "same", website: null, linkedin: null }, missing: ["business_model"],
  facts: [{ id: "name", path: "company.name", group: "Company", label: "Name", value: "Fieldnote", evidence: [ev] }],
  conflicts: [{ id: "serves", path: null, label: "Who?", why: "", allow_both: true, options: [{ value: "Property managers", evidence: ev }, { value: "Schools", evidence: { ...ev, source: "linkedin" } }] }],
};
const draft = {
  company: { business_model: "Subscription", category: "Software", stage: "Series A" }, buyer_personas: ["A", "B", "C", "D", "E"], pain_points: ["P"], triggers: ["T"], jobs_to_watch: ["J"], competitors: ["Unseen Rival"],
  target_customer: { industries: ["Property"], company_size: { min: 51, max: 200, label: "51-200" }, disqualifiers: { industries: ["Gambling"], company_types: ["Solo landlords"] } }, positioning: { promise: "Promise" },
};
const none = { edits: {}, settled: {}, own: {}, questions: {} };
const base = { site: "a.example", linkedin: "", description: "", name: "", reconciliation: facts, draft, topics: topicsFrom(draft), picks: picksFrom(topicsFrom(draft)), answers: none, keepExtras: true };

Deno.test("the limit shown is the limit the server enforces", () => {
  assertEquals(SOURCE_MAX_CREDITS, SERVER_MAX);
  assertEquals([maxCredits(true), maxCredits(false)], [10, 9]);
});
Deno.test("addresses", () => {
  assert(validSite("fieldnote.example") && validSite("https://www.a.co.uk/x"));
  for (const x of ["", "hello", "linkedin.com/company/x", "http://localhost", "a.com:8080"]) assert(!validSite(x), x);
  assert(validLinkedIn("linkedin.com/company/x") && !validLinkedIn("linkedin.com/in/x") && !validLinkedIn("notlinkedin.com/company/x"));
});
Deno.test("a goal chosen in words reaches the recommendations", () => {
  assertEquals(["Find qualified leads", "Improve outbound", "create_content", "", null].map(goalCode), ["find_leads", "draft_outreach", "create_content", "", ""]);
  const first = (g: string) => JSON.stringify(recommendWorkflows({ founder: { first_help_goal: g } } as never));
  assertEquals(first("Create content"), first("create_content"));
  assert(first("Create content") !== first("Find qualified leads"));
});
Deno.test("suggestions: only the first few start selected, and nothing is invented without a draft", () => {
  assertEquals(base.picks.buyers, ["A", "B", "C", "D"]);
  const empty = topicsFrom(null);
  assertEquals(empty.flatMap((t) => t.groups).filter((g) => !["goal", "size"].includes(g.id)).flatMap((g) => g.items), []);
  assertEquals(unmet(empty[1], picksFrom(empty)).length, 3);
  assertEquals([sizeBands({ label: "51-1,000" }), sizeBands({}), sizeBands({ label: "500+" })], [["51–200 people", "201–1,000 people"], [], ["201–1,000 people", "Over 1,000 people"]]);
});
Deno.test("a guess at the business model is asked, not stated", () => {
  const q = questionsFor(facts, draft, false, { name: "" }).find((x) => x.id === "business_model")!;
  assertEquals([q.suggested, q.required], ["Subscription", true]);
  assert(q.why.startsWith("Suggested by Agentory. No page states it"));
  assert(!questionsFor({ ...facts, missing: [] }, draft, false, { name: "" }).some((x) => x.id === "business_model"));
});
Deno.test("Both is spelled out; an unsettled point is not guessed", () => {
  assertEquals(settledForDraft(facts, { settled: { serves: "Both" }, own: {} }), { serves: "Property managers and Schools" });
  assertEquals(settledForDraft(facts, { settled: {}, own: {} }), {});
  assertEquals(settledForDraft(facts, { settled: { serves: "__own" }, own: { serves: " Councils " } }), { serves: "Councils" });
});
Deno.test("only what was shown is saved", () => {
  const p = buildResearchPatch({ ...base, picks: { ...base.picks, types: ["Gambling", "My own type"], names: ["rival.com", "Acme"], size: ["51–200 people", "201–1,000 people"] } }) as Record<string, Record<string, unknown>>;
  const text = JSON.stringify(p);
  assert(!text.includes("Series A") && !text.includes("Unseen Rival"));
  assertEquals(p.target_customer.disqualifiers, { industries: ["Gambling"], company_types: ["My own type"], domains: ["rival.com"], keywords: [], titles: [] });
  assertEquals([p.negative_examples, p.target_customer.company_size], [["Acme"], { label: "51–200 people, 201–1,000 people", min: 51, max: 1000 }] as never);
  assertEquals([p.company.name, p.company.website_url, "business_model" in p.company], ["Fieldnote", "https://a.example", false]);
  assert(!JSON.stringify(buildResearchPatch({ ...base, keepExtras: false })).includes("Promise"));
});
Deno.test("the screens: off by default, never read before authorization, finish before the refetch", async () => {
  const page = await read("src/pages/OnboardingCompanyBrain.tsx"), ui = await read("src/components/onboarding/research/ResearchSetup.tsx");
  assert(page.includes("researchOnboarding() ?") && (await read("src/lib/researchOnboarding.ts")).includes("VITE_RESEARCH_ONBOARDING === 'true'"));
  assert(ui.includes("const auth = x.authorization; if (!auth) return;"));
  assert(!/setTimeout\([^;]*sessionStorage/s.test(ui)); // an authorization is remembered at once
  assertEquals([...ui.matchAll(/crypto\.randomUUID\(\)/g)].length, 1); // one place mints an authorization: the button
  for (const src of [page, ui]) assert(/await queryClient\.invalidateQueries\(\{ queryKey: companyBrainKey\(workspaceId, AGENCY_SCOPE, principal\) \}\)/.test(src));
  assert(ui.indexOf("set({ stage: 'done' })") < ui.indexOf("await queryClient.invalidateQueries"));
  assert(page.indexOf("setActivated(true)") < page.indexOf("await queryClient.invalidateQueries"));
});

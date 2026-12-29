// "Ask Atlas about this": what a department page prepares, and that preparing it never sends anything.
import { assert, assertEquals, assertFalse, assertStringIncludes } from "jsr:@std/assert@1";
import { askBrain, askCompany, askCompare, askFigures, askSignalLisa, askSignalLyra, askSignalOrion, askStarter, askStory, COMPARE_MAX, type CompanyAsk } from "../../src/lib/agentExperience/asks.ts";
import { __resetComposerDraft, getComposerDraft, getDraftAbout, setComposerDraft, setDraftAbout } from "../../src/lib/chat/composerDraft.ts";
import { readDirectives } from "../../supabase/functions/_shared/workforce/directives.ts";

const read = (p: string) => Deno.readTextFileSync(new URL(`../../${p}`, import.meta.url));
const company: CompanyAsk = {
  name: "Acme Air", open: ["location", "size"], verification: "Needs verification", decision: "Verify first", timing: "Opened a depot (2026-12-01)",
  facts: [{ label: "Industry", value: "HVAC", reported: false }, { label: "Employees", value: "120", reported: true }],
};
const signal = { id: "s1", title: "Acme Air opens a depot in Austin.", company: "Acme Air" };
const all = [
  askCompany("atlas", company), askCompany("atlas", { ...company, open: [] }), askCompany("orion", company), askCompany("orion", { ...company, facts: [], open: [], timing: null }),
  askCompare([{ name: "A", decision: "Contact", open: [] }, { name: "B", decision: "Watch", open: ["size"] }]),
  askSignalLisa(signal), askSignalOrion({ ...signal, company: null }), askSignalLyra(signal, "Turn this signal into a post", { intent: "signal_to_content", signal_id: "s1" }),
  askStory({ company: "Acme Air", headline: "Opens a depot", why: "They hire technicians.", verified: false }, "Dec 28"), askStory({ company: null, headline: "Decide the plan", why: null, verified: null }, null),
  askFigures("Sales intelligence", [{ label: "Accounts found", value: "23", note: "3 in the 30 days before" }, { label: "Qualified", value: null }], "the last 30 days"),
  askBrain(["Competitors"]), askBrain([]), askStarter("atlas", "find", null), askStarter("lyra", "ideas", null),
];

Deno.test("every prepared question reads as a sentence and controls nothing", () => {
  for (const a of all) {
    assertFalse(/undefined|null|NaN| {2}|\.\.|\?\?|@/.test(a.text), a.text);
    assertEquals(readDirectives(a.text).control, null, a.text);
    assertFalse(/\b(send it|publish it|buy|run it)\b/i.test(a.text), a.text);
  }
});

Deno.test("a company is described on its real footing: reported is not verified, open stays open", () => {
  const t = askCompany("atlas", company).text;
  assertStringIncludes(t, "employees 120 (reported, not verified)");
  assertStringIncludes(t, "Not established yet: location and size.");
  assertFalse(t.includes("HVAC (reported"));
  assertStringIncludes(askCompany("orion", { ...company, timing: null }).text, "Reason to contact them now: none recorded.");
  assertStringIncludes(askCompany("orion", { ...company, facts: [] }).text, "No company facts are recorded.");
});

Deno.test("a record's own words cannot address another agent", () => {
  assertFalse(askCompany("orion", { ...company, name: "@Lyra Air" }).text.includes("@"));
  assertFalse(askSignalLisa({ ...signal, title: "News from @atlas" }).text.includes("@"));
});

Deno.test("a figure that could not be read is named as not known, never as zero", () => {
  const t = askFigures("Usage and cost", [{ label: "Credits used", value: "0" }, { label: "Credits left", value: null }], null).text;
  assertStringIncludes(t, "credits used 0");
  assertStringIncludes(t, "Not known: credits left.");
});

Deno.test("a comparison stays small enough to read", () => {
  const many = Array.from({ length: 9 }, (_, i) => ({ name: `Co${i}`, decision: "Watch", open: [] }));
  assert(askCompare(many).text.includes(`Co${COMPARE_MAX - 1} `) && !askCompare(many).text.includes(`Co${COMPARE_MAX} `));
});

Deno.test("a signal's id goes with the question, as the page sent it before", () => {
  assertEquals(askSignalLisa(signal).about?.metadata, { department: "lisa", lisa_mode: "analyze", signal_id: "s1" });
  assertEquals(askSignalLisa(signal).about?.actionSource, "signals_lisa");
  assertEquals(askSignalOrion(signal).about?.metadata, { signal_id: "s1" });
  assertEquals(askSignalLyra(signal, "x", { intent: "signal_to_content", signal_id: "s1", content_format: "linkedin_post" }).about?.metadata.intent, "signal_to_content");
  for (const a of [askCompany("atlas", company), askBrain([])]) assertEquals(a.about, undefined, "nothing is attached that the server would ignore");
});

Deno.test("what is attached never outlives the words, or follows the draft to another agent", () => {
  const about = { agent: "lisa" as const, label: "x", metadata: { signal_id: "s1" } };
  const prepare = () => { __resetComposerDraft(); setComposerDraft({ agent: "lisa", text: "Analyse this" }); setDraftAbout(about); };
  prepare(); setComposerDraft({ text: "Analyse this, briefly" }); assertEquals(getDraftAbout(), about, "editing keeps it");
  prepare(); setComposerDraft({ text: "" }); assertEquals(getDraftAbout(), null, "clearing or sending drops it");
  prepare(); setComposerDraft({ agent: "atlas" }); assertEquals(getDraftAbout(), null, "another agent drops it");
  assertEquals(getComposerDraft().agent, "atlas");
  const c = read("src/components/chat/workspace/ChatComposerPro.tsx");
  assertStringIncludes(c, "view.kind === 'agent' && view.slug === draftAbout?.agent ? draftAbout : null");
  assertStringIncludes(c, "const attached = override ? null : about;");
  assertStringIncludes(c, "About: {about.label}");
});

Deno.test("asking opens the chat and sends nothing", () => {
  const sends = /sendAgentCommand|dispatchChatAction|dispatchAgentCommand|chat:send|pilotChat|invokeFunction|fetch\(|supabase/;
  for (const f of ["hooks/useAskAgent.ts", "components/agents/AskAgent.tsx", "lib/agentExperience/asks.ts", "components/help/AskPilotAboutPage.tsx"]) assertFalse(sends.test(read(`src/${f}`)), f);
  const panel = read("src/components/signals/radar/SignalIntelPanel.tsx");
  assertFalse(sends.test(panel), "opening or asking about a signal sends nothing");
  for (const a of ["askSignalOrion", "askSignalLisa", "askSignalLyra"]) assertStringIncludes(panel, `ask(${a}(`);
});

Deno.test("a record open in a sheet steps aside for the chat, and does not take the focus back", () => {
  const s = read("src/components/signals/dossier/DossierPanel.tsx");
  assertStringIncludes(s, "open={open && (keep || !chatOpen)}", "but not while it holds a plan or a run");
  for (const f of ["Signals", "LeadLibrary"]) assert(/<DossierPanel keep=\{held\.length > 0\}/.test(read(`src/pages/${f}.tsx`)), f);
  assertStringIncludes(s, "if (aside.current) e.preventDefault();");
});

Deno.test("each department asks its own specialist", () => {
  const has = (f: string, ...xs: string[]) => { const s = read(f); for (const x of xs) assertStringIncludes(s, x, f); };
  has("src/components/leads/desk/CompanyIntelPanel.tsx", `agent="atlas"`, `agent="orion"`);
  has("src/components/signals/radar/SignalIntelPanel.tsx", `agent="lisa"`);
  has("src/pages/Content.tsx", `agent="lyra"`);
  for (const f of ["dashboard/v2/OrionBriefing", "analytics/Panel", "company-brain/completion/BrainCompletionPanel"]) has(`src/components/${f}.tsx`, `agent="orion"`);
});

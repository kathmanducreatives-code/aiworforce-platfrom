// ONE WORKFORCE ROUTER — generalised acceptance (2026-12-07).
//
// Each case is a request as the user writes it, plus what Chat Brain understands it to mean. The
// assertions are about the DECISION made from that meaning: the agent, the capability, the
// references, the dependencies, the approval and spend limits. The same meaning in different
// words (paraphrases) must reach the same decision, because no keyword decides it.
import { assert, assertEquals, assertFalse } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { reading, type P } from "../../_helpers/workforceReading.ts";
import { decideWorkforce, fallbackDecision, type WorkforceDecision } from "../../../../supabase/functions/_shared/workforce/route.ts";
import { readDirectives } from "../../../../supabase/functions/_shared/workforce/directives.ts";
import { addressedAgent } from "../../../../supabase/functions/_shared/workforceRouting.ts";
import type { LisaMode } from "../../../../supabase/functions/_shared/lisaConverse.ts";

function decide(message: string, parts: P[], o: { agent?: string; panel?: LisaMode } = {}): WorkforceDecision {
  return decideWorkforce(reading(message, parts), {
    addressed: addressedAgent(o.agent ?? null, message), panelMode: o.panel ?? null, directives: readDirectives(message),
  });
}

const MFG: Array<[string, unknown]> = [["industry", ["Manufacturing"]], ["geography", ["United States"]]];
const DISCOVER_EVENTS = (events: string[]): P => ({ objective: "source", entity: "signal", events, shape: "events" });
const EXPLAIN_SIGNALS: P = { objective: "read", entity: "signal", shape: "answer", deps: ["p1"] };

interface Case { msgs: string[]; parts: P[]; agent?: string; panel?: LisaMode; kind: WorkforceDecision["kind"]; who: string; capability: string; check?: (d: WorkforceDecision) => void }

const CASES: Record<string, Case> = {
  "01 find manufacturers opening factories → LISA market-event discovery": {
    msgs: ["Find manufacturers opening factories.", "Which manufacturers are building new plants?", "Look for industrial firms that are opening new facilities"],
    parts: [{ objective: "source", entity: "company", events: ["expansion"], filters: MFG }],
    kind: "lisa_discovery", who: "lisa", capability: "market_event_discovery",
  },
  "02 show me recent expansion opportunities → read what is held (ORION)": {
    msgs: ["Show me recent expansion opportunities.", "What expansion opportunities have we got lately?"],
    parts: [{ objective: "read", entity: "signal", events: ["expansion"], shape: "events" }],
    kind: "router", who: "orion", capability: "workspace_answer",
  },
  "03a which companies are growing in our market (held data) → read": {
    msgs: ["Which companies are growing in our target market?"],
    parts: [{ objective: "read", entity: "company" }], kind: "router", who: "orion", capability: "workspace_answer",
  },
  "03b the same, understood as a fresh search for growth events → LISA": {
    msgs: ["Which companies are growing in our target market?", "Find companies expanding in our target market"],
    parts: [{ objective: "source", entity: "company", events: ["expansion"] }], kind: "lisa_discovery", who: "lisa", capability: "market_event_discovery",
  },
  "04 scan for hiring activity and explain → discovery first, analysis after the run": {
    msgs: ["Scan for hiring activity and explain the results.", "Look for companies announcing hiring and tell me what it means"],
    parts: [DISCOVER_EVENTS(["hiring"]), EXPLAIN_SIGNALS], kind: "lisa_discovery", who: "lisa", capability: "market_event_discovery",
    check: (d) => { assert(d.kind === "lisa_discovery" && d.followup_analysis); },
  },
  "05 summarize yesterday's signals, addressed to LISA → LISA analysis (no scan)": {
    msgs: ["@LISA Summarize the signals you found yesterday.", "@LISA give me a recap of yesterday's signals"],
    parts: [{ objective: "read", entity: "signal", refs: [["saved_set", "the signals you found yesterday", "all"]], shape: "answer" }],
    kind: "lisa_analysis", who: "lisa", capability: "signal_analysis",
  },
  "06 find more companies like the previous results → ATLAS sourcing (existing mission card)": {
    msgs: ["Find more companies like the previous results.", "Get me more lookalikes of those"],
    parts: [{ objective: "source", entity: "company", refs: [["prior_result", "the previous results", "all"]] }],
    kind: "router", who: "atlas", capability: "company_discovery",
  },
  "07 verify those ten companies → ATLAS verify_plan, never a new search": {
    msgs: ["Verify those ten companies.", "@ATLAS check the 10 companies from before", "Qualify the ten previous companies please"],
    parts: [{ objective: "research", entity: "company", refs: [["prior_result", "those ten companies", "all"]], count: 10 }],
    kind: "atlas_verify", who: "atlas", capability: "company_verification",
    check: (d) => { assert(d.kind === "atlas_verify"); assertEquals(d.requested_count, 10); },
  },
  "08 research the manufacturer from that expansion announcement → ATLAS planning on the LISA signal": {
    msgs: ["Research the manufacturer from that expansion announcement.", "Dig into the company behind that expansion news"],
    parts: [{ objective: "research", entity: "company", refs: [["prior_result", "the manufacturer from that expansion announcement", "one"]] }],
    kind: "atlas_plan", who: "atlas", capability: "company_research_planning",
    check: (d) => { assert(d.kind === "atlas_plan"); assertEquals(d.reference_origin, "signals"); },
  },
  "09 which of those should we prioritise → ORION judgement": {
    msgs: ["Tell me which of those companies we should prioritize.", "Which of them deserve our attention first?"],
    parts: [{ objective: "converse", entity: "company", refs: [["prior_result", "those companies", "all"]], shape: "answer" }],
    kind: "router", who: "orion", capability: "workspace_answer",
  },
  "10 ask ATLAS to investigate LISA's findings → ATLAS planning with the signal references": {
    msgs: ["Ask ATLAS to investigate LISA's findings.", "@ORION tell ATLAS to investigate the companies LISA found"],
    parts: [{ objective: "research", entity: "company", refs: [["saved_set", "the companies LISA found", "all"]] }],
    kind: "atlas_plan", who: "atlas", capability: "company_research_planning",
    check: (d) => { assert(d.kind === "atlas_plan"); assertEquals(d.reference_origin, "signals"); },
  },
  "11 find, qualify, recommend → a mission (ATLAS → ATLAS → ORION)": {
    msgs: ["Find companies, qualify them, and recommend the best opportunities.", "Source some accounts, check they fit, then tell me the best ones"],
    parts: [{ objective: "source", entity: "company", filters: MFG },
      { objective: "research", entity: "company", refs: [["prior_result", "them", "all"]], deps: ["p1"] },
      { objective: "converse", entity: "company", shape: "answer", deps: ["p2"] }],
    kind: "mission", who: "orion", capability: "opportunity_evaluation",
    check: (d) => {
      assert(d.kind === "mission");
      assertEquals(d.tasks.map((t) => `${t.agent}:${t.capability}`), ["atlas:company_discovery", "atlas:company_verification", "orion:opportunity_evaluation", "orion:opportunity_prioritisation"]);
      assertEquals(d.tasks[1].depends_on, ["t1"]);
      assertEquals(d.tasks[2].depends_on, ["t1"], "ORION needs the discovery");
      assertEquals(d.tasks[2].soft_depends_on, ["t2"], "…and uses verification when it exists");
      assertEquals(d.first.capability, "company_discovery");
    },
  },
  "12 draft a LinkedIn post on the strongest verified trend → LYRA compose (draft only)": {
    msgs: ["Draft a LinkedIn post about the strongest verified market trend.", "Write a LinkedIn post on our best verified trend"],
    parts: [{ objective: "compose", entity: "content", shape: "artifact" }], kind: "router", who: "lyra", capability: "content_draft",
  },
  "13 discovery with 'do not run anything yet; prepare a plan' → LISA plan, plan-only": {
    msgs: ["@LISA Find new funding announcements. Do not run anything yet; prepare a plan."],
    parts: [DISCOVER_EVENTS(["funding"])], kind: "lisa_discovery", who: "lisa", capability: "market_event_discovery",
  },
  "14 run this approved scan once → a control of the existing plan": {
    msgs: ["Run this approved scan once.", "run the approved plan once"],
    parts: [DISCOVER_EVENTS(["expansion"])], kind: "plan_control", who: "lisa", capability: "plan_control",
    check: (d) => { assert(d.kind === "plan_control"); assertEquals(d.control, "run_once"); },
  },
  "15 stop the monitoring plan → a control, nothing new": {
    msgs: ["Stop the monitoring plan.", "pause my monitoring plan"],
    parts: [{ objective: "monitor", entity: "market" }], kind: "plan_control", who: "lisa", capability: "plan_control",
    check: (d) => { assert(d.kind === "plan_control"); assertEquals(d.control, "stop"); },
  },
  "16 resume the previous incomplete mission → ORION resumes from the records": {
    msgs: ["Resume the previous incomplete mission.", "continue the last unfinished mission"],
    parts: [{ objective: "converse", entity: "conversation", shape: "answer" }], kind: "plan_control", who: "orion", capability: "plan_control",
    check: (d) => { assert(d.kind === "plan_control"); assertEquals(d.control, "resume"); },
  },
  "17 explain what is missing from these pending leads → read (ORION)": {
    msgs: ["Explain what is missing from these pending leads."],
    parts: [{ objective: "read", entity: "company", refs: [["saved_set", "these pending leads", "all"]], shape: "answer" }],
    kind: "router", who: "orion", capability: "workspace_answer",
  },
  "18 find new companies but do not verify them → ATLAS sourcing only": {
    msgs: ["Find new companies but do not verify them."],
    // Even a reading that kept the negated ask as a part is narrowed by the approval directive.
    parts: [{ objective: "source", entity: "company" }, { objective: "research", entity: "company", refs: [["prior_result", "them", "all"]], deps: ["p1"] }],
    kind: "router", who: "atlas", capability: "company_discovery",
  },
  "19 verify existing companies without purchasing new records → ATLAS verify_plan": {
    msgs: ["Verify existing companies without purchasing new records."],
    parts: [{ objective: "research", entity: "company", refs: [["saved_set", "existing companies", "all"]] }],
    kind: "atlas_verify", who: "atlas", capability: "company_verification",
  },
  "20 use the available providers and say what cannot be checked (@ATLAS) → the verification plan": {
    msgs: ["@ATLAS use the available providers and tell me what cannot be checked."],
    parts: [{ objective: "research", entity: "company", refs: [["saved_set", "my companies", "all"]] }],
    kind: "atlas_verify", who: "atlas", capability: "company_verification",
  },
  "E1 @LISA find new expansion announcements → discovery plan (the 2026-12-07 failure)": {
    msgs: ["@LISA find new expansion announcements", "@LISA any new plant openings out there? go look", "LISA, search the news for capacity expansions this month"],
    parts: [DISCOVER_EVENTS(["expansion"])], kind: "lisa_discovery", who: "lisa", capability: "market_event_discovery",
    check: (d) => { assert(d.kind === "lisa_discovery"); assertFalse(d.followup_analysis); },
  },
  "E2 @LISA explain my previous signals → analysis": {
    msgs: ["@LISA explain my previous signals", "@LISA what do the signals we already have mean?"],
    parts: [{ objective: "read", entity: "signal", refs: [["saved_set", "my previous signals", "all"]], shape: "answer" }],
    kind: "lisa_analysis", who: "lisa", capability: "signal_analysis",
    check: (d) => { assert(d.kind === "lisa_analysis"); assertEquals(d.mode, "analyze"); },
  },
  "E3 @ORION find our best sales opportunities → ORION reads what is held": {
    msgs: ["@ORION find our best sales opportunities"],
    parts: [{ objective: "read", entity: "company", shape: "answer" }], kind: "router", who: "orion", capability: "workspace_answer",
  },
  "E4 the workflow: US manufacturers with expansion plans → LISA → ATLAS → ATLAS → ORION → ORION": {
    msgs: ["Find US manufacturers that recently announced expansion plans, determine which match our ICP, and recommend the best opportunities."],
    parts: [{ objective: "source", entity: "company", events: ["expansion"], filters: MFG },
      { objective: "research", entity: "company", refs: [["prior_result", "which", "all"]], deps: ["p1"] },
      { objective: "converse", entity: "company", shape: "answer", deps: ["p2"] }],
    kind: "mission", who: "orion", capability: "opportunity_evaluation",
    check: (d) => {
      assert(d.kind === "mission");
      assertEquals(d.tasks.map((t) => `${t.agent}:${t.capability}`), [
        "lisa:market_event_discovery", "atlas:identity_resolution", "atlas:company_verification",
        "orion:opportunity_evaluation", "orion:opportunity_prioritisation"]);
      assertEquals(d.tasks.map((t) => t.depends_on), [[], ["t1"], ["t2"], ["t1"], ["t4"]]);
      assertEquals(d.tasks[3].soft_depends_on, ["t3"]);
      assertEquals(d.first.agent, "lisa");
    },
  },
  "E5 + draft a post → LYRA optional last step": {
    msgs: ["Find manufacturers announcing new plants, tell me the best opportunities and draft a LinkedIn post about the strongest one"],
    parts: [{ objective: "source", entity: "company", events: ["expansion"] },
      { objective: "converse", entity: "company", shape: "answer", deps: ["p1"] },
      { objective: "compose", entity: "content", shape: "artifact", deps: ["p2"] }],
    kind: "mission", who: "orion", capability: "opportunity_evaluation",
    check: (d) => {
      assert(d.kind === "mission");
      const lyra = d.tasks.find((t) => t.agent === "lyra")!;
      assert(lyra.optional); assertEquals(lyra.capability, "content_draft");
      assertEquals(lyra.depends_on, [d.tasks.find((t) => t.capability === "opportunity_prioritisation")!.id]);
    },
  },
  "G1 LinkedIn engagement is not LISA (existing engagement surface)": {
    msgs: ["Find people posting about AI recruiting on LinkedIn"],
    parts: [{ objective: "source", entity: "signal", events: ["post"], shape: "events" }], kind: "router", who: "orion", capability: "workspace_answer",
  },
  "G2 a plain monitor request keeps the existing monitor route (LISA's plan)": {
    msgs: ["Watch Acme for funding news"],
    parts: [{ objective: "monitor", entity: "company", refs: [["named", "Acme"]], events: ["funding"] }],
    kind: "router", who: "lisa", capability: "market_event_discovery",
  },
  "G3 the Signals panel Watch chip is always discovery, whatever the reading": {
    msgs: ["what is going on with manufacturing"], panel: "watch",
    parts: [{ objective: "read", entity: "signal", shape: "answer" }], kind: "lisa_discovery", who: "lisa", capability: "market_event_discovery",
  },
  "G4 the Signals panel Ask chip with a discovery meaning is discovery": {
    msgs: ["Scan for manufacturing expansions."], panel: "ask",
    parts: [DISCOVER_EVENTS(["expansion"])], kind: "lisa_discovery", who: "lisa", capability: "market_event_discovery",
  },
  "G5 @mention without workforce work → the router (the mention is a hint, not a bypass)": {
    msgs: ["@ATLAS draft a post about our new case study"],
    parts: [{ objective: "compose", entity: "content", shape: "artifact" }], kind: "router", who: "lyra", capability: "content_draft",
  },
};

for (const [name, c] of Object.entries(CASES)) {
  Deno.test(`routing ${name}`, () => {
    for (const m of c.msgs) {
      const d = decide(m, c.parts, { panel: c.panel });
      assertEquals([d.kind, d.agent, d.capability], [c.kind, c.who, c.capability], m);
      assert(d.basis !== "fallback", "decided from understanding (or an approval directive), never a keyword fallback");
      c.check?.(d);
    }
  });
}

Deno.test("directives: only approval, spend and plan controls are read from the words", () => {
  assert(readDirectives("Do not run anything yet; prepare a plan.").plan_only);
  assert(readDirectives("Find new companies but do not verify them.").no_verify);
  assert(readDirectives("Verify existing companies without purchasing new records.").no_purchase);
  assertEquals(readDirectives("Run this approved scan once.").control, "run_once");
  assertEquals(readDirectives("Stop the monitoring plan.").control, "stop");
  assertEquals(readDirectives("Resume the previous incomplete mission.").control, "resume");
  for (const m of ["Find manufacturers opening factories.", "@LISA find new expansion announcements", "Explain my previous signals"]) {
    const d = readDirectives(m);
    assertEquals([d.plan_only, d.no_verify, d.no_purchase, d.control], [false, false, false, null], m);
  }
  assertFalse(readDirectives("Run this approved scan once.").plan_only);
  assertEquals(readDirectives("Prepare a one-time scan of US manufacturers. Run it once only.").control, null, "a NEW plan's frequency is not a control");
});

Deno.test("the same meaning in different words reaches the same decision; different meaning in the same words does not", () => {
  const discovery = [DISCOVER_EVENTS(["expansion"])];
  const history: P[] = [{ objective: "read", entity: "signal", refs: [["saved_set", "the expansion signals", "all"]], shape: "answer" }];
  // Identical text, two meanings: the meaning decides.
  assertEquals(decide("@LISA expansion signals", discovery).kind, "lisa_discovery");
  assertEquals(decide("@LISA expansion signals", history).kind, "lisa_analysis");
});

Deno.test("understanding failed: an addressed agent still answers, labelled fallback; nothing is planned for spend", () => {
  const ctx = (m: string, agent: string | null, panel: LisaMode | null = null) => ({ addressed: addressedAgent(agent, m), panelMode: panel, directives: readDirectives(m) });
  const a = fallbackDecision("@LISA find new expansion announcements", ctx("@LISA find new expansion announcements", null));
  assertEquals([a.kind, a.basis], ["lisa_discovery", "fallback"]);
  const b = fallbackDecision("@LISA explain my previous signals", ctx("@LISA explain my previous signals", null));
  assertEquals([b.kind, b.basis], ["lisa_analysis", "fallback"]);
  const c = fallbackDecision("@ATLAS what is missing on Acme?", ctx("@ATLAS what is missing on Acme?", null));
  assertEquals([c.kind, c.basis], ["atlas_plan", "fallback"]);
  const d = fallbackDecision("hello there", ctx("hello there", null));
  assertEquals(d.kind, "router");
});

Deno.test("addressing: an explicit selection or mention is a hint; keywords never choose an agent", () => {
  assertEquals(addressedAgent("atlas", "verify them"), "atlas");
  assertEquals(addressedAgent(null, "@LISA find new announcements"), "lisa");
  assertEquals(addressedAgent(null, "ask ATLAS to verify those"), "atlas");
  assertEquals(addressedAgent(null, "Create a qualification plan for Acme"), null, "the old keyword rule (qualify → ATLAS) is not addressing");
  assertEquals(addressedAgent(null, "content ideas for next week"), null, "the old keyword rule (content ideas → LYRA) is not addressing");
});

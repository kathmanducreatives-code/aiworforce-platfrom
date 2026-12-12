// EXECUTION DIRECTIVES — the only deterministic reading of a workforce message (2026-12-07).
//
// Agentory routes by MEANING (Chat Brain's RequestV1, read in `route.ts`). The phrases here are
// not routing: they are the user's limits on APPROVAL and SPEND ("prepare a plan, do not run it",
// "do not verify them", "without buying new records") and the controls of plans that already
// exist ("run the approved scan once", "stop the monitoring plan", "resume the previous mission").
// Those are contract and approval rules, which stay deterministic on purpose: a model's paraphrase
// must never be the thing that decides whether money is spent or a plan is stopped.
//
// A directive can only NARROW what happens. None of them executes anything: a control is answered
// by pointing at the existing approval surface for that plan. PURE.

export type PlanControl = "run_once" | "stop" | "resume";
export type OnlyAgent = "lisa" | "atlas" | "orion" | "lyra";

export interface Directives {
  /** "do not run anything yet", "just prepare a plan": nothing is executed or queued. */
  plan_only: boolean;
  /** "find companies but do not verify them": no ATLAS verification task is planned. */
  no_verify: boolean;
  /** "without purchasing new records": no LeadOcean / sourcing purchase is planned. */
  no_purchase: boolean;
  /** A control of an EXISTING plan or mission. Never creates a new one. */
  control: PlanControl | null;
  /** "LISA-only task", "only LISA": no other agent is planned for this turn (narrows; never adds). */
  only_agent?: OnlyAgent | null;
}

const PLAN_ONLY = /\b(?:do not|don't|dont|without|never)\s+(?:run|execut\w*|start|launch|spend|buy|trigger|kick off)\b(?:\s+anything)?|\b(?:just|only)\s+(?:plan|prepare)\b|\bprepare\s+(?:a|the)\s+plan\b|\bplan\s+only\b|\b(?:prepare|set up|plan|draft)\s+(?:the|a|this)\s+mission\b|\b(?:plan|prepare|set)\s+(?:it|this|that|everything)(?:\s+up)?\s+first\b|\bmission\s+first\b/i;
const NO_VERIFY = /\b(?:do not|don't|dont|without|but not|not|no|skip)\s+(?:verif\w*|qualif\w*|check\w*)\s*(?:them|those|it|the companies)?\b/i;
const NO_PURCHASE = /\b(?:without|no|do not|don't|dont|never)\s+(?:purchas\w*|buy\w*|paying for)\b[^.?!]{0,30}\b(?:records?|data|leads?|contacts?)\b|\bno new records\b/i;
// A control names an EXISTING plan ("this/that/the approved scan"). "Run it once only" on a request for a
// NEW scan is that plan's frequency, not a control.
const RUN_ONCE = /\brun\s+(?:this|that|my|the)\s+(?:approved\s+)?(?:scan|plan|monitoring plan|watch)\s+(?:once|now)\b|\brun\s+(?:this|that|the|my)\s+approved\b/i;
const STOP = /\b(?:stop|pause|halt|cancel|turn off|disable)\s+(?:the\s+|my\s+|this\s+|that\s+)?(?:\w+\s+){0,2}(?:monitoring|monitor|scan|watch|plan)\b/i;
const RESUME = /\b(?:resume|continue|pick up|carry on with|finish)\s+(?:the\s+|my\s+|our\s+)?(?:previous\s+|last\s+|earlier\s+)?(?:incomplete\s+|unfinished\s+|blocked\s+)?(?:mission|workflow|plan|work)\b/i;

// An agent restriction ("LISA only", "use just ATLAS", "nobody but LISA") is read by the structured understanding
// (RequestV1.execution.agent_restriction) and applied with applyExecution — never by a keyword pattern here.

export function readDirectives(message: string): Directives {
  const m = String(message ?? "");
  // A run/stop/resume control is read first; "run this approved scan once" is not plan-only.
  const control: PlanControl | null = RESUME.test(m) ? "resume" : STOP.test(m) ? "stop" : RUN_ONCE.test(m) ? "run_once" : null;
  return {
    plan_only: PLAN_ONLY.test(m),
    no_verify: NO_VERIFY.test(m),
    no_purchase: NO_PURCHASE.test(m),
    control,
    only_agent: null,
  };
}

/** The understanding's execution instructions applied to the directives. Plan-only only ever tightens. */
export function applyExecution(d: Directives, execution: { plan_only: boolean; agent_restriction: OnlyAgent | null } | null | undefined): Directives {
  if (!execution) return d;
  return { ...d, plan_only: d.plan_only || !!execution.plan_only, only_agent: execution.agent_restriction ?? d.only_agent ?? null };
}

// LISA · the Signals specialist's conversation (Signals page panel).
//
// The panel used to forward plain text to the general chat with no agent, no prompt and no
// mode. Now a panel message carries `{ department: "lisa", lisa_mode }` and is answered by LISA:
//   brief    what the workspace's RECORDED, canonical signals say (and that nothing is recorded
//            when nothing is) — then what to watch, from the Company Brain
//   watch    becomes a monitoring DRAFT plan (handled by the monitor route, not here)
//   analyze  one or more signals against the Company Brain: relevance, verification, what is
//            missing, a recommended action
//   ask      anything about signals, grounded in the same context
// The context is the Company Brain block (with approved memory), the canonical signal rows
// (`signal_events`, newest first) and the monitoring plans. LISA never claims to have collected,
// verified or monitored anything that is not in those rows. PURE.

import { FIXTURE_RULES, renderSignalBriefs, signalBrief, type CanonicalSignalRow } from "./signalHandoff.ts";
import { renderWorkforceIntelligence, type WorkforceIntelligence } from "./workforceIntelligence.ts";

export const LISA_MODES = ["brief", "watch", "analyze", "ask"] as const;
export type LisaMode = typeof LISA_MODES[number];
export const parseLisaMode = (v: unknown): LisaMode =>
  (LISA_MODES as readonly string[]).includes(String(v)) ? String(v) as LisaMode : "ask";

// ── WHICH LISA MODE A TYPED MESSAGE ASKS FOR ────────────────────────────────────────────────
// 2026-12-07, Brain TEST: "@LISA Prepare a one-time scan of US manufacturing companies for new
// plants … Provide supporting sources and explain why each event could represent a buying
// opportunity. Run it once only." was answered as ANALYSIS of the (empty) recorded signals: the
// old rule sent a message to the monitoring plan only when it said "monitor/watch … plan", and
// "explain" made it `analyze`. No plan, no approval card, nothing discovered.
//
// The rule now: a request to FIND NEW market events (scan / discover / find / search / monitor /
// watch / track / look for … signals, expansions, plants, facilities, funding, hiring,
// announcements …) is discovery → `watch`, which is the existing reviewable DRAFT plan (approval
// and Run once are separate steps; nothing is spent here). A request about what is ALREADY
// recorded (summarise / analyse / explain my existing signals, the previous scan, what we found)
// stays historical. A request that asks for both is discovery first: the plan is prepared now and
// the analysis follows once the approved scan has produced evidence.

const DISCOVER_VERB = /\b(scan|scans|scanning|discover|find|search|look(?:ing)? for|monitor|monitoring|watch|track|collect|surface|identify|uncover)\b/i;
const MARKET_EVENT = /\b(signals?|expansions?|expanding|plants?|facilit(?:y|ies)|factor(?:y|ies)|capacity|funding|raises?|rounds?|investments?|hiring|hires|jobs?|announcements?|launch(?:es)?|openings?|buying triggers?|triggers?|events?|developments?|news)\b/i;
const NEW_MARKER = /\b(new|recent|latest|upcoming|this (?:week|month|quarter)|last \d+ days|past \d+ days|one[- ]time|run it once|once only)\b/i;
const HISTORICAL = /\b(existing|recorded|already (?:found|recorded|have)|(?:we|you|lisa) (?:found|recorded|collected)|so far|previous|prior|last scan|earlier scan|past scans?|my signals|our signals|the signals (?:we|you)|scan results|results of (?:the|my|our))\b/i;
const ANALYSE = /\b(analy[sz]e|explain|evaluate|assess|summari[sz]e|review|interpret)\b/i;

/**
 * The LISA mode for a typed message. `panelMode` is the Signals-page chip; an explicit Watch chip
 * is always kept. Discovery wording wins over a Brief/Ask/Analyze chip or an addressed message,
 * because answering a request to find new events from old ones is the failure above.
 */
export function lisaModeForMessage(message: string, panelMode: LisaMode | null = null): LisaMode {
  const m = String(message ?? "");
  if (panelMode === "watch") return "watch";
  if (/\b(monitor|watch)\b[^.?!]*\bplan\b|\bcreate a monitoring\b/i.test(m)) return "watch";
  // "Prepare / run / set up a (one-time) scan / monitoring plan" asks for discovery without naming an event.
  const setUp = /\b(prepare|create|set up|draft|run|start|schedule|plan)\b[^.?!]*\b(scan|monitoring|watch ?list)\b/i.test(m);
  const discovery = (DISCOVER_VERB.test(m) && MARKET_EVENT.test(m)) || setUp;
  const historical = HISTORICAL.test(m);
  // "Analyse the signals we found in the last scan" — historical, even though it names events.
  if (discovery && (!historical || NEW_MARKER.test(m))) return "watch";
  if (panelMode) return panelMode;
  return ANALYSE.test(m) ? "analyze" : /\bbrief\b/i.test(m) ? "brief" : "ask";
}

/** Discovery AND analysis in one request: the plan comes first, the analysis after the run. */
export function asksAnalysisAfterDiscovery(message: string): boolean {
  const m = String(message ?? "");
  return lisaModeForMessage(m) === "watch" && (ANALYSE.test(m) || /\b(why each|supporting sources|buying opportunit\w*|prioriti[sz]e)\b/i.test(m));
}

/** A canonical signal row as LISA reads it (signal_events). */
export interface LisaSignalRow {
  id: string;
  signal_type: string;
  verification_status: string | null;
  confidence: string | null;
  occurred_at: string | null;
  observed_at: string | null;
  source_url: string | null;
  subject_key: string | null;
  normalized_value: Record<string, unknown> | null;
}
export interface LisaPlanRow { status: string; title: string; signal_categories: string[] }

/**
 * The recorded signals as citable text ([S1]…), via the SHARED serializer (signalHandoff.ts):
 * fixture status, provenance, verification, EVERY scoring contribution, gaps and allowed /
 * prohibited actions. (It used to carry the band and the first two reasons only.)
 */
export function signalFacts(rows: readonly LisaSignalRow[]): string[] {
  const block = renderSignalBriefs(rows.map((r) => signalBrief({ workspace_id: "", ...r } as unknown as CanonicalSignalRow)));
  return block.split("\n").filter((l) => !l.startsWith("<"));
}

const MODE_TASK: Record<Exclude<LisaMode, "watch">, string> = {
  brief: "Give a short brief of the RECORDED signals below: what matters most and why, against the Company Brain. If there are none, say plainly that no signals are recorded yet, then recommend the 3 buying signals worth watching for this business and why (from its goals, target customers and declared buying signals).",
  analyze: "Analyse the signals the user points at (or the strongest recorded ones): is the evidence verified, how relevant is it to the Company Brain's target market — explain EVERY scoring contribution listed and the total, not a selection — what is missing (the qualification gaps), and one recommended next action from that signal's ALLOWED actions. List EVERY evidence URL from the signal's 'evidence (N)' line with its source type (never just the primary). When scan history is relevant, report each run's new and merged event counts as recorded. If there are no recorded signals, say so and explain what LISA would need to analyse.",
  ask: "Answer the question as LISA, the Signals specialist, using only the context below. Strategy questions (what to watch, which signals matter) are answered from the Company Brain even when no signals are recorded.",
};

export function lisaSystemPrompt(i: {
  mode: Exclude<LisaMode, "watch">;
  workspaceContext: string | null;
  signals: readonly LisaSignalRow[];
  plans: readonly LisaPlanRow[] | null;
  /** The shared intelligence (signals + scan history + plans). Preferred over `signals` when given. */
  intelligence?: WorkforceIntelligence | null;
}): string {
  const active = (i.plans ?? []).filter((p) => p.status === "active");
  const briefs = i.intelligence ? i.intelligence.signals : i.signals.map((r) => signalBrief({ workspace_id: "", ...r } as unknown as CanonicalSignalRow));
  const hasFixtures = briefs.some((b) => b.is_fixture);
  return [
    "You are LISA, the Signals and market-intelligence specialist of an AI workforce (ORION coordinates; ATLAS finds and qualifies companies; LYRA writes content). You are talking with the owner of this workspace on the Signals page.",
    "",
    `TASK (${i.mode}): ${MODE_TASK[i.mode]}`,
    "",
    "RULES:",
    "- Use ONLY the Company Brain and the recorded signals below. Cite a recorded signal as [S#].",
    "- Never claim you collected, verified, scanned or monitored anything that is not in the recorded signals. Nothing was fetched for this answer.",
    "- A signal is verified only if its row says so. Never present an unverified or AI-generated claim as market evidence.",
    `- Monitoring: ${i.plans === null ? "monitoring plans are not enabled on this project — nothing is being monitored." : active.length ? `${active.length} active monitoring plan(s): ${active.map((p) => p.title).join("; ")}.` : "no monitoring plan is active, so nothing is being monitored right now. Say so if it matters."}`,
    "- Recommend actions only, and only from a signal's ALLOWED actions (review, research with ATLAS, a content idea, include in ORION's brief). Never one of its PROHIBITED actions. Never send outreach or start work.",
    "- When you explain a relevance score, list every contribution with its points and the total, as recorded.",
    ...(hasFixtures ? ["", FIXTURE_RULES] : []),
    "- Plain, specific, no emojis. Use short paragraphs or bullets.",
    "",
    i.workspaceContext ? `<company_brain>\n${i.workspaceContext}\n</company_brain>` : "The Company Brain is not set up, so relevance to this business cannot be judged. Say so.",
    "",
    i.intelligence ? renderWorkforceIntelligence(i.intelligence) : renderSignalBriefs(briefs),
  ].join("\n");
}

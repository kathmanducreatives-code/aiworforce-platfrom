// WHO ANSWERS (cross-agent synchronization, 2026-12-01). PURE.
//
// Root cause of "ATLAS / LYRA requests are answered by ORION": the chat composer computed the
// addressed agent (an @mention, a department panel, an agent's own chat) and NEVER SENT IT;
// pilot-chat had no notion of an addressed agent, so every message but a LISA-panel one took
// ORION's route. Now the request carries `agent`, and this decides the specialist:
//   explicit   the agent the user selected in the UI (sent as `agent`)
//   mention    "@ATLAS …", "ATLAS, …", "ask LYRA to …" in the message
//   auto       narrow, deterministic rules: a QUALIFICATION / research plan for a company LISA
//              has recorded → ATLAS (planning); content TOPICS / IDEAS → LYRA
//   default    ORION (answers directly, or prepares a handoff)
// Sourcing ("find 5 companies …") is NOT intercepted: it keeps the existing ATLAS mission flow
// (preview → Start card → ATLAS V5), developed separately.
export type WorkforceAgent = "orion" | "lisa" | "atlas" | "lyra";
export type RouteReason = "explicit" | "mention" | "auto_qualification" | "auto_content" | "default";

const LEGACY: Record<string, WorkforceAgent> = {
  orion: "orion", pilot: "orion", lisa: "lisa", atlas: "atlas", scout: "atlas", aria: "atlas", hawk: "atlas",
  lyra: "lyra", penn: "lyra", scribe: "lyra", mira: "lyra",
};
export function normalizeAgent(v: unknown): WorkforceAgent | null {
  const k = String(v ?? "").trim().toLowerCase();
  return LEGACY[k] ?? null;
}

const MENTION_RE = /(?:^|\s)@(orion|lisa|atlas|lyra)\b|^(orion|lisa|atlas|lyra)\s*[,:]|\bask (orion|lisa|atlas|lyra)\b/i;
const QUALIFY_RE = /\b(qualif(?:y|ication|ies|ied)|account plan|research plan|fit (?:check|assessment))\b/i;
const CONTENT_RE = /\b(content (?:topics?|ideas?|angles?|themes?)|post (?:ideas?|topics?)|(?:linkedin|blog) (?:content|topics?|post ideas?|ideas?)|topics? for (?:a |our )?(?:linkedin|blog|newsletter))\b/i;
const SOURCING_RE = /\b(find|source|discover|list|get me)\b[^.?!]{0,60}\b(compan(?:y|ies)|leads?|accounts?|prospects?)\b/i;
const NO_EXECUTION_RE = /\b(do not|don't|without)\s+(execute|run|start|launch|contact|reach out|send)/i;
const EXECUTE_RE = /\b(run|execute|start|launch)\b[^.?!]{0,40}\b(discovery|search|sourcing|mission|research)\b/i;

export interface SpecialistRoute {
  agent: WorkforceAgent;
  reason: RouteReason;
  /** The user asked for execution (not just a plan) — never done from these turns. */
  execution_requested: boolean;
  /** A sourcing request: left to the existing ATLAS mission flow. */
  sourcing: boolean;
}

export function routeSpecialist(i: { requested: unknown; message: string; recordedCompanies: readonly string[] }): SpecialistRoute {
  const msg = String(i.message ?? "");
  const execution_requested = EXECUTE_RE.test(msg) && !NO_EXECUTION_RE.test(msg);
  const sourcing = SOURCING_RE.test(msg) && !QUALIFY_RE.test(msg);
  const explicit = normalizeAgent(i.requested);
  if (explicit && explicit !== "orion") return { agent: explicit, reason: "explicit", execution_requested, sourcing };
  const m = msg.match(MENTION_RE);
  const mentioned = m ? normalizeAgent(m[1] ?? m[2] ?? m[3]) : null;
  if (mentioned && mentioned !== "orion") return { agent: mentioned, reason: "mention", execution_requested, sourcing };
  const lower = msg.toLowerCase();
  const namesRecorded = i.recordedCompanies.some((c) => c && lower.includes(c.toLowerCase()));
  if (QUALIFY_RE.test(msg) && namesRecorded) return { agent: "atlas", reason: "auto_qualification", execution_requested, sourcing: false };
  if (CONTENT_RE.test(msg)) return { agent: "lyra", reason: "auto_content", execution_requested, sourcing: false };
  return { agent: "orion", reason: explicit === "orion" ? "explicit" : "default", execution_requested, sourcing };
}

/**
 * WHO WAS ADDRESSED — and nothing else (2026-12-07). The agent the user selected or named
 * ("@ATLAS", "LISA, …", "ask LYRA to …"). No keyword guesses about the work: the objective is
 * decided by understanding (`workforce/route.ts`). ORION is the default coordinator, so
 * addressing ORION is returned as "orion" (a hint like any other), and no address is null.
 */
export function addressedAgent(requested: unknown, message: string): WorkforceAgent | null {
  const explicit = normalizeAgent(requested);
  if (explicit) return explicit;
  const m = String(message ?? "").match(MENTION_RE);
  return m ? normalizeAgent(m[1] ?? m[2] ?? m[3]) : null;
}

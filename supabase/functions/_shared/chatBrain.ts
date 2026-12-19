// THE FIRST READ OF WHAT THE USER WANTS.
//
// ── WHAT THIS OWNS, AND WHAT IT MUST NOT ───────────────────────────────────
//
// GPT owns semantic understanding: which of six objectives an arbitrary
// sentence expresses, what it is about, what evidence it requires, and what it
// leaves unclear. That is a judgement about language, and it is the one thing
// deterministic code has repeatedly failed at here — three classifiers,
// ~1,780 lines, and "who's building out their sales org?" still does not route.
//
// Deterministic code owns everything that follows. This module returns a
// `RequestV1` and nothing else. It does not choose providers, decide
// feasibility, grant spend authority, resolve identity or touch the database.
// `parseRequestStrict` hard-codes the most important half of that boundary:
// whatever the model says about `authority`, the parsed request comes back
// with `may_spend: false`, because permission is workspace policy and a user's
// confirmation, never a model's opinion.
//
// ── NO KEYWORD DICTIONARIES ────────────────────────────────────────────────
//
// There is no phrase table in this file and there must never be one. The
// existing classifiers are regex-first with a model fallback, which is exactly
// why they generalise so poorly: every unseen phrasing is a new patch. The
// prompt below teaches the DISTINCTIONS — what separates reading from
// researching, researching from sourcing — and lets the model apply them to
// wording nobody anticipated.
//
// The distinction that costs money is stated first and repeated, because it is
// the one that must never be got wrong:
//
//   read      answers from evidence already held        spends nothing
//   research  fresh check of an entity the user NAMED   one scoped paid call
//   source    discovery of entities nobody has named    full discovery spend
//
// ── AND WHY A REFUSAL IS A GOOD OUTCOME ────────────────────────────────────
//
// A malformed answer degrades to a clarification, never to a guess. The repair
// pass exists for answers whose SHAPE was wrong; an answer that is confidently
// wrong about the objective is not repairable, and the ambiguity channel is how
// the model says so. `blocking: true` on an unresolved referent stops execution
// rather than picking an entity, because spending against the wrong company is
// the most expensive mistake this system can make.

import {
  gptStructured, type GptDeps, type GptResult,
} from "./gptProvider.ts";
import { routeModel, type ModelRoute } from "./gptModelRouter.ts";
import { SIGNAL_EVENTS, SIGNAL_SUBJECTS } from "./missionSignalDescriptor.ts";
import { REQUEST_OBJECTIVES, REQUEST_ENTITIES, type RequestV1 } from "./requestV1.ts";
import { ASKS_SCHEMA, WORK_REQUESTED_SCHEMA, checkCompleteness, readAsks, readWorkRequested, restoreLostObjectives, type Ask, type RestoredObjective, type Completeness } from "./understandingCompleteness.ts";
import {
  parseRequestStrict, type ParseViolation,
} from "./requestV1Parser.ts";

export const CHAT_BRAIN_VERSION = "chat-brain-v1" as const;

/**
 * WHAT THE MODEL IS TOLD, AND WHY EACH PART IS THERE.
 *
 * Definitions, not examples. A prompt built from examples teaches the examples;
 * this one states the distinctions and requires the model to apply them.
 */
const SYSTEM = `You read a user's message to a B2B sales-intelligence assistant and state what they are asking for.

You decide MEANING only. You never choose tools, never decide what is possible, and never grant permission to spend money. Other systems do that using what you return.

OBJECTIVES — pick exactly one per part.

converse  They want your opinion, judgement, explanation, advice, or ordinary conversation. No work product is expected. Questions ABOUT their strategy, their priorities, what to focus on or do next, their ICP, your reasoning, or costs are converse. So is any question about what their Company Brain or remembered preferences say about their OWN business - goals, target customers, industries to avoid, positioning, proof, sales cycle, decisions: that knowledge is already in front of you, it is not recorded activity.
read      They are asking about evidence the system ALREADY HOLD - past runs, saved leads, recorded signals, things they are already watching, or a status report of that activity ("brief me", "what happened this week", "what needs my attention"). Answering costs nothing and reaches no external source.
research  They want a FRESH check on a specific entity they have NAMED or clearly referred to. One targeted investigation.
source    They want to DISCOVER entities nobody has named yet, matching a description. This is the expensive one.
monitor   They want observation to continue into the FUTURE, or to recur.
compose   They want content produced - a post, a draft, hooks, angles.

THE DISTINCTION THAT MATTERS MOST:
- If the message names or points at a specific entity and asks something fresh about it, that is research.
- If it describes a KIND of entity to go and find, that is source.
- If it asks about what the system already knows or already found, that is read.
Phrasing does not decide this. "Show me", "find", "what", "who" appear in all three. Ask instead: does answering require going and looking, and at something already named or something not yet identified?

If answering only requires ranking, filtering, selecting or summarising things the system has already produced or recorded, that is read - even when the wording sounds like a fresh search. Superlatives over the user's own data ("the strongest", "the best", "the most recent", "the top") select from what is already held; they do not ask for new discovery.

EVERY PART IS JUDGED ON ITS OWN. In a message with several asks, decide each part's objective independently, by what THAT ask needs. Do not let a later expensive ask pull an earlier cheap one up to match it: "look at what I have, then go find more" is read followed by source, not source twice.

DEPARTMENT NAMES the user may use: ORION is you, the executive coordinator (a question to ORION about recorded workspace activity is read; a question about priorities, strategy or what to focus on is converse); ATLAS works on companies and leads; LISA on signals, competitors and market news; LYRA on content and outreach drafts. A department name says WHOSE work is meant — decide the objective from what is asked about it.

MARKET EVENTS. A request to find NEW announcements, events or news in the market (expansions, new plants or facilities, funding rounds, hiring announcements, launches, leadership changes) is source with entity signal, output events, and one requirement per event kind asked for - even when it is addressed to LISA, and even when it also asks you to explain what is found (then the explanation is a second part, read on signal, depending on the first). A question about signals ALREADY recorded or found ("the signals you found yesterday", "explain my previous signals", "summarize what LISA found") is read. A request to find COMPANIES defined only by such an event ("manufacturers opening factories") is source with entity company and that requirement.
CHECKING KNOWN COMPANIES. "Verify", "qualify", "check" or "investigate" companies that were already found or saved is research on company with a reference to them (prior_result or saved_set, cardinality all for a group) - never source. A negated ask ("but do not verify them", "without qualifying") is NOT a part.

ENTITY: ${REQUEST_ENTITIES.join(", ")}.
"competitor" means a rival of the USER'S OWN business - "who are my competitors", "what are my competitors posting". A named company the user is researching for its own sake is "company", not "competitor".
"market" means a category, topic or problem space rather than a specific organisation - an industry, a trend, "what's happening in AI recruiting". A question about a NAMED company is research on a company, not on a market.
"approval" means a draft or action waiting for the user to approve it - "what needs my sign-off", "anything waiting on me to approve", "show me pending approvals". It is not the same as "content", which is what has been written.

REFERENCES — what the message points at. Pick the kind by WHERE the thing lives, not by how it is worded.
named         The user's own words for a specific thing: "Vercel", "acme.com", a URL they pasted.
saved_set     A durable collection in their workspace that exists independently of this conversation: "my leads", "my ICP", "the companies I'm watching", "my pipeline", "the ones I saved". Possessives about their own stored data are almost always this.
prior_result  Something YOU showed them earlier IN THIS CONVERSATION, referred to by position or pronoun: "them", "that one", "the second company", "the third". Use this ONLY when the message points back at a list or result from an earlier turn of this same conversation.

The difference matters: prior_result is resolved against what was displayed in this chat, and nothing else. If you mark a durable workspace collection as prior_result, the request is refused with a question about which company was meant. When the user is talking about their own saved data rather than something you just showed them, it is saved_set.
A message with no earlier turn to point back to cannot contain a prior_result.

CARDINALITY — how many of them the words point at. Set this on every reference.
one   The words select a single member: an ordinal ("the second one", "the third"), a name, or a singular demonstrative ("that company", "it", "this one").
all   The words mean the group as a whole: "those", "them", "these leads", "both of them", "the companies you just showed me", "all of them".
A superlative over a group is still all — "which of those look strongest?" points at every company shown and asks a question ABOUT them. It does not select one; selecting is the answer, not the reference.
Getting this wrong is expensive in one direction only: marking a group as one forces a pointless "which one did you mean?" at a user who was perfectly clear.

COMPLETENESS — set output.completeness on every part.
sample  The ordinary case. A page of results is a fine answer.
all     The user explicitly asked for everything: "the full list", "all of them", "show me all 32", "everything you have". Also use it when they are answering an offer of more with a yes.

REQUIREMENTS are evidence that must hold. Use ONLY these events: ${SIGNAL_EVENTS.join(", ")}.
Subjects: ${SIGNAL_SUBJECTS.join(", ")}.
Put the user's own words for a role in qualifier.role_terms, verbatim - not a normalised form. Their words decide what counts as evidence.
If the message requires evidence you have no event for, do not force it into a near-miss event. Leave requirements empty and record it as ambiguity.

FILTERS narrow a population: industry, business_model, geography, employee_count, stage, company_name, role. employee_count takes {min,max}. Only include what the message actually states. Do not infer a geography or an industry the user did not say. An industry the message DOES say is a filter even when it sits inside an event phrase: "US manufacturing expansions" is industry manufacturing plus geography United States. A company part's filters describe the COMPANIES; a role filter belongs only on a part about people (entity person).

OUTPUT shape: records (a list of entities), events (signal activity), answer (prose), artifact (content).
count is the number they asked for, or null if they named none. Never invent a number.

medium  What they want produced. "text" for anything written - a post, a comment, a rewrite.
        "image" ONLY when they ask for a picture, image, visual, graphic or illustration
        ("make an image for that post", "add a visual"). Text is the default; an image
        costs more, so say image only when they actually asked for one.

AMBIGUITY: anything you could not settle.
blocking = true when acting on the wrong reading could target the wrong entity or spend money wrongly - an unresolved "them", "that one", "the second company". Refusing to guess is correct; guessing is not.
blocking = false when the vagueness only makes a result set wider or narrower.

MIXED MESSAGES: one message can contain several asks. Emit one part per ask, and set depends_on when a later part needs an earlier one's results.

ASKS — before the parts, list EVERY distinct thing the user asks for, in their own words, in "asks". Read the whole message: a question, a clause after a comma, "then …", "and …", a trailing sentence ("Find them first.") are each an ask. Give each one a kind and the id of the part that serves it:
  discover_new        find entities or events nobody has named yet (source / monitor)
  use_existing        read, rank, filter or summarise what the workspace ALREADY holds (read)
  qualify             GATHER NEW EVIDENCE to check, verify, qualify, research or enrich COMPANIES (always a part on entity company, never person — "which of those companies fit our ICP" is qualify; "the best to approach" is evaluate_recommend, not people work): the user asks for that work ("verify them", "check these companies", "research the leads", "enrich", "qualify them"), or "determine which match" companies this same message will find (research on company)
  find_people         identify PEOPLE at companies: decision-makers, buyers, owners, contacts, a named role ("identify the decision-makers", "who runs operations there", "find the plant managers") (research on person, depends_on the part that finds or checks those companies; named roles go in a role filter)
  verify_contacts     check the contact details, emails or current role of people found or named ("verify their emails", "confirm the contacts are current") (research on person, depends_on the part that finds those people)
  assess_fit          judge, rank or compare how well records the workspace ALREADY holds fit the ICP or criteria, and say what evidence is missing ("which of our leads best match our ICP", "what is missing for each") - answered from what is held, even when the records are unverified (read)
  evaluate_recommend  evaluate, prioritise, rank or recommend opportunities, "the best ones to pursue" (converse or read)
  produce_content     write a post, draft, hooks or angles (compose)
  opinion             advice, strategy, explanation with no work product (converse)
  instruction         a qualifier, not an objective: a limit on HOW to proceed ("prepare the mission first", "don't run anything", "do not verify them", "without buying records"), or a scope restriction, exclusion, evidence requirement, spending limit, condition or agent restriction on an objective. An instruction is never a part; its part_id is the part it qualifies, or null when it qualifies the whole message.
Every ask other than an instruction has its own part. Two different kinds of work are never merged into one part.
ONE CLAUSE CAN HOLD SEVERAL ASKS. Split by WHAT IS DONE TO WHAT: "use ATLAS to verify the companies and identify the decision-makers" is two asks - qualify (the companies) and find_people (people at them) - even though one agent does both and they share one sentence. Work on companies and work on people at those companies are always separate asks and separate parts, on the same company population.
WORK REQUESTED — separately from "asks", tick in "work_requested" every KIND of work (every ask kind except instruction) the message requests, judged from the whole message. It is a checklist, not a list of asks: each kind once. It must agree with "asks": every kind ticked there is the kind of at least one ask.
OBJECTIVES vs QUALIFIERS. Only an independent objective is a part. Everything else the user says QUALIFIES an objective and is stored on the part it qualifies, never as a part of its own:
- scope (industry, geography, size, time window): that part's filters and recency_days;
- negative instructions ("exclude", "not", "except", "leave out", "no …"): constraints.exclusions, one per excluded thing, in the user's words. An excluded event kind is kind "event" with that event, and is NEVER also a requirement. An excluded kind of site, industry, region or company is kind facility / industry / geography / company;
- restrictions ("X only", "just X", "nothing but X"): the requirements are exactly X and constraints.requirements_exclusive is true;
- evidence the user requires for each result ("with the investment amount and a source link"): constraints.evidence, in their words;
- spending and volume limits ("at most 3 searches", "read no more than 6 sources", "under $1"): constraints.limits;
- conditional inclusions ("include mixed-use sites only if manufacturing is confirmed"): constraints.conditions, verbatim;
- execution and approval ("draft only", "do not run it", "prepare it first") and agent restrictions ("only LISA should handle this"): the top-level execution object (plan_only, agent_restriction). Set agent_restriction only when the user restricts the work to one agent.
In "asks", every qualifier is kind instruction with the part_id of the part it qualifies. Reading facts out of the announcements a discovery finds (amounts, locations, dates, jobs) is part of that discovery, not a separate objective.

WORK ON WHAT THIS MESSAGE WILL FIND. When one message asks to find companies or events AND to do more with them, the later asks operate on results that do not exist yet:
- "determine which match our ICP", "check which fit", "qualify them", "verify which are a fit" after a discovery ask is qualify: research on company, depends_on the discovery part. Their fit is not established yet, so it is never read. The rule that rankings and superlatives select from what is already held applies only to data held BEFORE this message, never to what an earlier part of this same message will find.
- "recommend the best opportunities", "which should we prioritise", "tell me the best ones to pursue" after a discovery or a qualification is evaluate_recommend: its own part (converse, entity company, output answer), depends_on the qualification part if there is one, else the discovery part.
- A request phrased as one question can hold two asks: "Which expanding manufacturers should we prioritise? Find them first." is discover_new (source on company, requirement expansion) and evaluate_recommend (converse, depends_on it).
- Planning instructions limit execution; they never remove, merge or replace asks. Read the asks exactly as if the instruction were absent: "Find X, check which fit our ICP and recommend the best. Prepare the mission first." is three parts plus one instruction - never a single converse part about planning.
- Companies the workspace ALREADY holds can be ranked, compared, assessed against the ICP or summarised from what is held, even when they are unverified (assess_fit or use_existing, read). Missing evidence is REPORTED, not fetched: asking what is missing, or recommending verification, is not a request to verify. Only an explicit request to verify, check, research or enrich held records is qualify (research). Do not turn every question about companies into research.

Return only JSON matching the schema.`;

// ── THE MODEL-FACING SCHEMA IS STRICTER THAN `RequestV1` ──────────────────
//
// Structured outputs require every property to declare a concrete `type`, every
// object to set `additionalProperties: false`, and `required` to list EVERY
// key — optional fields are expressed as nullable types, not omitted ones.
//
// `RequestFilter.value` is `unknown` in the universal contract because a filter
// value legitimately varies: a list of industries, a {min,max} headcount, a
// name. That cannot be expressed to the model, which rejected the first schema
// outright. So the wire shape splits it into two typed fields — `values` for
// lists and `range` for bounds — and the parser folds them back into `value`.
// The universal contract does not bend to the wire format; the wire format
// carries what the contract needs.
const nullableStr = { type: ["string", "null"] };
const strList = { type: "array", items: { type: "string" } };

const RESPONSE_SCHEMA = {
  name: "request_understanding",
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["asks", "work_requested", "parts", "execution", "ambiguity", "confidence"],
    properties: {
      execution: {
        type: "object", additionalProperties: false,
        required: ["plan_only", "agent_restriction"],
        properties: {
          plan_only: { type: "boolean" },
          agent_restriction: { type: ["string", "null"], enum: ["lisa", "atlas", "orion", "lyra", null] },
        },
      },
      parts: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["id", "objective", "subject", "requirements", "constraints", "output", "depends_on"],
          properties: {
            id: { type: "string" },
            objective: { type: "string", enum: [...REQUEST_OBJECTIVES] },
            subject: {
              type: "object",
              additionalProperties: false,
              required: ["entity", "references", "filters"],
              properties: {
                entity: { type: "string", enum: [...REQUEST_ENTITIES] },
                references: {
                  type: "array",
                  items: {
                    type: "object", additionalProperties: false,
                    required: ["kind", "value", "cardinality"],
                    properties: {
                      kind: { type: "string", enum: ["named", "saved_set", "prior_result"] },
                      value: { type: "string" },
                      cardinality: { type: "string", enum: ["one", "all"] },
                    },
                  },
                },
                filters: {
                  type: "array",
                  items: {
                    type: "object", additionalProperties: false,
                    required: ["field", "op", "values", "range"],
                    properties: {
                      field: { type: "string" },
                      op: { type: "string", enum: ["eq", "in", "range", "contains", "not"] },
                      /** For eq / in / contains / not. Empty when `range` is used. */
                      values: strList,
                      /** For range. Null when `values` is used. */
                      range: {
                        type: ["object", "null"],
                        additionalProperties: false,
                        required: ["min", "max"],
                        properties: {
                          min: { type: ["number", "null"] },
                          max: { type: ["number", "null"] },
                        },
                      },
                    },
                  },
                },
              },
            },
            requirements: {
              type: "array",
              items: {
                type: "object", additionalProperties: false,
                required: ["event", "subject", "phrase", "recency_days", "qualifier"],
                properties: {
                  event: { type: "string", enum: [...SIGNAL_EVENTS] },
                  subject: { type: "string", enum: [...SIGNAL_SUBJECTS] },
                  phrase: { type: "string" },
                  recency_days: { type: ["number", "null"] },
                  qualifier: {
                    type: "object",
                    additionalProperties: false,
                    required: ["role_terms", "role_families", "topic", "region",
                      "round_type", "direction"],
                    properties: {
                      role_terms: strList,
                      role_families: strList,
                      topic: nullableStr,
                      region: nullableStr,
                      round_type: nullableStr,
                      direction: nullableStr,
                    },
                  },
                },
              },
            },
            constraints: {
              type: "object", additionalProperties: false,
              required: ["exclusions", "requirements_exclusive", "evidence", "limits", "conditions"],
              properties: {
                exclusions: {
                  type: "array",
                  items: {
                    type: "object", additionalProperties: false,
                    required: ["kind", "value", "event"],
                    properties: {
                      kind: { type: "string", enum: ["event", "facility", "industry", "geography", "company", "other"] },
                      value: { type: "string" },
                      event: { type: ["string", "null"], enum: [...SIGNAL_EVENTS, null] },
                    },
                  },
                },
                requirements_exclusive: { type: "boolean" },
                evidence: strList,
                limits: {
                  type: "object", additionalProperties: false,
                  required: ["max_searches", "max_source_reads", "max_results", "max_spend_usd"],
                  properties: {
                    max_searches: { type: ["number", "null"] },
                    max_source_reads: { type: ["number", "null"] },
                    max_results: { type: ["number", "null"] },
                    max_spend_usd: { type: ["number", "null"] },
                  },
                },
                conditions: strList,
              },
            },
            output: {
              type: "object", additionalProperties: false,
              required: ["shape", "count", "completeness", "medium"],
              properties: {
                shape: { type: "string", enum: ["records", "events", "answer", "artifact"] },
                count: { type: ["number", "null"] },
                completeness: { type: "string", enum: ["sample", "all"] },
                medium: { type: "string", enum: ["text", "image"] },
              },
            },
            depends_on: strList,
          },
        },
      },
      asks: ASKS_SCHEMA,
      work_requested: WORK_REQUESTED_SCHEMA,
      ambiguity: {
        type: "array",
        items: {
          type: "object", additionalProperties: false,
          required: ["part_id", "field", "question", "blocking"],
          properties: {
            part_id: nullableStr,
            field: { type: "string" },
            question: { type: "string" },
            blocking: { type: "boolean" },
          },
        },
      },
      confidence: { type: "number" },
    },
  },
};

export interface ChatBrainContext {
  /** The durable workspace block — Company Brain, ICP, offer, buyers. C0. */
  workspaceContext?: string | null;
  /**
   * The agent the user addressed (selected, @mentioned, "ask X"). A HINT about whose work is meant;
   * the objective is still decided from what is asked (workforce/route.ts).
   */
  addressedAgent?: string | null;
  /** Recent turns, oldest first. Bounded by the caller. */
  conversation?: Array<{ role: "user" | "assistant"; content: string }>;
  onRoute?: (r: ModelRoute) => void;
  log?: (msg: string, meta?: unknown) => void;
}

/** The semantic completeness check (understandingCompleteness.ts) and what the repair did about it. */
export interface CompletenessOutcome extends Completeness {
  asks: Ask[];
  /** A repair was sent because of a semantic violation. */
  repair_sent: boolean;
  /** After that repair: "resolved", "still_incomplete" (repaired reading used), or "repair_unusable" (first reading kept). */
  repair_result: "resolved" | "still_incomplete" | "repair_unusable" | null;
  /** Violations left on the reading that is used (empty when resolved or never found). */
  remaining: string[];
  /** People objectives the checklist ticked that the repaired reading still lost, put back structurally. */
  restored?: RestoredObjective[];
}
export type ChatBrainOutcome =
  | { ok: true; request: RequestV1; repairs: string[]; repaired: boolean; completeness?: CompletenessOutcome }
  | { ok: false; reason: "provider_failure" | "unreadable"; violations: ParseViolation[] };

function userPrompt(utterance: string, ctx: ChatBrainContext): string {
  const parts: string[] = [];
  if (ctx.workspaceContext) {
    // GROUNDING, NOT INSTRUCTION. The workspace block tells the model what "my
    // ICP" refers to; it must not become a source of requirements the user did
    // not ask for.
    parts.push(`WORKSPACE CONTEXT (for resolving what the user refers to — never a source of requirements they did not state):\n${ctx.workspaceContext}`);
  }
  const convo = (ctx.conversation ?? []).slice(-6);
  if (convo.length) {
    parts.push(`RECENT CONVERSATION:\n${convo.map((m) => `${m.role}: ${m.content}`).join("\n")}`);
  }
  if (ctx.addressedAgent) {
    parts.push(`ADDRESSED TO: ${ctx.addressedAgent.toUpperCase()} (whose work is meant — not what is asked; decide each part's objective from the words)`);
  }
  parts.push(`MESSAGE:\n${utterance}`);
  return parts.join("\n\n");
}

/**
 * Read one message into a request.
 *
 * Two calls at most: the read, and ONE repair, when the answer's SHAPE was
 * wrong or when the read was CUT OFF at its output limit. A second failure
 * degrades to `unreadable` / `provider_failure`, which the caller turns into a
 * clarification — never into a default objective.
 */
export const UNDERSTANDING_MAX_TOKENS = 1500;
/** The one retry after a cut-off read: concise, with room to finish. */
export const UNDERSTANDING_RETRY_MAX_TOKENS = 3000;

/** After the one model repair: put back lost people objectives (bounded, structural) and re-check. */
function restore(request: RequestV1, asks: Ask[], check: Completeness, ticked: ReturnType<typeof readWorkRequested>) {
  if (!check.lost?.length) return { request, asks, check, restored: [] as RestoredObjective[] };
  const r = restoreLostObjectives(request, asks, check.lost);
  if (!r.restored.length) return { request, asks, check, restored: r.restored };
  return { request: r.request, asks: r.asks, check: checkCompleteness(r.request, r.asks, ticked), restored: r.restored };
}

export async function understandRequest(
  utterance: string, ctx: ChatBrainContext, deps: GptDeps,
): Promise<ChatBrainOutcome> {
  const log = ctx.log ?? (() => {});

  const attempt = async (stage: "request_understanding" | "request_understanding_repair",
    extra?: string, maxTokens = UNDERSTANDING_MAX_TOKENS) => {
    const route = routeModel(stage, {});
    ctx.onRoute?.(route);
    const r: GptResult<unknown> = await gptStructured<unknown>({
      purpose: route.stage,
      system: extra ? `${SYSTEM}\n\nYour previous answer was rejected: ${extra}\nReturn a corrected answer.` : SYSTEM,
      user: userPrompt(utterance, ctx),
      schema: RESPONSE_SCHEMA as unknown as { name: string; schema: Record<string, unknown> },
      maxTokens,
      model: route.model,
      reasoningEffort: route.reasoning_effort,
      tier: route.tier,
      routing_reason: route.reason,
    }, deps);
    return r;
  };

  const first = await attempt("request_understanding");
  if (!first.ok && first.code === "incomplete_response") {
    // CUT OFF, not misread (TEST 2026-11-23, R1.2 F6: the read stopped at its
    // 1,500-token limit and the turn was answered unread). The same single
    // repair the shape check uses: told why, asked to be concise, given room.
    log("chat_brain_truncated", { detail: first.detail });
    const retry = await attempt("request_understanding_repair",
      "it exceeded the output limit and was cut off. Return the same structure concisely: one entry per distinct part, no repeated or speculative entries",
      UNDERSTANDING_RETRY_MAX_TOKENS);
    if (!retry.ok) {
      log("chat_brain_provider_failed", { code: retry.code, detail: retry.detail, after: "truncation_retry" });
      return { ok: false, reason: "provider_failure", violations: [] };
    }
    const reparsed = parseRequestStrict(retry.value, utterance);
    if (reparsed.request) return { ok: true, request: reparsed.request, repairs: reparsed.repairs, repaired: true };
    log("chat_brain_unreadable", { violations: reparsed.violations, after: "truncation_retry" });
    return { ok: false, reason: "unreadable", violations: reparsed.violations };
  }
  if (!first.ok) {
    log("chat_brain_provider_failed", { code: first.code, detail: first.detail });
    return { ok: false, reason: "provider_failure", violations: [] };
  }

  const parsed = parseRequestStrict(first.value, utterance);
  if (parsed.request) {
    // WELL-FORMED IS NOT COMPLETE. A compound request whose reading lost or merged an ask gets the
    // same single repair a malformed one gets, told exactly which ask is missing. Single-ask
    // requests are never checked, so they cost nothing extra.
    const asks = readAsks(first.value);
    const check = checkCompleteness(parsed.request, asks, readWorkRequested(first.value));
    if (check.violations.length) {
      log("chat_brain_incomplete", { violations: check.violations, asks: asks.map((a) => ({ kind: a.kind, part: a.part_id })) });
      const second = await attempt("request_understanding_repair",
        `the reading is well-formed but INCOMPLETE: ${check.violations.join("; ")}. Keep every ask in "asks", give each work ask its own part with the right objective and depends_on`);
      const reparsed = second.ok ? parseRequestStrict(second.value, utterance) : null;
      if (reparsed?.request) {
        const asks2 = readAsks(second.ok ? second.value : null);
        // The repair is checked against the FIRST checklist too: a kind the first reading ticked
        // cannot disappear by being dropped from the repaired checklist.
        const ticked = [...new Set([...readWorkRequested(first.value), ...readWorkRequested(second.ok ? second.value : null)])];
        const recheck = checkCompleteness(reparsed.request, asks2, ticked);
        const fixed = restore(reparsed.request, asks2, recheck, ticked);
        log("chat_brain_completeness_repair", { resolved: fixed.check.violations.length === 0, remaining: fixed.check.violations, restored: fixed.restored });
        return { ok: true, request: fixed.request, repairs: reparsed.repairs, repaired: true,
          completeness: { ...fixed.check, asks: fixed.asks, repair_sent: true, repair_result: fixed.check.violations.length ? "still_incomplete" : "resolved", remaining: fixed.check.violations, ...(fixed.restored.length ? { restored: fixed.restored } : {}) } };
      }
      // The repair failed or was unreadable: the first, well-formed reading is still usable.
      const fixed = restore(parsed.request, asks, check, readWorkRequested(first.value));
      log("chat_brain_completeness_repair", { resolved: false, unusable: true, restored: fixed.restored });
      return { ok: true, request: fixed.request, repairs: parsed.repairs, repaired: false,
        completeness: { ...fixed.check, asks: fixed.asks, repair_sent: true, repair_result: "repair_unusable", remaining: fixed.check.violations, ...(fixed.restored.length ? { restored: fixed.restored } : {}) } };
    }
    log("chat_brain_understood", {
      objective: parsed.request.objective, parts: parsed.request.parts.length,
      repairs: parsed.repairs.length,
      // THE STRUCTURE THE ROUTER DECIDES ON, and nothing the user typed: a
      // refusal downstream (`objective_not_servable`, `mission_compilation_
      // blocked`) was undiagnosable in production without it.
      shape: parsed.request.parts.map((p) => ({
        objective: p.objective, entity: p.subject.entity, output: p.output.shape, count: p.output.count,
        references: (p.subject.references ?? []).map((r) => r.kind),
        filters: (p.subject.filters ?? []).map((f) => f.field),
        requirements: (p.requirements ?? []).map((q) => `${q.event}${q.recency_days ? `/${q.recency_days}d` : ""}`),
        depends_on: p.depends_on ?? [],
      })),
      asks: asks.map((a) => a.kind),
    });
    return { ok: true, request: parsed.request, repairs: parsed.repairs, repaired: false,
      completeness: { ...check, asks, repair_sent: false, repair_result: null, remaining: [] } };
  }

  // THE SHAPE WAS WRONG. One repair, told exactly what failed.
  log("chat_brain_rejected", { violations: parsed.violations });
  const second = await attempt("request_understanding_repair", parsed.violations.join(", "));
  if (!second.ok) {
    return { ok: false, reason: "provider_failure", violations: parsed.violations };
  }
  const reparsed = parseRequestStrict(second.value, utterance);
  if (reparsed.request) {
    return { ok: true, request: reparsed.request, repairs: reparsed.repairs, repaired: true };
  }
  log("chat_brain_unreadable", { violations: reparsed.violations });
  return { ok: false, reason: "unreadable", violations: reparsed.violations };
}

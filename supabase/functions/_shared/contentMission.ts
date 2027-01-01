// WHAT A COMMENT RUN IS ALLOWED TO DO. Content's own mission, beside the lead mission and never in place of it.
//
// A lead mission authorises sourcing companies and people. Answering a post is a different job, and borrowing a lead
// mission for it would be a hole in that gate. So Content states its own request, with its own limits:
//
//   answer_post     the person supplied the post. No provider, no search, no account: one writing call, under the
//                   writing limits that already exist.
//   discover_posts  look for posts to answer. It needs ALL of: a source that the shared research engine lists as
//                   validated and licensed for this use, the person's own confirmation, a cost within the run's limit,
//                   and the switch. No such source exists today, so it is refused, and the refusal says so.
//
// Nothing here calls a provider, and an authorised content mission does not pass the lead gate in `orchestrate`.
// PURE.

import { POST_PROBLEM_TEXT, type PostProblem, readSuppliedPost, sensitiveSubject, type SuppliedPost } from "./suppliedPost.ts";

export const CONTENT_MISSION_VERSION = "content-mission-v1" as const;
export const DISCOVERY_ENV = "CONTENT_POST_DISCOVERY";

/** A source as the shared research engine describes it (research/sources.ts). Only what the decision needs. */
export interface DiscoverySource { id: string; validated: boolean; licence: "allowed" | "unconfirmed" | "internal_only" | "public_source"; agents: readonly string[]; finds_posts: boolean; max_usd: number }

export type ContentMission =
  | { version: typeof CONTENT_MISSION_VERSION; kind: "answer_post"; workspace_id: string; content_item_id: string; post: SuppliedPost; allows: { providers: readonly []; max_provider_usd: 0; publishes: false } }
  | { version: typeof CONTENT_MISSION_VERSION; kind: "discover_posts"; workspace_id: string; allows: { providers: readonly [string]; max_provider_usd: number; max_posts: number; publishes: false } };

export type MissionRefusal = PostProblem | "sensitive_post" | "discovery_off" | "no_authorized_source" | "not_confirmed" | "over_budget";
export type MissionDecision = { ok: true; mission: ContentMission } | { ok: false; code: MissionRefusal; message: string };

export const DISCOVERY_UNAVAILABLE = "I can't search LinkedIn for posts: no data source is approved for that yet. Nothing was searched or charged. " +
  "To answer a post you have seen, open Content, choose Comments, and paste its text. I will say whether it is worth answering and draft a reply.";

export function authorizeAnswer(i: { workspaceId: string; itemId: string; post: unknown; now: Date }): MissionDecision {
  const r = readSuppliedPost(i.post, i.now);
  if (!r.ok) return { ok: false, code: r.problem, message: `${POST_PROBLEM_TEXT[r.problem]} Nothing was written or charged.` };
  const about = sensitiveSubject([r.post.text, ...r.post.replies].join("\n"));
  if (about && !r.post.sensitive_ok) {
    return { ok: false, code: "sensitive_post", message: `This post seems to be about ${about}. A comment from a company can do harm there. Confirm that you want to answer it. Nothing was written or charged.` };
  }
  return { ok: true, mission: { version: CONTENT_MISSION_VERSION, kind: "answer_post", workspace_id: i.workspaceId, content_item_id: i.itemId, post: r.post, allows: { providers: [], max_provider_usd: 0, publishes: false } } };
}

export function authorizeDiscovery(i: {
  workspaceId: string; env: (k: string) => string | undefined; sources: readonly DiscoverySource[];
  /** The person confirmed this search and its highest cost. */ confirmed: boolean;
  limitUsd: number; maxPosts: number;
}): MissionDecision {
  const no = (code: MissionRefusal, message: string): MissionDecision => ({ ok: false, code, message });
  const source = i.sources.find((s) => s.finds_posts && s.validated && s.licence === "allowed" && s.agents.includes("lyra"));
  if (!source) return no("no_authorized_source", DISCOVERY_UNAVAILABLE);
  if (i.env(DISCOVERY_ENV) !== "on") return no("discovery_off", DISCOVERY_UNAVAILABLE);
  if (!i.confirmed) return no("not_confirmed", "Confirm this search and its highest cost first. Nothing was searched or charged.");
  if (!(source.max_usd >= 0) || !(i.limitUsd > 0) || source.max_usd > i.limitUsd) return no("over_budget", "This search could cost more than its limit, so it was not started. Nothing was charged.");
  return { ok: true, mission: { version: CONTENT_MISSION_VERSION, kind: "discover_posts", workspace_id: i.workspaceId, allows: { providers: [source.id], max_provider_usd: source.max_usd, max_posts: Math.max(1, Math.min(10, Math.trunc(i.maxPosts) || 1)), publishes: false } } };
}

/** Sources that may look for posts. Empty: the LinkedIn actors in the code are neither validated nor licensed for this. */
export const POST_SOURCES: readonly DiscoverySource[] = [];

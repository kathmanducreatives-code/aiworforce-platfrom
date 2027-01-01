// IS THIS POST WORTH ANSWERING? Advice for a person, before anything is written or paid for.
//
// Separate from content ideas on purpose (report.ts): a post of our own needs news and something to say; an answer
// needs somebody's question and a reason for us, of all people, to respond. Relevance comes from the Company Brain,
// never from a fixed list of sales words. Each point names what it was given for, and what we could not know is said.
//
// Popularity does not count towards it: many likes is no reason to speak.
// PURE. No model, no network.

import { exclusionMatches, phraseMatches } from "../exclusionPhrase.ts";
import { sensitiveSubject, type SuppliedPost } from "../suppliedPost.ts";
import type { BrainForContent } from "./inputs.ts";
import { touches } from "./report.ts";
import { ageInDays, termsOf } from "./topics.ts";

export type AnswerKind = "answer_question" | "share_experience" | "add_distinction" | "ask_question" | "congratulate" | "none";
export interface PostAssessment {
  verdict: "answer" | "maybe" | "skip";
  score: number;
  kind: AnswerKind;
  /** One sentence: what the answer could do. */
  approach: string;
  reasons: { says: string; points: number }[];
  /** Why not. A stop outranks any score. */
  stops: string[];
  unsure: string[];
  sensitive: string | null;
}

const ASKS = /\?(?:\s|$)|\b(?:what do you think|how do you|how are you|anyone (?:else|know|have)|looking for (?:advice|recommendations|input)|curious (?:how|what|if)|thoughts)\b/i;
const OPINION = /\b(?:unpopular opinion|hot take|i believe|i think|most (?:teams|companies|people|founders)|stop \w+ing|myth|wrong about|should(?:n't| not)?)\b/i;
const LESSON = /\b(?:we learned|i learned|lessons?|mistakes?|here's what|what worked|what didn't|we tried|struggl\w+|hard(?:est)? part)\b/i;
const NEWS = /\b(?:excited to (?:announce|share)|thrilled to|proud to|happy to (?:announce|share)|we(?:'ve| have)? raised|promoted to|new role|joining|joined)\b/i;
const ADVERT = /\b(?:book a demo|sign up (?:now|today)|use code|link in (?:the )?(?:comments|bio)|comment ["“']?\w+["”']? (?:and|below)|dm me|we(?:'re| are) hiring|register (?:now|here)|free trial)\b/i;

const quote = (t: string) => `“${t.length > 90 ? `${t.slice(0, 89)}…` : t}”`;

export function assessPost(post: SuppliedPost, b: BrainForContent, now: Date): PostAssessment {
  const text = post.text, words = new Set(termsOf(text)), reasons: PostAssessment["reasons"] = [], stops: string[] = [], unsure: string[] = [];
  const give = (points: number, says: string) => { reasons.push({ says, points }); };

  const excluded = b.exclusions.find((e) => exclusionMatches(`${text} ${post.role ?? ""}`, e));
  if (excluded) stops.push(`Your Company Brain rules out ${quote(excluded)}.`);
  const rival = b.competitors.find((c) => phraseMatches(`${post.author ?? ""} ${post.role ?? ""}`, c));
  if (rival) stops.push(`The author seems to be from ${rival}, a competitor of yours.`);
  const sensitive = sensitiveSubject(text);
  if (sensitive) stops.push(`It seems to be about ${sensitive}. A comment from a company can do harm there.`);
  // An advert often opens with a question. One that ends with a question is asking somebody something.
  const advert = ADVERT.test(text) && !/\?\s*$/.test(text);
  if (advert) stops.push("It is an advertisement or a call to sign up, not a conversation.");

  // ── does it concern us ────────────────────────────────────────────────────
  const pain = b.problems.find((p) => touches(words, p)), offer = b.offers.find((p) => touches(words, p)), goal = b.goals.find((g) => touches(words, g.text));
  if (pain) give(30, `It is about a problem your buyers have: ${quote(pain)}.`);
  else if (offer) give(22, `It is close to what you sell: ${quote(offer)}.`);
  else if (goal) give(15, `It touches your goal: ${quote(goal.text)}.`);

  const reader = post.role ? b.audiences.find((a) => phraseMatches(post.role!, a) || touches(new Set(termsOf(post.role!)), a)) : undefined;
  const industry = b.industries.find((x) => phraseMatches(`${post.role ?? ""} ${text}`, x));
  if (reader) give(25, `The author fits your audience: ${reader}.`);
  else if (b.audiences.some((a) => phraseMatches(text, a)) || industry) give(12, `It speaks to people you serve${industry ? ` (${industry})` : ""}.`);
  if (!post.role) unsure.push("You did not say who wrote it, so we cannot tell whether they fit your audience.");

  // ── do we have anything to add ────────────────────────────────────────────
  const point = [...b.our_points, ...b.claimable].find((p) => touches(words, p));
  if (point) give(20, `You have something of your own to add: ${quote(point)}.`);
  else unsure.push("Your Company Brain holds no point of your own on this. Say what you have seen yourself, or ask a question.");

  // ── is there an opening ───────────────────────────────────────────────────
  const asks = ASKS.test(text), lesson = LESSON.test(text), opinion = OPINION.test(text), news = NEWS.test(text);
  if (asks) give(15, "It asks a question."); else if (lesson || opinion) give(10, lesson ? "It shares an experience you can add to." : "It takes a position you can respond to.");

  const age = ageInDays(post.posted_at, now);
  if (age === null) unsure.push("No date was given, so the conversation may be over.");
  else if (age <= 3) give(10, "It was posted in the last three days.");
  else if (age <= 10) give(5, "It was posted in the last ten days.");
  else if (age > 30) stops.push(`It was posted ${age} days ago. The conversation is most likely over.`);
  if (!post.replies.length) unsure.push("You pasted no replies, so we cannot tell whether your point was already made.");
  if (!b.fingerprint) unsure.push("There is no Company Brain yet, so relevance to your business could not be judged.");

  const score = reasons.reduce((n, r) => n + r.points, 0), concerns = !!(pain || offer || goal);
  const kind: AnswerKind = stops.length ? "none" : asks && point ? "answer_question" : point && lesson ? "share_experience" : point ? "add_distinction"
    : news && !concerns ? "congratulate" : concerns || asks ? "ask_question" : "none";
  const approach: Record<AnswerKind, string> = {
    answer_question: `Answer the question with your own point: ${quote(point ?? "")}.`,
    share_experience: `Add your own experience to theirs: ${quote(point ?? "")}.`,
    add_distinction: `Respond to one thing it says with your own point: ${quote(point ?? "")}.`,
    ask_question: "Ask one specific question about what they describe. Do not present a view you have not stated in your Company Brain.",
    congratulate: "A short, personal congratulation at most. There is no reason to bring up your business.",
    none: "Leave this one.",
  };
  const verdict = stops.length ? "skip" : concerns && score >= 55 ? "answer" : concerns && score >= 30 ? "maybe" : "skip";
  if (!stops.length && !concerns) unsure.push("Nothing in it connects to your buyers' problems, what you sell or your goals.");
  return { verdict, score, kind: verdict === "skip" && kind !== "congratulate" ? "none" : kind, approach: approach[verdict === "skip" && kind !== "congratulate" ? "none" : kind], reasons, stops, unsure, sensitive };
}

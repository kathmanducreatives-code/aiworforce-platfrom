// WHAT MUST BE TRUE OF A DRAFT BEFORE A PERSON MAY APPROVE IT.
//
// Audit 2026-12-29 (B5, B6): a draft could state a made-up number, a customer that does not exist, a
// quote nobody said or a position the Company Brain forbids, and nothing looked. Any member could then
// approve it with one click.
//
// Three severities, one meaning each:
//   block  the draft cannot be approved until it is corrected: broken text, a material claim nothing we
//          hold supports, somebody else's news told as ours, a claim the team ruled out
//   warn   a person must read it and say they accept it; that decision is recorded with the approval
//   note   a writing suggestion; never stands in the way
//
// The rules only look at the text and at what we hold (Brain, stored evidence, the person's own brief).
// They cannot prove a sentence true. They catch claims that nothing on file supports, and they are
// deterministic, so the same draft always gets the same answer in the app and on the server.
//
// PURE. No network, no model, no database.

import {
  artifactText, claimsSomeoneElsesNews, isContentFormatKind, normalizeArtifact,
  type ContentArtifact, type SourceRelationship,
} from "./contentFormats.ts";
import { looksLikeJson } from "./contentReply.ts";
import type { ContentBrain, RecentContent } from "./contentBrainContext.ts";
import type { ContentEvidence } from "./contentEvidence.ts";
import { readSuppliedPost, sensitiveSubject, type SuppliedPost, suppliedPostOf } from "./suppliedPost.ts";

export const CONTENT_CHECKS_VERSION = "content-checks-v2" as const;

export type FindingSeverity = "block" | "warn" | "note";
export interface ContentFinding {
  /** Stable for the same draft, so an acknowledgement names exactly one finding. */
  id: string;
  code: string;
  severity: FindingSeverity;
  message: string;
  /** The words the finding is about. */
  excerpt: string | null;
}

export interface ContentCheckInput {
  /** The words that would be posted (`content_item.body`). */
  body: string;
  /** The structure beside the caption (slides, panels), when there is one. */
  artifact?: ContentArtifact | null;
  surface: "linkedin_post" | "linkedin_comment";
  relationship: SourceRelationship;
  brain: ContentBrain | null;
  /** Approved facts from company memory, as text. */
  facts?: readonly string[];
  /** False when the Company Brain could not be read: forbidden claims were NOT checked. */
  brainRead?: boolean;
  evidence?: ContentEvidence | null;
  /** The draft is about a signal (so evidence is expected). */
  fromSignal?: boolean;
  /** What the person asked for in their own words: idea, angle, revision. */
  userWords?: readonly string[];
  /** The post this is a reply to. Its figures are its author's, never ours. */
  post?: SuppliedPost | null;
  recent?: readonly RecentContent[];
  /** The model's plan could not be used and only salvaged text was kept, not yet edited by a person. */
  salvaged?: boolean;
  now?: Date;
}

export const POST_LIMIT = 3000;
export const COMMENT_LIMIT = 1250;
/** Evidence older than this is still usable, but a person should know they are commenting on old news. */
export const OLD_NEWS_DAYS = 90;

const norm = (t: string) => t.toLowerCase().replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/[‐-―]/g, "-").replace(/\s+/g, " ").trim();
const esc = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const clip = (t: string, n = 160) => { const x = t.replace(/\s+/g, " ").trim(); return x.length > n ? `${x.slice(0, n - 1)}…` : x; };

/** The whole sentence around a match: enough for a person to find it. */
function sentenceAt(text: string, at: number): string {
  const before = Math.max(text.lastIndexOf("\n", at - 1), ...[". ", "! ", "? "].map((p) => { const i = text.lastIndexOf(p, at - 1); return i < 0 ? -1 : i + 1; }));
  const rest = text.slice(at).search(/\n|[.!?](?:\s|$)/);
  return clip(text.slice(before + 1, rest < 0 ? undefined : at + rest + 1));
}

// ── figures ─────────────────────────────────────────────────────────────────

const WORD_NUMBERS: Record<string, number> = {
  ten: 10, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100,
};
const SCALE: Record<string, number> = { k: 1e3, thousand: 1e3, m: 1e6, mn: 1e6, million: 1e6, b: 1e9, bn: 1e9, billion: 1e9 };

const MONTH = "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";

export interface Figure { value: number; kind: "percent" | "multiple" | "money" | "count"; text: string; at: number }

/** Figures a reader would take as fact. List numbers, small counts ("3 lessons") and bare years are not. */
export function figuresIn(raw: string): Figure[] {
  const text = raw.replace(/[‐-―]/g, "-");
  const out: Figure[] = [];
  const add = (f: Figure) => { if (!out.some((o) => f.at >= o.at && f.at < o.at + o.text.length)) out.push(f); };
  const n = "(\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?|\\d+(?:\\.\\d+)?)";
  const val = (t: string, scale?: string) => Number(t.replace(/,/g, "")) * (scale ? SCALE[scale.toLowerCase()] ?? 1 : 1);
  for (const m of text.matchAll(new RegExp(`[$€£]\\s?${n}\\s?(k|thousand|mn|m|million|bn|b|billion)?\\b`, "gi"))) add({ value: val(m[1], m[2]), kind: "money", text: m[0], at: m.index! });
  for (const m of text.matchAll(new RegExp(`${n}\\s?(k|thousand|mn|m|million|bn|billion)?\\s?(?:dollars|euros|pounds|usd|eur|gbp)\\b`, "gi"))) add({ value: val(m[1], m[2]), kind: "money", text: m[0], at: m.index! });
  for (const m of text.matchAll(new RegExp(`${n}\\s?(?:%|percent\\b|per cent\\b)`, "gi"))) {
    // "Give it 100%" is an idiom; "100% of our customers" is a figure.
    if (val(m[1]) === 100 && !/^ of (?:our|the|all|customers|clients|users|teams|companies)/i.test(text.slice(m.index! + m[0].length))) continue;
    add({ value: val(m[1]), kind: "percent", text: m[0], at: m.index! });
  }
  for (const m of text.matchAll(new RegExp(`\\b(${Object.keys(WORD_NUMBERS).join("|")})[- ](?:percent|per cent)\\b`, "gi"))) add({ value: WORD_NUMBERS[m[1].toLowerCase()], kind: "percent", text: m[0], at: m.index! });
  for (const m of text.matchAll(new RegExp(`\\b${n}\\s?[x×](?![\\w])`, "gi"))) add({ value: val(m[1]), kind: "multiple", text: m[0], at: m.index! });
  for (const m of text.matchAll(new RegExp(`(?<![\\w$€£.,/:]|[A-Za-z]-)${n}\\s?(k|thousand|mn|million|bn|billion)?\\+?(?![\\w%]|[.,:/]\\d)`, "gi"))) {
    const v = val(m[1], m[2]);
    const lineStart = text.lastIndexOf("\n", m.index! - 1) + 1;
    if (!text.slice(lineStart, m.index!).trim() && /^[.):]\s/.test(text.slice(m.index! + m[0].length, m.index! + m[0].length + 2))) continue; // "1. First"
    if (!m[2] && v <= 12) continue;
    if (!m[2] && !m[1].includes(",") && v >= 1900 && v <= 2100) continue;
    const before = text.slice(Math.max(0, m.index! - 14), m.index!), after = text.slice(m.index! + m[0].length, m.index! + m[0].length + 14);
    if (/\bfortune\s$/i.test(before)) continue; // a list's name, not a figure
    if (new RegExp(`(?:${MONTH})\\.?\\s$`, "i").test(before) || new RegExp(`^(?:st|nd|rd|th)?\\s(?:of\\s)?(?:${MONTH})\\b`, "i").test(after)) continue; // a date
    // "Block 15 minutes" is advice; "we cut onboarding to 15 days" is a result.
    if (!m[2] && /^[-\s]?(?:seconds?|minutes?|mins?|hours?|days?|weeks?|months?|years?)\b/i.test(after)
      && !/\b(?:we|we've|our|us|customers?|clients?|users?)\b/i.test(sentenceAt(text, m.index!))) continue;
    add({ value: v, kind: "count", text: m[0].trim(), at: m.index! });
  }
  return out.sort((a, b) => a.at - b.at);
}

const RATIO = /\b(?:\d+|two|three|four|five|six|seven|eight|nine|one) (?:out of|in) (?:every )?(?:\d+|two|three|four|five|ten|a hundred)\b(?! (?:minutes|hours|days|weeks|months|steps|seconds|years|parts|slides))/gi;
/** Two spelled ratios ("9 out of 10") agree when their words agree; digits and words are treated alike. */
const DIGITS: Record<string, string> = { one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9", ten: "10", "a hundred": "100" };
const ratioKey = (t: string) => norm(t).replace(/\bevery /, "").replace(/\bout of\b/, "in").replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten|a hundred)\b/g, (w) => DIGITS[w]);

const figureIn = (f: Figure, pool: readonly Figure[]) => pool.some((p) => p.kind === f.kind && Math.abs(p.value - f.value) < 1e-9 * Math.max(1, Math.abs(f.value)));

// ── names, quotes, customers ────────────────────────────────────────────────

const NAME = "[A-Z][\\w&.'’-]*(?:\\s+(?:[A-Z][\\w&.'’-]*|of|and|&)){0,3}";
const CUSTOMER_NAMED = new RegExp(`\\b(?:[Hh]elped|[Ww]orked with|[Ww]orking with|[Pp]artnered with|[Cc]ustomers? (?:like|such as|including)|[Cc]lients? (?:like|such as|including)|[Cc]ase study (?:with|on|from)|[Tt]rusted by|[Uu]sed by)\\s+(${NAME})`, "g");
/** A result or remark by a customer of ours. "When a customer says no" is a general point, not a story. */
const CUSTOMER_STORY = [
  /\b(?:(?:one|some|many|most|several|a (?:few|couple|number)) of our|our) (?:customers?|clients?)(?: \w+){0,3}? (?:told|said|says|say|tell|saw|see|cut|cuts|saved|save|grew|grow|doubled|tripled|reduced|reduce|increased|increase|went from|got back|closed|booked|report|reported|asked|wrote)\b/gi,
  /\ban? (?:\w+ )?(?:customer|client)(?: of ours)?(?: \w+){0,3}? (?:told|said|saw|saved|grew|doubled|tripled|reduced|increased|went from|got back|closed|booked|reported|asked|wrote)\b/gi,
];
/** Not a company: "helped SaaS teams", "worked with RevOps leaders". */
const GENERIC_NAME = /^(?:SaaS|B2B|B2C|RevOps|DevOps|SDRs?|BDRs?|AEs?|CEOs?|CTOs?|CMOs?|CROs?|COOs?|CFOs?|VPs?|AI|GTM|HR|IT|SMBs?|SMEs?|API|CRM|LinkedIn|Founders?|Sales|Marketing|Series|Seed|US|UK|EU|European?s?|American)(?:\s+(?:SaaS|B2B|B2C|AI|GTM))*$/;
const PERSONAL_STORY = /\b(?:last (?:week|month|year|quarter)|yesterday|the other day|recently|this morning),? (?:i|we) (?:spoke|talked|met|sat down|had a call|chatted|was on a call|were on a call)\b/gi;
const ACCORDING = new RegExp(`\\b[Aa]ccording to (?:a |the |an )?(${NAME})`, "g");
const RESEARCH = /\b(?:studies|research|surveys?|data|experts?|analysts?) (?:show|shows|say|says|suggest|suggests|prove|proves|found|finds|reveal|reveals|agree)\b/gi;
const QUOTE = /["“]([^"“”\n]{12,400})["”]/g;
const RESULT_WORDS = /\b(?:we|our (?:team|customers?|clients?|product|platform|users?))\b[^.!?\n]{0,60}\b(?:doubled|tripled|quadrupled|halved|cut [^.!?\n]{0,30} in half)\b/gi;
const ABSOLUTE = /\b(?:guaranteed?|100% (?:accurate|secure|safe|guaranteed)|never fails?|zero risk|risk-free|the (?:only|best|first|fastest|leading|#1|number one) (?:platform|tool|product|solution|company|software)|world(?:'s|’s)? (?:first|best|leading))\b/gi;
const PLACEHOLDER = /\[(?:your|insert|company|name|client|customer|link|x|xx|number|date|product|first)[^\]\n]{0,40}\]|\{\{[^}\n]{1,60}\}\}|<insert[^>\n]*>|\blorem ipsum\b|\bTODO\b|\bTBD\b|\bX{2,}%|(?<!\w)\$X+\b/gi;
const STOCK_PHRASES = ["in today's fast-paced", "game-changer", "game changer", "let that sink in", "here's the thing", "the best part?",
  "buckle up", "unlock the power", "delve into", "in the ever-evolving", "ever-changing landscape", "revolutionize", "supercharge", "take it to the next level",
  "it's not just", "the result?", "read that again", "at the end of the day", "in a world where", "seamlessly", "paradigm shift", "thought leader"];

const STOP = new Set(["a", "an", "the", "as", "of", "for", "to", "our", "us", "we", "your", "is", "are", "be", "or", "and", "any", "with", "in", "on"]);
const CLAIM_LEAD = /^(?:please )?(?:(?:never|do not|don't|avoid|no|not|stop)\s+)?(?:(?:position(?:ing)?|call(?:ing)?|describe|describing|present(?:ing)?|say(?:ing)?|claim(?:ing)?|frame|framing)\s+)?(?:(?:us|ourselves|it|the product|that)\s+)?(?:(?:we(?:'re| are| will| can)?|as|like|is)\s+)*(?:an?\s+|the\s+)?/;

/** The words of a rule worth looking for: "Never call us an AI SDR" → "ai sdr". */
export function forbiddenPhrase(rule: string): string {
  return norm(rule).replace(/[.;]+$/, "").replace(CLAIM_LEAD, "").replace(/["']/g, "").trim();
}

function phraseAt(text: string, phrase: string): number {
  if (phrase.length < 2) return -1;
  const m = new RegExp(`(?<![\\w])${esc(phrase).replace(/ /g, "[\\s-]+")}(?:s|es)?(?![\\w])`, "i").exec(text);
  return m ? m.index : -1;
}
const NEGATED = /\b(?:not|never|isn't|aren't|no|without|instead of|rather than|don't|doesn't|won't|nor)\b[^.!?\n]{0,30}$/i;

/** All the words that would be posted: the caption as edited, plus the structure beside it. */
export function publishableText(body: string, artifact: ContentArtifact | null | undefined): string {
  if (!artifact || artifact.format === "text" || artifact.format === "framework" || artifact.format === "comment") return body;
  // The person edits `body`; the artifact's own caption may be the older wording and is not what is posted.
  const caption = (artifact as { caption?: string }).caption ?? "";
  const structure = artifactText(artifact);
  return [body, caption && structure.endsWith(caption) ? structure.slice(0, -caption.length) : structure].join("\n");
}

function brainText(b: ContentBrain | null): string[] {
  if (!b) return [];
  return [b.company, b.what_we_sell, b.offer, b.who_we_sell_to, b.founder, ...b.customer_pains, ...b.differentiation, ...b.beliefs,
    ...b.use_cases, ...b.claims_we_can_make, ...b.topics, ...(b.angles ?? [])].filter((x): x is string => !!x);
}

export function checkContent(i: ContentCheckInput): ContentFinding[] {
  const found: ContentFinding[] = [];
  const add = (severity: FindingSeverity, code: string, message: string, excerpt: string | null = null) => {
    const id = `${code}:${norm(excerpt ?? "").slice(0, 80)}`;
    if (!found.some((f) => f.id === id)) found.push({ id, code, severity, message, excerpt });
  };
  const body = i.body.trim();
  const text = publishableText(body, i.artifact);
  const low = norm(text);

  // ── is it a finished piece of text at all ─────────────────────────────────
  if (!body) add("block", "empty", "There is no text to approve yet.");
  if (body && looksLikeJson(body)) add("block", "broken_output", "This draft contains raw model output, not a finished post. Regenerate it or replace the text.", clip(body, 80));
  if (i.salvaged) add("block", "incomplete_plan", "Lyra's reply was incomplete and only part of it was kept. Regenerate it, or finish the text yourself.");
  for (const m of text.matchAll(PLACEHOLDER)) add("block", "placeholder", "A placeholder was never filled in.", m[0]);
  if (/^\s*(?:option |hook )?A[).:]\s/im.test(body) && /^\s*(?:option |hook )?B[).:]\s/im.test(body)) {
    add("block", "alternatives_left_in", "The draft still lists several versions. Keep one and delete the others.");
  }
  const limit = i.surface === "linkedin_comment" ? COMMENT_LIMIT : POST_LIMIT;
  if (body.length > limit) add("block", "too_long", `LinkedIn allows ${limit.toLocaleString("en-US")} characters here; this is ${body.length.toLocaleString("en-US")}.`);

  // ── whose news is it ──────────────────────────────────────────────────────
  if (claimsSomeoneElsesNews(text, i.relationship)) {
    add("block", "claims_someone_elses_news", "This reads as if someone else's news were ours. Say whose news it is.");
  }

  // ── is there anything behind the claims ───────────────────────────────────
  const ev = i.evidence ?? null;
  const evidenceText = ev ? [ev.title, ev.company, ev.event_date, ...ev.facts, ...ev.sources.flatMap((s) => [s.excerpt, s.domain])].filter((x): x is string => !!x) : [];
  const held = [...brainText(i.brain), ...(i.facts ?? []), ...(ev && !ev.is_fixture ? evidenceText : [])].join("\n");
  const mine = (i.userWords ?? []).join("\n");
  const heldLow = norm(held), mineLow = norm(mine);
  const heldFigures = figuresIn(held), myFigures = figuresIn(mine);

  const unsupported = (what: string) => `${what} is not in your Company Brain, the stored evidence or your brief. Remove it, or add the fact to your Company Brain first.`;
  const fromBrief = (what: string) => `${what} comes only from your own brief. Confirm it is true before approving.`;
  const support = (inHeld: boolean, inMine: boolean, code: string, what: string, excerpt: string) => {
    if (inHeld) return;
    if (inMine) add("warn", `${code}_from_brief`, fromBrief(what), excerpt);
    else add("block", code, unsupported(what), excerpt);
  };

  // A figure the post itself states may be repeated as theirs. "We cut it by 40%" is still a claim about us.
  const postFigures = figuresIn(i.post?.text ?? ""), ours = /\b(?:we|we've|our|ours|us|my)\b/i;
  for (const f of figuresIn(text)) {
    const said = sentenceAt(text, f.at);
    if (figureIn(f, postFigures) && !figureIn(f, heldFigures) && !ours.test(said)) add("warn", "figure_from_post", `The figure “${f.text}” is from the post you are answering. Make sure it reads as theirs.`, said);
    else support(figureIn(f, heldFigures), figureIn(f, myFigures), "unsupported_figure", `The figure “${f.text}”`, said);
  }
  const ratios = (t: string) => new Set([...t.matchAll(RATIO)].map((m) => ratioKey(m[0])));
  const heldR = ratios(held), mineR = ratios(mine);
  for (const m of text.matchAll(RATIO)) support(heldR.has(ratioKey(m[0])), mineR.has(ratioKey(m[0])), "unsupported_figure", `The figure “${m[0]}”`, sentenceAt(text, m.index!));
  for (const m of text.matchAll(RESULT_WORDS)) support(heldLow.includes(norm(m[0])), mineLow.includes(norm(m[0])), "unsupported_result", "This result", sentenceAt(text, m.index!));

  const nameHeld = (name: string, pool: string) => pool.includes(norm(name).replace(/[.,'’-]+$/, "").replace(/ (?:and|of|&)$/, ""));
  for (const m of text.matchAll(CUSTOMER_NAMED)) {
    const name = m[1].replace(/\s+(?:and|of|&)$/, "").replace(/[.,'’-]+$/, "");
    if (GENERIC_NAME.test(name)) continue;
    support(nameHeld(name, heldLow), nameHeld(name, mineLow), "unsupported_customer", `The customer or partner “${name}”`, sentenceAt(text, m.index!));
  }
  for (const re of CUSTOMER_STORY) for (const m of text.matchAll(re)) {
    const told = /\b(?:customer|client)s?\b/;
    support(false, told.test(mineLow), "unsupported_customer_story", "This customer story", sentenceAt(text, m.index!));
  }
  for (const m of text.matchAll(ACCORDING)) support(nameHeld(m[1], heldLow), nameHeld(m[1], mineLow), "unsupported_source", `The source “${m[1]}”`, sentenceAt(text, m.index!));
  for (const m of text.matchAll(QUOTE)) {
    const around = `${text.slice(Math.max(0, m.index! - 60), m.index!)} ${text.slice(m.index! + m[0].length, m.index! + m[0].length + 60)}`;
    const attributed = /\b(?:said|says|told|wrote|writes|according to|put it|quote[sd]?)\b|["”]?\s*[-–—]\s*[A-Z]/.test(around);
    if (attributed && m[1].trim().split(/\s+/).length >= 4) {
      const q = norm(m[1]).replace(/[.,!?]+$/, "");
      support(heldLow.includes(q), mineLow.includes(q), "unsupported_quote", "This quote", clip(m[0]));
    }
  }
  if (i.artifact?.format === "quote" && i.artifact.attribution) {
    const who = i.artifact.attribution;
    const us = [i.brain?.company, i.brain?.founder?.split(",")[0]].filter((x): x is string => !!x).some((x) => norm(who).includes(norm(x)));
    const q = norm(i.artifact.quote).replace(/[.,!?]+$/, "");
    if (!us) support(heldLow.includes(q), mineLow.includes(q), "unsupported_quote", `The quote attributed to ${who}`, clip(i.artifact.quote));
  }
  for (const m of text.matchAll(PERSONAL_STORY)) if (!mineLow.includes(norm(m[0]))) add("warn", "personal_story", "This describes a conversation Lyra cannot know about. Confirm it really happened, or remove it.", sentenceAt(text, m.index!));
  for (const m of text.matchAll(RESEARCH)) add("warn", "unnamed_research", "This refers to research without naming it. Name the source or make it your opinion.", sentenceAt(text, m.index!));
  for (const m of text.matchAll(ABSOLUTE)) {
    if (!heldLow.includes(norm(m[0]))) add("warn", "absolute_claim", "This is an absolute claim. Be sure you can stand behind it.", sentenceAt(text, m.index!));
  }

  if (i.surface === "linkedin_comment" && body) checkReply(body, i.post ?? null, add);

  // ── the evidence itself ───────────────────────────────────────────────────
  if (i.fromSignal && !ev) add("warn", "source_missing", "The source behind this draft is no longer available, so its facts could not be checked.");
  if (ev) {
    if (ev.is_fixture) add("block", "test_evidence", "This draft is based on test data, not a real event. It cannot be approved for publishing.");
    else if (ev.verification === "contradicted") add("block", "contradicted_evidence", "The sources for this event contradict each other. Resolve that before approving.");
    else if (!ev.verified) add("warn", "unconfirmed_source", `The event behind this draft is not independently confirmed (${ev.verification.replace(/_/g, " ")}). Check the source first.`, ev.sources[0]?.url ?? null);
    if (ev.event_date) {
      const days = Math.floor(((i.now ?? new Date()).getTime() - Date.parse(ev.event_date)) / 86_400_000);
      if (days > OLD_NEWS_DAYS) add("warn", "old_news", `The event happened ${days} days ago (${ev.event_date}).`);
    }
  }

  // ── what the team ruled out ───────────────────────────────────────────────
  if (i.brainRead === false) add("warn", "brain_unread", "Your Company Brain could not be fully read, so the claims and markets you ruled out were not all checked.");
  const b = i.brain;
  if (b) {
    for (const rule of b.claims_to_avoid) {
      const phrase = forbiddenPhrase(rule);
      const at = phraseAt(text, phrase);
      if (at >= 0) {
        if (NEGATED.test(text.slice(Math.max(0, at - 40), at))) add("warn", "ruled_out_claim_mentioned", `Your Company Brain rules out “${clip(rule, 80)}”. The draft mentions it to deny it. Confirm that is what you want.`, sentenceAt(text, at));
        else add("block", "ruled_out_claim", `Your Company Brain rules this out: “${clip(rule, 80)}”.`, sentenceAt(text, at));
        continue;
      }
      const words = phrase.split(/[^\w]+/).filter((w) => w.length > 2 && !STOP.has(w));
      if (words.length >= 2 && words.length <= 6) {
        const hit = text.split(/(?<=[.!?])\s+|\n+/).find((sen) => words.every((w) => new RegExp(`\\b${esc(w.replace(/(?:ing|ed|es|s)$/, ""))}`, "i").test(sen)));
        if (hit) add("warn", "ruled_out_claim_close", `This is close to something your Company Brain rules out: “${clip(rule, 80)}”.`, clip(hit));
      }
    }
    for (const w of b.voice.avoid) {
      const at = phraseAt(text, forbiddenPhrase(w));
      if (at >= 0) add("note", "voice_avoid", `Your brand voice avoids “${clip(w, 60)}”.`, sentenceAt(text, at));
    }
    for (const x of b.exclusions ?? []) {
      const at = phraseAt(text, forbiddenPhrase(x));
      if (at >= 0) add("warn", "excluded_market", `“${clip(x, 60)}” is on your exclusion list. Confirm this post should speak to or about them.`, sentenceAt(text, at));
    }
  }

  // ── writing suggestions ───────────────────────────────────────────────────
  for (const p of STOCK_PHRASES) {
    const at = low.indexOf(p);
    if (at >= 0) add("note", "stock_phrase", `“${p}” is a phrase readers recognise as machine-written.`);
  }
  const opening = norm(body.split("\n").find((l) => l.trim()) ?? "");
  for (const r of i.recent ?? []) {
    if (opening && similar(opening, norm(r.title)) >= 0.7) add("note", "repeats_recent", `This opens much like a recent draft: “${clip(r.title, 80)}”.`);
  }
  const rank = { block: 0, warn: 1, note: 2 } as const;
  return found.sort((x, y) => rank[x.severity] - rank[y.severity]);
}

// ── a reply to somebody ─────────────────────────────────────────────────────

const PRAISE = /\b(?:great|amazing|awesome|love|loved|insightful|brilliant|fantastic|excellent|nice|good|wonderful|powerful|spot[- ]on|well said|so true|totally agree|couldn't agree more|agree|agreed|this|exactly|100%|thanks|thank you|for sharing|sharing|post|read|stuff|point|points|insights?|really|very|absolutely|congrats|congratulations|keep it up)\b/gi;
const PITCH = /https?:\/\/|\bwww\.|\b(?:book|schedule|grab|get|see|request) (?:a|your|our) (?:free )?(?:demo|call|trial|meeting)\b|\b(?:check (?:out|us)|sign up|try (?:us|our|it) (?:out|free|for free)|dm me|message me|reach out to (?:me|us)|happy to (?:show you|hop on|jump on)|link in (?:bio|comments|my)|visit our|our (?:tool|platform|product|software|solution) (?:can|will|helps?|does|solves?|automates?))\b/i;

function checkReply(body: string, post: SuppliedPost | null, add: (s: FindingSeverity, code: string, message: string, excerpt?: string | null) => void): void {
  const left = body.replace(PRAISE, " ").split(/[^\p{L}\p{N}']+/u).filter((w) => w.length > 2 && !STOP.has(w.toLowerCase()));
  // A short congratulation to a person is fine; a compliment alone adds nothing and reads as automated.
  if (left.length < 4) add("block", "adds_nothing", "This reply would fit any post. Say something specific, or do not comment.", clip(body));
  const pitch = PITCH.exec(body);
  const about = post ? sensitiveSubject(post.text) : null;
  if (pitch) {
    if (about) add("block", "pitch_on_sensitive_post", `This promotes us under a post about ${about}. Remove it.`, sentenceAt(body, pitch.index));
    else add("warn", "sales_pitch", "This reads as a sales pitch under somebody else's post. Remove it, or confirm that you want it.", sentenceAt(body, pitch.index));
  }
  if (!post) return;
  if (about) add("warn", "sensitive_post", `The post seems to be about ${about}. Read your reply as its author would before approving.`);
  const mine = contentWords(body), theirs = contentWords([post.text, post.role ?? ""].join(" "));
  if (left.length >= 4 && ![...mine].some((w) => theirs.has(w))) add("warn", "not_about_the_post", "This reply does not mention anything the post says.");
  const repeated = post.replies.find((r) => similar(norm(body), norm(r)) >= 0.5);
  if (repeated) add("warn", "repeats_a_reply", "Somebody already made this point under the post.", clip(repeated));
}
const contentWords = (t: string) => new Set(norm(t).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 3 && !STOP.has(w) && !EMPTY.has(w)).map((w) => w.replace(/(?:ing|ed|es|s)$/, "")));
const EMPTY = new Set(["this", "that", "with", "from", "have", "what", "when", "your", "they", "them", "their", "there", "then", "than", "about", "which", "would", "could", "should", "just", "like", "more", "most", "very", "really", "some", "here", "been", "were", "will", "great", "love", "post", "thanks", "sharing"]);

function similar(a: string, b: string): number {
  const w = (t: string) => new Set(t.split(/[^\w]+/).filter((x) => x.length > 2 && !STOP.has(x)));
  const A = w(a), B = w(b);
  if (A.size < 3 || B.size < 3) return 0;
  let n = 0; for (const x of A) if (B.has(x)) n++;
  return n / Math.max(A.size, B.size);
}

export const blocking = (f: readonly ContentFinding[]) => f.filter((x) => x.severity === "block");
export const needsAcknowledgement = (f: readonly ContentFinding[]) => f.filter((x) => x.severity === "warn");

// ── reading the inputs off a stored row ─────────────────────────────────────

export interface CheckableItem {
  body: string | null;
  format: string;
  source_type?: string | null;
  source_signal_id?: string | null;
  last_generation_source?: string | null;
  metadata: Record<string, unknown> | null;
}
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});
const RELATIONSHIPS: readonly SourceRelationship[] = ["competitor", "external_company", "market", "external"];

/** Whose news a stored draft is about, from its typed brief: never from the model's own statement. */
export function relationshipOf(item: Pick<CheckableItem, "source_type" | "source_signal_id" | "metadata">): SourceRelationship {
  const input = obj(obj(item.metadata).brief_input);
  const rel = obj(input.signalSubject).relationship as SourceRelationship | undefined;
  if (rel && RELATIONSHIPS.includes(rel)) return rel;
  return item.source_type === "signal" || input.sourceType === "signal" ? "external" : "none";
}

/** The person's own words on a draft: the idea, their choices and everything they asked to change. */
export function userWordsOf(meta: Record<string, unknown> | null | undefined): string[] {
  const m = obj(meta), input = obj(m.brief_input), fields = obj(input.fields);
  const asked = Array.isArray(m.revision_requests) ? m.revision_requests : [];
  return [input.idea, ...Object.values(fields), ...asked, obj(m.last_prompt_context).revision]
    .filter((x): x is string => typeof x === "string" && !!x.trim());
}

function postOf(item: CheckableItem, now: Date | undefined): SuppliedPost | null {
  const raw = item.format === "linkedin_comment" ? suppliedPostOf(item.metadata) : null;
  const r = raw ? readSuppliedPost(raw, now ?? new Date()) : null;
  return r?.ok ? r.post : null;
}

export function checkInputFrom(item: CheckableItem, ctx: Omit<ContentCheckInput, "body" | "post" | "artifact" | "surface" | "relationship" | "userWords" | "salvaged" | "fromSignal">): ContentCheckInput {
  const meta = obj(item.metadata), raw = obj(meta.content_artifact);
  const flags = Array.isArray(meta.content_review_flags) ? meta.content_review_flags : [];
  return {
    ...ctx,
    body: item.body ?? "",
    artifact: isContentFormatKind(raw.format) ? normalizeArtifact(raw, raw.format) : null,
    surface: item.format === "linkedin_comment" ? "linkedin_comment" : "linkedin_post",
    relationship: relationshipOf(item),
    fromSignal: item.source_type === "signal",
    userWords: userWordsOf(meta),
    post: postOf(item, ctx.now),
    // Once a person has rewritten salvaged text it is theirs, and the text itself is what is checked.
    salvaged: flags.includes("plan_unusable") && item.last_generation_source !== "manual_edit",
  };
}

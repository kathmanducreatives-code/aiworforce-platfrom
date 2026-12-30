// WHAT LYRA MAY LEARN FROM HOW PEOPLE TREAT HER DRAFTS. Three separate things, never mixed:
//
//   observations   what happened, counted. "You shortened 5 of 6 drafts." Shown; changes nothing.
//   proposals      a preference a person may approve on the Company Brain page. `stated` when people gave the
//                  reason, `inferred` when a pattern held across enough drafts. Nothing is applied by this file.
//   questions      a pattern we cannot explain. Asked, not guessed.
//
// The thresholds are the Company Brain's own (decisionLearning.ts), so LYRA is no quicker to conclude than ATLAS.
// One edit is one edit. An approval says "this may go out", not "always write like this", so an approval alone
// never becomes a proposal. Performance numbers are described, never turned into a rule.
// PURE: no model, no network, no writes. Output is the `ProposalInput` the existing submit function validates.

import type { ProposalInput } from "../brainMemoryModel.ts";
import { EVIDENCE_RULES, LEARNING_THRESHOLDS } from "../brainStrategy/decisionLearning.ts";

export const CONTENT_REASONS = {
  too_long: { key: "length", says: "Too long" }, too_short: { key: "length", says: "Too short" },
  too_salesy: { key: "selling", says: "Too much of a sales pitch" }, too_formal: { key: "register", says: "Too formal" }, too_casual: { key: "register", says: "Too casual" },
  wrong_topic: { key: "topic", says: "Not a topic for us" }, wrong_format: { key: "format", says: "Wrong format" },
  // About this draft, not about how we write: never evidence for a preference.
  not_true: { key: null, says: "Something in it is not true" }, bad_timing: { key: null, says: "Bad timing" }, already_said: { key: null, says: "We already said this" }, other: { key: null, says: "Something else" },
} as const;
export type ContentReason = keyof typeof CONTENT_REASONS;

export interface ContentDecision {
  item_id: string;
  outcome: "approved" | "rejected" | "dismissed";
  reasons?: ContentReason[];
  decided_at: string; decided_by: string;
  format: string; topic?: string | null;
  /** What LYRA wrote, and what was approved. Null when unknown: then the draft teaches nothing about editing. */
  lyra_text: string | null; final_text: string | null;
}
export interface Observation { says: string; count: number; of: number; items: string[] }
export interface ContentQuestion { key: string; question: string; items: string[] }
export interface ContentLearning { observations: Observation[]; proposals: ProposalInput[]; questions: ContentQuestion[]; review: { fact_key: string; says: string }[]; held: { key: string; why: string }[] }

const DAY = 864e5, wordsIn = (t: string) => t.split(/\s+/).filter(Boolean).length;
const tag = /(^|\s)#[\p{L}\d_]+/u, emoji = /\p{Extended_Pictographic}/u, lastLine = (t: string) => t.trim().split("\n").filter((l) => l.trim() && !/^\s*(#\S+\s*)+$/.test(l)).at(-1) ?? "";
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : 0; };

/** An edit we can see for certain. `could`: LYRA's text had the thing. `did`: the person took it out (or cut the text). */
const EDITS: { key: string; saw: string; could: (a: string) => boolean; did: (a: string, b: string) => boolean; value: (finals: string[]) => string }[] = [
  { key: "length", saw: "made it at least a fifth shorter", could: (a) => wordsIn(a) >= 40, did: (a, b) => wordsIn(b) <= wordsIn(a) * 0.8, value: (f) => `Keep LinkedIn posts to about ${Math.max(20, Math.round(median(f.map(wordsIn)) / 10) * 10)} words` },
  { key: "hashtags", saw: "removed the hashtags", could: (a) => tag.test(a), did: (_, b) => !tag.test(b), value: () => "Do not use hashtags" },
  { key: "emoji", saw: "removed the emoji", could: (a) => emoji.test(a), did: (_, b) => !emoji.test(b), value: () => "Do not use emoji" },
  { key: "closing_question", saw: "removed the closing question", could: (a) => /\?\s*$/.test(lastLine(a)), did: (_, b) => !/\?\s*$/.test(lastLine(b)), value: () => "Do not end posts with a question" },
];
const STATED: Partial<Record<ContentReason, (d: ContentDecision[]) => string | null>> = {
  too_long: (d) => { const f = d.map((x) => x.final_text).filter((x): x is string => !!x); return f.length ? `Keep LinkedIn posts to about ${Math.max(20, Math.round(median(f.map(wordsIn)) / 10) * 10)} words` : "Write shorter LinkedIn posts"; },
  too_short: () => "Write longer, more detailed LinkedIn posts", too_salesy: () => "Avoid sales language; make the point without pitching", too_formal: () => "Write less formally", too_casual: () => "Write more formally",
};
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 40);

export function learnFromContent(all: readonly ContentDecision[], o: { now: Date; known?: { fact_key: string; value: string; learned?: boolean }[]; rejected_dedupe_keys?: ReadonlySet<string> }): ContentLearning {
  const T = LEARNING_THRESHOLDS, E = EVIDENCE_RULES, out: ContentLearning = { observations: [], proposals: [], questions: [], review: [], held: [] };
  // The last decision about a draft is the decision. Changing one's mind counts once.
  const last = new Map<string, ContentDecision>();
  for (const d of [...all].sort((a, b) => a.decided_at.localeCompare(b.decided_at))) if (o.now.getTime() - Date.parse(d.decided_at) <= T.WINDOW_DAYS * DAY && Date.parse(d.decided_at) <= o.now.getTime() + DAY) last.set(d.item_id, d);
  const ds = [...last.values()], approved = ds.filter((d) => d.outcome === "approved" && d.lyra_text?.trim() && d.final_text?.trim());
  const days = (xs: ContentDecision[]) => new Set(xs.map((d) => d.decided_at.slice(0, 10))).size;
  const one = (xs: ContentDecision[]) => (new Set(xs.map((d) => d.decided_by)).size === 1 ? " All of these came from one person." : "");
  const known = new Map((o.known ?? []).map((k) => [k.fact_key, k]));

  const propose = (key: string, value: string, basis: "stated" | "inferred", from: ContentDecision[], why: string) => {
    const fact_key = `content.${key}`, dedupe_key = `lyra:${fact_key}:${slug(value)}`;
    if (known.has(fact_key)) return void out.held.push({ key, why: "your Company Brain already says something about this" });
    if (o.rejected_dedupe_keys?.has(dedupe_key)) return void out.held.push({ key, why: "you turned this suggestion down before" });
    if (out.proposals.some((p) => p.fact_key === fact_key)) return;
    out.proposals.push({
      kind: "preference", category: "content", fact_key, scope: "workspace", value_type: "text", value, source_type: basis === "stated" ? "agent_suggestion" : "model_inference",
      confidence: basis === "stated" ? "high" : "medium", rationale: `${basis === "stated" ? "You told us" : "We noticed a pattern; you have not said this yourself"}: ${why}${one(from)}`, dedupe_key,
      evidence: from.slice(0, 10).map((d) => ({ source_ref: `content_item:${d.item_id}`, observed_at: d.decided_at })),
    });
  };

  if (ds.length) {
    const same = approved.filter((d) => d.lyra_text!.trim() === d.final_text!.trim());
    if (approved.length) out.observations.push({ says: "drafts approved exactly as LYRA wrote them", count: same.length, of: approved.length, items: same.map((d) => d.item_id) });
    const down = ds.filter((d) => d.outcome !== "approved");
    if (down.length) out.observations.push({ says: "drafts or ideas turned down", count: down.length, of: ds.length, items: down.map((d) => d.item_id) });
  }

  // ── what people said ──
  const byReason = new Map<ContentReason, ContentDecision[]>();
  for (const d of ds) for (const r of new Set(d.reasons ?? [])) if (r in CONTENT_REASONS) byReason.set(r, [...(byReason.get(r) ?? []), d]);
  for (const [r, xs] of byReason) {
    const def = CONTENT_REASONS[r];
    out.observations.push({ says: `reason given: ${def.says.toLowerCase()}`, count: xs.length, of: ds.length, items: xs.map((d) => d.item_id) });
    if (!def.key) continue;
    if (xs.length < E.STATED_MIN_DECISIONS) { out.held.push({ key: def.key, why: `said ${xs.length} time${xs.length === 1 ? "" : "s"}; ${E.STATED_MIN_DECISIONS} are needed` }); continue; }
    const against = [...byReason].filter(([q]) => q !== r && CONTENT_REASONS[q].key === def.key && STATED[q] && STATED[r]).flatMap(([, ys]) => ys);
    if (against.length * 3 > xs.length) { out.questions.push({ key: def.key, question: `Some drafts were called “${def.says.toLowerCase()}” and others the opposite. Does it depend on the kind of post?`, items: [...xs, ...against].map((d) => d.item_id) }); out.held.push({ key: def.key, why: "people disagree" }); continue; }
    const make = STATED[r];
    if (make) { propose(def.key, make(xs)!, "stated", xs, `“${def.says}” was the reason on ${xs.length} drafts.`); continue; }
    // A topic or format is only a preference when it is the same one each time.
    const by = new Map<string, ContentDecision[]>();
    for (const d of xs) { const v = (r === "wrong_topic" ? d.topic : d.format)?.trim(); if (v) by.set(v.toLowerCase(), [...(by.get(v.toLowerCase()) ?? []), d]); }
    const hit = [...by].filter(([, ys]) => ys.length >= E.STATED_MIN_DECISIONS);
    for (const [v, ys] of hit) propose(`${def.key}.${slug(v)}`, r === "wrong_topic" ? `Do not suggest posts about ${v}` : `Do not suggest the ${v} format`, "stated", ys, `“${def.says}” was the reason on ${ys.length} of them.`);
    if (!hit.length) out.held.push({ key: def.key, why: "given for different ones each time" });
  }

  // ── what people did ──
  for (const e of EDITS) {
    const could = approved.filter((d) => e.could(d.lyra_text!)), did = could.filter((d) => e.did(d.lyra_text!, d.final_text!)), rate = could.length ? did.length / could.length : 0;
    const k = known.get(`content.${e.key}`);
    // An approved preference people keep going against is shown for review. Only a person removes it.
    if (k?.learned && e.key !== "length") {
      const kept = approved.filter((d) => e.could(d.final_text!));
      if (approved.length >= E.REVERSAL_MIN_DECISIONS && 1 - kept.length / approved.length <= E.REVERSAL_MAX_AGREEMENT) out.review.push({ fact_key: k.fact_key, says: `“${k.value}”: ${kept.length} of your last ${approved.length} approved posts did the opposite. Is it still right?` });
      continue;
    }
    if (!did.length) continue;
    out.observations.push({ says: `you ${e.saw}`, count: did.length, of: could.length, items: did.map((d) => d.item_id) });
    // `could` includes the drafts people left alone, so the share already compares with the opposite.
    if (did.length < T.MIN_DECISIONS) out.held.push({ key: e.key, why: `seen on ${did.length} draft${did.length === 1 ? "" : "s"}; ${T.MIN_DECISIONS} are needed` });
    else if (days(did) < 2) out.held.push({ key: e.key, why: "all on one day" });
    else if (rate >= T.MIN_AGREEMENT) propose(e.key, e.value(did.map((d) => d.final_text!)), "inferred", did, `you ${e.saw} on ${did.length} of the ${could.length} drafts where it applied.`);
    else if (rate >= 0.5) out.questions.push({ key: e.key, question: `You ${e.saw} on ${did.length} of ${could.length} drafts. Is that a general rule, or did it depend on the post?`, items: did.map((d) => d.item_id) });
    else out.held.push({ key: e.key, why: "you usually left it as it was" });
  }

  // ── which formats end up approved ── never a proposal: a low rate has too many possible causes.
  for (const f of new Set(ds.map((d) => d.format))) {
    const mine = ds.filter((d) => d.format === f && !d.reasons?.length), rest = ds.filter((d) => d.format !== f && !d.reasons?.length), no = (xs: ContentDecision[]) => xs.filter((d) => d.outcome !== "approved").length;
    if (no(mine) >= T.MIN_DECISIONS && no(mine) / mine.length >= T.MIN_AGREEMENT && rest.length >= E.MIN_CONTRAST && no(mine) / mine.length >= E.MIN_LIFT * (no(rest) / rest.length))
      out.questions.push({ key: `format.${slug(f)}`, question: `You turned down ${no(mine)} of ${mine.length} drafts in the ${f} format, without a reason. Is it the format, or something else?`, items: mine.map((d) => d.item_id) });
  }
  return out;
}

// ── results of published posts ───────────────────────────────────────────────

export interface PostResult { url: string; own_account: boolean; consented: boolean; published_at: string; impressions: number | null; text: string }
export const MIN_POSTS = 12, MIN_GROUP = 5;
/** A description of the customer's own posts, with its limits. Never a proposal and never a promise. */
export function describeResults(posts: readonly PostResult[], now: Date): { says: string[]; why_not: string | null } {
  // A post younger than a week is still being seen.
  const ok = posts.filter((p) => p.own_account && p.consented && typeof p.impressions === "number" && now.getTime() - Date.parse(p.published_at) >= 7 * DAY);
  if (ok.length < MIN_POSTS) return { says: [], why_not: `${ok.length} finished post${ok.length === 1 ? "" : "s"} from your own account. At least ${MIN_POSTS} are needed before a comparison means anything.` };
  const says: string[] = [];
  for (const [name, f] of [["end with a question", (t: string) => /\?\s*$/.test(lastLine(t))], ["are under 100 words", (t: string) => wordsIn(t) < 100]] as const) {
    const a = ok.filter((p) => f(p.text)), b = ok.filter((p) => !f(p.text));
    if (a.length < MIN_GROUP || b.length < MIN_GROUP) continue;
    says.push(`Your ${a.length} posts that ${name} were seen a median of ${Math.round(median(a.map((p) => p.impressions!)))} times; the other ${b.length}, ${Math.round(median(b.map((p) => p.impressions!)))}. Topic and timing differ too, so this does not show the cause.`);
  }
  return { says, why_not: says.length ? null : "Your posts are too alike to compare." };
}

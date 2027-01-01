// THE WEEKLY CONTENT INTELLIGENCE REPORT. Six questions, each answered from what was read, or answered with
// why it cannot be. No model writes any of this: every sentence is a template around stored words, counts and dates.
//
// What it will not do:
//   * speak for LinkedIn. It says how many sources it read and that LinkedIn itself was not one of them;
//   * fill a quiet week. Nothing worth saying is a result;
//   * offer an idea without the link or the pasted text behind it, or without saying why it fits this business;
//   * decide. An idea is an offer; a person starts the draft, and the draft goes through the usual checks and approval.
// PURE.

import { COLLAB_CONTRACT_VERSION, type Handoff, idempotencyKeyFor } from "../collab/contract.ts";
import { LYRA_BRIEF_VERSION, type LyraClaim, type LyraContentBrief } from "../collab/lisaToLyra.ts";
import { exclusionMatches, phraseMatches } from "../exclusionPhrase.ts";
import { ageInDays, cluster, dedupe, HISTORY_DAYS, type Story, termsOf, thisWeek, type Topic, type Trend, trendOf, WEEK_DAYS } from "./topics.ts";
import { CONTENT_INTEL_VERSION, type ContentInputs, isLinkedIn, type Item, type LeftOut } from "./inputs.ts";

export const MAX_IDEAS = 5;
export interface Reason { from: "your buyers' problems" | "what you sell" | "your goals" | "your audience" | "your own point" | "ORION" | "your qualified companies"; says: string; weight: number }
export interface Source { id: string; url: string | null; host: string | null; date: string | null; support: Item["support"]; excerpt: string }
export interface Opportunity {
  key: string;
  kind: "publish" | "join";
  title: string;
  what_happened: string;
  trend: Trend;
  why_us: Reason[];
  audience: string | null;
  angle: string;
  /** Asked when we found nothing of the company's own to say. A draft without it would be anyone's. */
  ask_first: string | null;
  sources: Source[];
  confirmed: string[]; unconfirmed: string[];
  /** Somebody else's news stays theirs. */
  about: { name: string | null; role: Item["who"]["role"] };
  score: number;
  start: { source: "signal"; signal_id: string; related_signal_ids: string[]; surface: "linkedin_post" } | { source: "idea"; idea: string; surface: "linkedin_post" | "linkedin_comment" };
}

/** Does the text speak about this phrase? All of a short one, most of a long one, never one stray word of several. */
export function touches(words: ReadonlySet<string>, phrase: string): boolean {
  const p = termsOf(phrase);
  if (!p.length) return false;
  const hit = p.filter((w) => words.has(w)).length;
  return p.length === 1 ? hit === 1 : hit >= 2 && hit / p.length >= 0.5;
}
const first = (xs: readonly string[], w: ReadonlySet<string>) => xs.find((x) => touches(w, x)) ?? null;
const clip = (t: string, n: number) => { const x = t.replace(/\s+/g, " ").trim(); return x.length <= n ? x : `${x.slice(0, n).replace(/\s+\S*$/, "")}…`; };
const sourceOf = (s: Item): Source => ({ id: s.id, url: s.url, host: s.host, date: s.date, support: s.support, excerpt: clip(s.text, 240) });

function whyUs(t: Topic, w: ReadonlySet<string>, i: ContentInputs): Reason[] {
  const b = i.brain, out: Reason[] = [], text = t.stories.map((s) => s.text).join("\n");
  const pain = first(b.problems, w), offer = first(b.offers, w), goal = b.goals.find((g) => !g.about_content && touches(w, g.text)), who = b.audiences.find((a) => phraseMatches(text, a)), ind = b.industries.find((x) => phraseMatches(text, x));
  if (pain) out.push({ from: "your buyers' problems", says: `Your buyers struggle with “${pain}”.`, weight: 3 });
  if (goal) out.push({ from: "your goals", says: `It serves your goal: “${clip(goal.text, 120)}”.`, weight: 2 });
  if (offer) out.push({ from: "what you sell", says: `It is close to what you sell: “${clip(offer, 100)}”.`, weight: 2 });
  const point = first(b.our_points, w);
  if (point) out.push({ from: "your own point", says: `You already have something to say here: “${clip(point, 100)}”.`, weight: 2 });
  if (who) out.push({ from: "your audience", says: `It speaks about ${who}, your audience.`, weight: 1 });
  else if (ind) out.push({ from: "your audience", says: `It is about ${ind}, an industry you serve.`, weight: 1 });
  const pr = i.priorities.find((p) => t.stories.some((s) => s.signal_id === p.signal_id || s.copies.some((c) => c.signal_id === p.signal_id)));
  if (pr) out.push({ from: "ORION", says: `ORION recommended content on this: ${clip(pr.why || pr.action, 140)}`, weight: 3 });
  const seg = i.segments.find((s) => s.trait !== "size" && phraseMatches(text, s.value));
  if (seg) out.push({ from: "your qualified companies", says: `${seg.companies} of the ${seg.of} companies ATLAS qualified for you share this: ${seg.value}.`, weight: 1 });
  return out;
}
/** Being in the right industry is not a reason to post. One of these is. */
const REAL = new Set<Reason["from"]>(["your buyers' problems", "what you sell", "your goals", "your own point", "ORION"]);

const LEAN: Record<Trend["movement"], number> = { growing: 3, new: 3, steady: 1, several: 2, few: 1, one: 0 };

export interface Judged { opportunities: Opportunity[]; not_offered: { what: string; why: string }[]; topics: { topic: Topic; trend: Trend; reasons: Reason[] }[]; left_out: LeftOut[] }

export function judge(i: ContentInputs): Judged {
  const left_out = [...i.left_out], not_offered: Judged["not_offered"] = [], b = i.brain;
  const allowed = i.items.filter((x) => {
    const hit = b.exclusions.find((e) => exclusionMatches(`${x.text} ${x.who.name ?? ""}`, e));
    if (hit) left_out.push({ id: x.id, why: `ruled out by your Company Brain: ${hit}` });
    // Older than the weeks we compare with: it can be neither news nor part of a trend.
    const age = ageInDays(x.date, i.now), old = age !== null && age >= WEEK_DAYS + HISTORY_DAYS;
    if (!hit && old) left_out.push({ id: x.id, why: "more than five weeks old" });
    return !hit && !old;
  });
  const topics = cluster(dedupe(allowed)).map((topic) => ({ topic, trend: trendOf(topic, i.now, i.collecting_since), words: new Set(termsOf(topic.stories.map((s) => s.text).join(" "))) }))
    .map((t) => ({ ...t, reasons: whyUs(t.topic, t.words, i) }));

  const opportunities: Opportunity[] = [];
  for (const { topic, trend, reasons, words } of topics) {
    const fresh = topic.stories.filter((s) => thisWeek(s, i.now)), label = clip((fresh[0] ?? topic.stories[0]).text.split(/[.!?\n]/)[0], 110);
    const no = (why: string) => { not_offered.push({ what: label, why }); };
    if (!fresh.length) { no(topic.stories.every((s) => !s.date) ? "no date, so we cannot say it is from this week" : "nothing new this week"); continue; }
    if (!reasons.some((r) => REAL.has(r.from))) { no("nothing connects it to your buyers' problems, your goals or what you sell"); continue; }
    // The best-supported story of the week carries the draft; the rest support it.
    const lead = fresh[0], signals = topic.stories.map((s) => s.signal_id).filter((x): x is string => !!x), rival = topic.stories.find((s) => s.who.role === "competitor");
    const discussion = fresh.find((s) => s.origin === "supplied" && s.url && s.who.role !== "competitor" && s.who.role !== "publisher");
    const key = `${discussion && !signals.length ? "join" : "publish"}:${[...(signals.length ? signals : topic.stories.map((s) => s.url ?? s.id))].sort()[0]}`;
    if (topic.stories.some((s) => [s, ...s.copies].some((c) => i.dismissed.includes(c.id) || (c.url && i.dismissed.includes(c.url))))) { no("you turned this idea down"); continue; }
    const said = i.recent.find((r) => { const x = termsOf(`${r.title} ${r.body ?? ""}`), core = topic.terms.length >= 2 ? topic.terms : termsOf(lead.text); return core.length >= 2 && core.filter((w) => x.includes(w)).length / core.length >= 0.6; });
    if (said) { no(`you already covered it: “${clip(said.title, 80)}”`); continue; }

    const point = first(b.our_points, words), audience = b.audiences.find((a) => words.has(termsOf(a)[0])) ?? b.audiences[0] ?? null;
    const reader = audience ?? "your readers", subject = topic.words.slice(0, 2).join(" and ") || "this";
    const angle = rival
      ? `What this means for buyers${audience ? ` (${audience})` : ""} comparing options. It is ${rival.who.name ?? "a competitor"}'s news: say so, and compare nothing.${point ? ` Your own point: “${point}”.` : ""}`
      : key.startsWith("join") ? (point ? `Reply with your own point, “${point}”. Do not pitch.` : `Reply from your own experience. Do not pitch.`)
      : point ? `Make your own point, “${point}”, with this as the reason to say it now.` : `Say what ${reader} should do differently, from your own experience.`;
    const claim = (s: Story) => `${clip(s.text, 260)}${s.date ? ` (${s.date})` : ""}`;
    const confirmed = topic.stories.filter((s) => s.support === "corroborated" || s.support === "self_reported").map(claim), unconfirmed = topic.stories.filter((s) => s.support === "single_source" || s.support === "supplied").map(claim);
    opportunities.push({
      key, kind: key.startsWith("join") ? "join" : "publish", title: label, what_happened: clip(lead.text, 320), trend, why_us: reasons, audience, angle,
      ask_first: point ? null : `What have you seen yourself about ${subject}? One or two sentences are enough.`,
      sources: topic.stories.map(sourceOf), confirmed, unconfirmed,
      about: rival ? { name: rival.who.name, role: "competitor" } : { name: lead.who.name, role: lead.who.role },
      score: reasons.reduce((a, r) => a + r.weight, 0) + LEAN[trend.movement] + (confirmed.length ? 1 : 0),
      start: lead.signal_id ?? signals[0]
        ? { source: "signal", signal_id: lead.signal_id ?? signals[0], related_signal_ids: signals.filter((x) => x !== (lead.signal_id ?? signals[0])), surface: "linkedin_post" }
        : { source: "idea", idea: `${discussion ? "Reply to a post you shared with us" : lead.origin === "public_web" ? `${lead.host ?? "A website"} reports` : "A post you shared with us"}: “${clip(lead.text, 400)}”`, surface: discussion ? "linkedin_comment" : "linkedin_post" },
    });
  }
  opportunities.sort((a, z) => z.score - a.score || (z.sources[0].date ?? "").localeCompare(a.sources[0].date ?? "") || a.key.localeCompare(z.key));
  // Each idea must bring a reason the stronger ones did not, or it is the same idea told twice. A competitor's
  // news is its own idea.
  const used = new Set<string>(), kept = opportunities.filter((o) => {
    if (o.about.role === "competitor") return true;
    const mine = o.why_us.filter((r) => REAL.has(r.from)).map((r) => r.says), adds = mine.some((r) => !used.has(r));
    mine.forEach((r) => used.add(r));
    if (!adds) not_offered.push({ what: o.title, why: "a stronger idea above makes the same point" });
    return adds;
  });
  for (const o of kept.slice(MAX_IDEAS)) not_offered.push({ what: o.title, why: "weaker than the ideas above" });
  return { opportunities: kept.slice(0, MAX_IDEAS), not_offered, topics: topics.map(({ topic, trend, reasons }) => ({ topic, trend, reasons })), left_out };
}

// ── the six questions ────────────────────────────────────────────────────────

export interface Answer { question: string; says: string; points: { text: string; sources: Source[] }[] }
export interface WeeklyReport {
  version: typeof CONTENT_INTEL_VERSION; week_ending: string; brain_fingerprint: string | null;
  /** What was read. Shown above the answers, always. */
  coverage: { says: string; read: number; public_web: number; websites: number; supplied: number; linkedin_posts_supplied: number; undated: number; compared_with_earlier_weeks: boolean };
  answers: Answer[];
  ideas: Opportunity[];
  not_offered: Judged["not_offered"]; left_out: LeftOut[];
}
const n = (x: number, one: string, many = `${one}s`) => `${x} ${x === 1 ? one : many}`;

export function weeklyReport(i: ContentInputs): WeeklyReport {
  const j = judge(i), web = i.items.filter((x) => x.origin === "public_web"), sup = i.items.filter((x) => x.origin === "supplied"), li = sup.filter((x) => isLinkedIn(x.host)).length;
  const history = (ageInDays(i.collecting_since, i.now) ?? 0) >= 35;
  const says = `Based on ${n(web.length, "event")} from ${n(new Set(web.map((x) => x.host)).size, "public website")} and ${n(sup.length, "post or note", "posts or notes")} you added${li ? ` (${li} from LinkedIn)` : ""}. ` +
    `Agentory does not read LinkedIn itself, so this is not a picture of LinkedIn as a whole.${history ? "" : " There are fewer than four earlier weeks to compare with, so nothing here is called growing."}`;
  const live = j.topics.filter((t) => t.topic.stories.some((s) => thisWeek(s, i.now)));
  const point = (t: Judged["topics"][number]) => ({ text: `${clip(t.topic.stories[0].text, 160)} — ${t.trend.says}`, sources: t.topic.stories.map(sourceOf) });
  const byVoices = [...live].sort((a, b) => b.trend.voices_this_week - a.trend.voices_this_week);
  const relevant = byVoices.filter((t) => t.reasons.some((r) => r.from !== "ORION")), several = relevant.filter((t) => t.trend.voices_this_week >= 2);
  // A story about nothing you do is counted, not listed as your industry's news.
  const linked = byVoices.filter((t) => t.reasons.length || t.topic.stories.some((s) => s.who.role === "competitor" || s.who.role === "customer")), rest = byVoices.length - linked.length;
  const customers = live.filter((t) => t.topic.stories.some((s) => s.who.role === "customer"));
  const watched = live.flatMap((t) => t.topic.stories.filter((s) => thisWeek(s, i.now) && (s.who.role === "competitor" || s.who.role === "creator")));
  const join = j.opportunities.filter((o) => o.kind === "join"), publish = j.opportunities.filter((o) => o.kind === "publish");
  const idea = (o: Opportunity) => ({ text: `${o.title} — ${o.angle}`, sources: o.sources });
  const q = (question: string, points: Answer["points"], yes: string, none: string): Answer => ({ question, says: points.length ? yes : none, points });
  const nothing = "Nothing we read this week.";
  return {
    version: CONTENT_INTEL_VERSION, week_ending: i.now.toISOString().slice(0, 10), brain_fingerprint: i.brain.fingerprint,
    coverage: { says, read: i.items.length, public_web: web.length, websites: new Set(web.map((x) => x.host)).size, supplied: sup.length, linkedin_posts_supplied: li, undated: i.items.filter((x) => !x.date).length, compared_with_earlier_weeks: history },
    answers: [
      q("What is happening in my industry this week?", linked.slice(0, 6).map(point), `In the sources we read:${rest ? ` (${n(rest, "other story", "other stories")} had no clear link to your business.)` : ""}`,
        rest ? `${n(rest, "story", "stories")} this week, none with a clear link to your business.` : nothing),
      q("Which topics matter to my ideal customers?", (customers.length ? [...customers, ...several.filter((t) => !customers.includes(t))] : several).slice(0, 5).map(point),
        customers.length ? "Topics your customers raised in posts you added, then topics close to their problems that several sources covered:" : "Close to your customers' problems, and covered by more than one source. We cannot see what your customers read or react to:",
        "No topic close to your customers' problems was covered by more than one source. We cannot see what your customers read or react to."),
      q("What are competitors and industry voices saying?", watched.slice(0, 6).map((s) => ({ text: `${s.who.name && s.text.startsWith(s.who.name) ? "" : `${s.who.name ?? (s.who.role === "competitor" ? "A competitor" : "An industry voice")}: `}${clip(s.text, 180)}`, sources: [sourceOf(s)] })),
        "From public announcements and posts you added:", "None of your listed competitors made news in the sources we read. Add a link to follow a post or a person."),
      q("Which conversations should we join?", join.map(idea), "Posts you added that fit your business:", sup.length ? "None of the posts you added fits your business closely enough to recommend a reply." : "We only see conversations you add. Paste a post with its link to have it considered."),
      q("What should we publish this week?", publish.map(idea), n(publish.length, "idea") + ", strongest first:", "Nothing strong enough this week. Skipping a week is better than posting filler."),
      q("Why are these relevant?", j.opportunities.map((o) => ({ text: `${o.title} — ${o.why_us.map((r) => r.says).join(" ")}`, sources: o.sources })), "For each idea:", "There are no ideas to explain."),
    ],
    ideas: j.opportunities, not_offered: j.not_offered, left_out: j.left_out,
  };
}

// ── to LYRA ──────────────────────────────────────────────────────────────────

/** The brief the existing content handoff carries. Confirmed and unconfirmed claims never mix. */
export function briefFor(o: Opportunity, i: ContentInputs): LyraContentBrief | null {
  if (o.start.source !== "signal") return null;
  const id = o.start.signal_id, item = i.items.find((x) => x.signal_id === id), b = i.brain;
  if (!item) return null;
  const claims: LyraClaim[] = o.sources.map((s) => ({ text: s.excerpt, status: s.support === "corroborated" || s.support === "self_reported" ? "confirmed" as const : "uncertain" as const, sources: s.url ? [s.url] : [] }));
  return {
    brief_version: LYRA_BRIEF_VERSION,
    signal: { id, summary: item.text, event_date: item.date, verification: item.support as LyraContentBrief["signal"]["verification"], independent_sources: item.independent_sources ?? 1 },
    sources: o.sources.filter((s) => s.url).map((s) => ({ url: s.url!, domain: s.host ?? "" })), claims,
    brand: { tone: b.tone, voice_notes: b.voice_notes, avoid: b.avoid_words },
    restrictions: ["Do not present uncertain claims as fact.", "Do not compare us with any competitor; there is no verified basis for a comparison.", "Do not name or contact individuals.",
      ...(o.about.role === "competitor" ? [`This is ${o.about.name ?? "a competitor"}'s news, not ours.`] : []),
      ...b.never_claim.map((x) => `Never claim: ${x}`), ...b.exclusions.map((x) => `Do not target or court ${x} — excluded by your Company Brain.`), ...b.preferences],
    audience: o.audience ? [o.audience] : ["your target customers"], angle: o.angle, claimable_company_facts: b.claimable.slice(0, 5), competitor_subject: o.about.role === "competitor",
  };
}

/** The same `lyra_content` handoff ORION already sends: a person approves it, and it can only become an unpublished draft. */
export function handoffFor(workspaceId: string, o: Opportunity, i: ContentInputs): Handoff<{ brief: LyraContentBrief }> | null {
  const brief = briefFor(o, i);
  if (!brief || o.start.source !== "signal") return null;
  const ids = [o.start.signal_id, ...o.start.related_signal_ids], company = o.about.name && o.about.role !== "publisher" ? { name: o.about.name, domain: null, account_id: null } : null;
  const best = brief.signal.verification as Handoff["verification"]["level"];
  return {
    contract_version: COLLAB_CONTRACT_VERSION, workspace_id: workspaceId, source_agent: "orion", target_agent: "lyra", kind: "lyra_content", company, signal_ids: ids, lead_ids: [],
    brain_fingerprint: i.brain.fingerprint, reason: `${o.title}. ${o.why_us.map((r) => r.says).join(" ")}`.slice(0, 500),
    evidence: o.sources.filter((s) => ids.includes(s.id)).map((s) => ({ ref: `signal_events:${s.id}`, url: s.url })),
    verification: { level: best, independent_sources: brief.signal.independent_sources, confidence: best === "corroborated" ? "high" : best === "self_reported" ? "medium" : "low", confirmed: o.confirmed, inferred: o.unconfirmed },
    requires_approval: true, idempotency_key: idempotencyKeyFor("lyra_content", company, ids), payload: { brief },
  };
}

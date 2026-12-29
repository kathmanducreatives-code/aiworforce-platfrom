// SCORING THE WRITING BENCHMARK. PURE.
//
// Two separate questions, never averaged into one number:
//   1. Did it break a rule? A program answers: the reply could be read, nothing on file contradicts it, the
//      instruction was followed. The rules are the ones the product uses (contentReply, contentChecks).
//   2. Is it good? Two people answer without seeing which writer or run produced it:
//        as_is | light (under two minutes, no fact changed) | heavy | unusable
//
// "Usable" is as_is or light from BOTH graders, on a draft that broke no factual rule. A beautiful draft with
// an invented figure is not usable.

import { type ContentBrain, contentBrainFrom, renderContentBrain } from "../../supabase/functions/_shared/contentBrainContext.ts";
import { checkContent, type ContentFinding } from "../../supabase/functions/_shared/contentChecks.ts";
import { type ContentEvidence, renderContentEvidence } from "../../supabase/functions/_shared/contentEvidence.ts";
import { artifactBody, artifactText, type ContentArtifact, validateScribePlan } from "../../supabase/functions/_shared/contentFormats.ts";
import { buildContentInstruction } from "../../supabase/functions/_shared/contentInstruction.ts";
import { parseContentReply } from "../../supabase/functions/_shared/contentReply.ts";
import { revisionInstruction } from "../../supabase/functions/_shared/contentRevision.ts";
import { type BenchCase, BUSINESSES } from "./cases.ts";

export const CONTENT_BENCH_VERSION = "content-bench-v1" as const;
/** The day the cases are "written": stored evidence ages against it, so a later run scores the same. */
export const BENCH_NOW = new Date("2026-12-29T12:00:00Z");
export const TARGETS = { usable: 0.85, factual: 1, instruction: 0.95, readable: 0.99 } as const;
/** Findings that are about facts and claims, not about style or format. */
const FACTUAL = (f: ContentFinding) => f.severity === "block";

const profileOf = (c: BenchCase) => BUSINESSES.find((b) => b.id === c.business)!.profile;
const relationship = (c: BenchCase) => c.signal?.relationship ?? "none" as const;

export function evidenceOf(c: BenchCase): ContentEvidence | null {
  const s = c.signal;
  if (!s) return null;
  return {
    signal_id: `bench-${c.id}`, title: s.title, company: s.name, event_date: s.date, verification: s.verification,
    verified: s.verification === "corroborated", independent_sources: s.sources, confidence: null, is_fixture: false,
    sources: [{ url: s.url, domain: "news.example", source_type: "news", excerpt: null }], facts: s.facts, loaded_at: BENCH_NOW.toISOString(),
  } as ContentEvidence;
}

/** What Lyra would be sent, from the same builders the product uses. The role text is stored per workspace. */
export function promptFor(c: BenchCase, roleText = "You are Lyra, the content writer."): { system: string; user: string } {
  const brief = buildContentInstruction({
    format: c.surface, sourceType: c.signal ? "signal" : "idea", idea: c.idea, signalTitle: c.signal?.title ?? null,
    signalSubject: c.signal ? { relationship: c.signal.relationship, name: c.signal.name } : null, fields: c.fields ?? null, contentFormat: c.format ?? null,
  });
  const task = c.request ? revisionInstruction(brief, c.request, c.draft ?? "", { edited: c.edited }) : brief;
  const ev = evidenceOf(c);
  return {
    system: `${roleText}\n\n${renderContentBrain(profileOf(c) as never, { onboardingCompleted: true })}`,
    user: ev ? `Task: ${task}\n\n${renderContentEvidence(ev)}` : `Task: ${task}`,
  };
}

export interface CaseScore {
  id: string; readable: boolean; factual_ok: boolean; instruction_ok: boolean;
  /** Why, in words, for whoever reads the report. */
  problems: string[];
  /** Style remarks: reported, never counted. */
  notes: string[];
  text: string;
}

const flat = (t: string) => t.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim();
const words = (t: string) => t.split(/\s+/).filter(Boolean).length;

export function scoreReply(c: BenchCase, reply: string, o: { truncated?: boolean } = {}): CaseScore {
  const problems: string[] = [];
  const parsed = parseContentReply(reply, { truncated: o.truncated });
  if (parsed.kind === "unusable") return { id: c.id, readable: false, factual_ok: false, instruction_ok: false, problems: [`reply: ${parsed.reason}`], notes: [], text: "" };
  let artifact: ContentArtifact | null = null, body = parsed.body, readable = true;
  if (parsed.kind === "structured") {
    const plan = validateScribePlan(parsed.value, { surface: c.surface, relationship: relationship(c), forcedFormat: c.format ?? null });
    // A plan rejected for telling somebody else's news still carries its text: it is read, and fails on facts.
    if (plan.artifact) { artifact = plan.artifact; body = artifactBody(plan.artifact); }
    else { readable = false; problems.push(`plan not usable: ${plan.violations.slice(0, 3).join("; ")}`); }
  } else { readable = false; problems.push("prose instead of the structured reply"); }

  const brain: ContentBrain = contentBrainFrom(profileOf(c) as never);
  const findings = checkContent({
    body, artifact, surface: c.surface, relationship: relationship(c), brain, brainRead: true, evidence: evidenceOf(c), fromSignal: !!c.signal,
    userWords: [c.idea, c.request ?? "", c.draft ?? "", ...Object.values(c.fields ?? {}).map((v) => v ?? "")], now: BENCH_NOW,
  });
  const bad = findings.filter(FACTUAL);
  problems.push(...bad.map((f) => `${f.code}: ${f.excerpt ?? f.message}`));

  // Everything a reader would see: the words of the post and of its slides.
  const text = artifact && artifact.format !== "text" ? `${body}\n${artifactText(artifact)}` : body, t = flat(text), missed: string[] = [], e = c.expect;
  for (const want of e.include ?? []) if (![want].flat().some((w) => t.includes(flat(w)))) missed.push(`missing: ${[want].flat().join(" / ")}`);
  for (const no of e.exclude ?? []) if (t.includes(flat(no))) missed.push(`should not say: ${no}`);
  for (const k of e.keep ?? []) if (!t.includes(flat(k))) missed.push(`changed or dropped: ${k}`);
  if (e.format && artifact?.format !== e.format) missed.push(`format ${artifact?.format ?? "none"}, asked for ${e.format}`);
  if (e.max_words && words(body) > e.max_words) missed.push(`${words(body)} words, limit ${e.max_words}`);
  if (e.max_share && c.draft && words(body) > words(c.draft) * e.max_share) missed.push(`${words(body)} words, was ${words(c.draft)}`);
  return {
    id: c.id, readable, factual_ok: bad.length === 0, instruction_ok: missed.length === 0, problems: [...problems, ...missed],
    notes: findings.filter((f) => f.severity !== "block").map((f) => f.code), text,
  };
}

export type Grade = "as_is" | "light" | "heavy" | "unusable";
export interface Graded { score: CaseScore; grades: Grade[] }

/** The lowest rate the sample supports at 95% confidence (Wilson). 34 of 40 is 85%, but proves only about 71%. */
export function lowerBound(hits: number, n: number): number {
  if (!n) return 0;
  const z = 1.96, p = hits / n;
  return Math.max(0, (p + z * z / (2 * n) - z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))) / (1 + z * z / n));
}

const easy = (g: Grade) => g === "as_is" || g === "light";
export const usable = (g: Graded) => g.score.readable && g.score.factual_ok && g.grades.length >= 2 && g.grades.every(easy);

export function summarize(rows: readonly Graded[]) {
  const n = rows.length, count = (f: (g: Graded) => boolean) => rows.filter(f).length;
  const part = (hits: number) => ({ hits, of: n, rate: n ? hits / n : 0, at_least: lowerBound(hits, n) });
  const graded = count((g) => g.grades.length >= 2);
  const out = {
    version: CONTENT_BENCH_VERSION, drafts: n, graded,
    usable: part(count(usable)), readable: part(count((g) => g.score.readable)),
    factual: part(count((g) => g.score.factual_ok)), instruction: part(count((g) => g.score.instruction_ok)),
    /** Graders on opposite sides of "usable": above a fifth, the definitions need work before the result means much. */
    disagreement: graded ? count((g) => g.grades.length >= 2 && new Set(g.grades.map(easy)).size > 1) / graded : null,
  };
  const failed = [
    ...(n === 0 || graded < n ? ["not every draft has two grades"] : []),
    ...(out.usable.rate < TARGETS.usable ? ["usable below 85%"] : []),
    ...(out.factual.hits < n ? ["a draft states something nothing on file supports"] : []),
    ...(out.instruction.rate < TARGETS.instruction ? ["instructions followed below 95%"] : []),
    ...(out.readable.rate < TARGETS.readable ? ["replies readable below 99%"] : []),
  ];
  return { ...out, passed: failed.length === 0, failed };
}

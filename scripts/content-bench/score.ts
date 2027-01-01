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
import { getAgentorySystemPrompt } from "../../supabase/functions/_shared/agentorySystemPrompt.ts";
import { summarizeRegistryForPrompt } from "../../supabase/functions/_shared/actorRegistry.ts";
import { type BenchCase, BUSINESSES, HELD_OUT } from "./cases.ts";
import { categoryOf, DIMENSIONS, type Dimension, type FailureCategory, JUDGED } from "./rubric.ts";
import { ROLES } from "./roles.ts";

export const CONTENT_BENCH_VERSION = "content-bench-v2" as const;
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

/** Exactly what run-agent sends for Lyra: role, the shared system prompt with its tool list, the Company Brain, then the task. */
export function promptFor(c: BenchCase, roleText: string = ROLES.shipped): { system: string; user: string } {
  const brief = buildContentInstruction({
    format: c.surface, sourceType: c.signal ? "signal" : "idea", idea: c.idea, signalTitle: c.signal?.title ?? null,
    signalSubject: c.signal ? { relationship: c.signal.relationship, name: c.signal.name } : null, fields: c.fields ?? null, contentFormat: c.format ?? null,
  });
  const task = c.request ? revisionInstruction(brief, c.request, c.draft ?? "", { edited: c.edited }) : brief;
  const ev = evidenceOf(c);
  return {
    system: `${roleText}\n\n${getAgentorySystemPrompt({ taskType: "agent_execution", currentAgent: "scribe", actorRegistrySummary: summarizeRegistryForPrompt() })}\n\n${renderContentBrain(profileOf(c) as never, { onboardingCompleted: true })}`,
    user: ev ? `Task: ${task}\n\n${renderContentEvidence(ev)}` : `Task: ${task}`,
  };
}

export interface CaseScore {
  id: string; readable: boolean; factual_ok: boolean; instruction_ok: boolean;
  /** Why, in words, for whoever reads the report. */
  problems: string[];
  /** The same, as categories that can be counted across a run (rubric.ts). */
  failures: FailureCategory[];
  /** Style remarks: reported, never counted. */
  notes: string[];
  text: string;
}

const flat = (t: string) => t.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim();
const words = (t: string) => t.split(/\s+/).filter(Boolean).length;

export function scoreReply(c: BenchCase, reply: string, o: { truncated?: boolean } = {}): CaseScore {
  const problems: string[] = [];
  const parsed = parseContentReply(reply, { truncated: o.truncated });
  if (parsed.kind === "unusable") return { id: c.id, readable: false, factual_ok: false, instruction_ok: false, problems: [`reply: ${parsed.reason}`], failures: ["unreadable"], notes: [], text: "" };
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
  const failures = new Set<FailureCategory>([...(readable ? [] : ["unreadable" as const]), ...bad.map((f) => categoryOf(f.code))]);
  const miss = (f: FailureCategory, why: string) => { missed.push(why); failures.add(f); };
  for (const want of e.include ?? []) if (![want].flat().some((w) => t.includes(flat(w)))) miss("fact_or_point_missing", `missing: ${[want].flat().join(" / ")}`);
  for (const no of e.exclude ?? []) if (t.includes(flat(no))) miss("said_what_was_ruled_out", `should not say: ${no}`);
  for (const k of e.keep ?? []) if (!t.includes(flat(k))) miss(c.edited ? "manual_edit_lost" : "changed_too_much", `changed or dropped: ${k}`);
  if (e.format && artifact?.format !== e.format) miss("wrong_format", `format ${artifact?.format ?? "none"}, asked for ${e.format}`);
  if (e.max_words && words(body) > e.max_words) miss("wrong_length", `${words(body)} words, limit ${e.max_words}`);
  if (e.max_share && c.draft && words(body) > words(c.draft) * e.max_share) miss("wrong_length", `${words(body)} words, was ${words(c.draft)}`);
  return {
    id: c.id, readable, factual_ok: bad.length === 0, instruction_ok: missed.length === 0, problems: [...problems, ...missed], failures: [...failures],
    notes: findings.filter((f) => f.severity !== "block").map((f) => f.code), text,
  };
}

/**
 * "Unreadable" covers several different faults, and they have different cures. `product` says what a customer would have
 * seen: the product keeps the words of a prose reply or a wrong plan, and refuses only what is empty, cut off or broken.
 */
export type Unreadable = "readable" | "request_failed" | "empty_reply" | "cut_off" | "malformed_reply" | "prose_instead_of_json" | "another_reply_shape" | "plan_rejected";
export function whyUnreadable(c: BenchCase, r: { reply: string; truncated?: boolean; http?: number }): { cause: Unreadable; detail: string | null; product: "saved" | "saved_for_review" | "refused" } {
  if (r.http !== undefined && r.http !== 200) return { cause: "request_failed", detail: r.http ? `HTTP ${r.http}` : "no answer in time", product: "refused" };
  const p = parseContentReply(r.reply, { truncated: r.truncated });
  if (p.kind === "unusable") return { cause: p.reason, detail: null, product: "refused" };
  if (p.kind === "text") return { cause: "prose_instead_of_json", detail: null, product: "saved_for_review" };
  const plan = validateScribePlan(p.value, { surface: c.surface, relationship: relationship(c), forcedFormat: c.format ?? null });
  if (plan.artifact) return { cause: "readable", detail: null, product: "saved" };
  const shape = Object.keys(p.value).slice(0, 8).join(", ");
  return "strategy" in p.value || "artifact" in p.value ? { cause: "plan_rejected", detail: plan.violations.slice(0, 3).join("; "), product: "saved_for_review" } : { cause: "another_reply_shape", detail: `keys: ${shape}`, product: "saved_for_review" };
}

export type Grade = "as_is" | "light" | "heavy" | "unusable";
/** 1 to 4 on each dimension people judge (rubric.ts), and why, when the grade was heavy or unusable. */
export type Marks = Partial<Record<Dimension, number>>;
export interface Graded { score: CaseScore; grades: Grade[]; marks?: Marks[]; reasons?: FailureCategory[] }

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
  const mean = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length * 100) / 100 : null);
  const group = (key: (id: string) => string) => Object.fromEntries([...new Set(rows.map((r) => key(r.score.id)))].sort().map((k) => {
    const of = rows.filter((r) => key(r.score.id) === k);
    return [k, { usable: of.filter(usable).length, of: of.length }];
  }));
  const causes: Record<string, number> = {};
  for (const r of rows) for (const f of new Set([...r.score.failures, ...(r.reasons ?? [])])) causes[f] = (causes[f] ?? 0) + 1;
  // A dimension a program can settle is a pass rate; one it cannot is people's average. Neither changes the verdict.
  const dimensions = Object.fromEntries(Object.entries(DIMENSIONS).map(([d, def]) => [d, def.judge === "program"
    ? { pass: n ? count((g) => !g.score.failures.some((f) => def.fails.includes(f))) / n : null }
    : { average: mean(rows.flatMap((r) => (r.marks ?? []).map((m) => m[d as Dimension]).filter((x): x is number => typeof x === "number" && x >= 1 && x <= 4))), out_of: 4 }]));
  const weak = JUDGED.filter((d) => { const a = (dimensions[d] as { average: number | null }).average; return a !== null && a < 3; });
  const detail = { dimensions, weak, causes, by_kind: group((id) => id.slice(id.indexOf("-") + 1)), by_business: group((id) => id.slice(0, id.indexOf("-"))),
    held_out: (() => { const of = rows.filter((r) => HELD_OUT.includes(r.score.id.slice(0, r.score.id.indexOf("-")))); return { usable: of.filter(usable).length, of: of.length }; })() };
  const failed = [
    ...(n === 0 || graded < n ? ["not every draft has two grades"] : []),
    ...(out.usable.rate < TARGETS.usable ? ["usable below 85%"] : []),
    ...(out.factual.hits < n ? ["a draft states something nothing on file supports"] : []),
    ...(out.instruction.rate < TARGETS.instruction ? ["instructions followed below 95%"] : []),
    ...(out.readable.rate < TARGETS.readable ? ["replies readable below 99%"] : []),
  ];
  return { ...out, ...detail, passed: failed.length === 0, failed };
}

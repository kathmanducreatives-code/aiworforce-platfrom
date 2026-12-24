// COMPANY BRAIN · STRATEGIC INTELLIGENCE W9 — the strategic block in MODEL PROMPTS (2026-12-25).
//
// Where a model writes for the user — ORION's chat answers (converse + draft), ORION's daily brief
// and LYRA's drafts — it may see a short, factual block: goals with deadlines and days left, the
// offer and differentiators, declared triggers, approved learned rankings (labelled by who said so)
// and known gaps. Built by compileAgentContext (W2), inside the task's character budget.
//
// RULES
//   * OFF unless AGENTORY_BRAIN_STRATEGY_PROMPT=true. Off = the prompt is byte-for-byte unchanged.
//   * Answer prompts only. Never routing / understanding, never ATLAS planning (the frozen Brain
//     contract), never LISA (no model prompt). It explains and prioritises; it never changes who is
//     eligible, excluded or found.
//   * Only what the strategy layer already serves: approved memory and the profile. No shadow
//     records, no pending proposals, no decision events.
//   * Fact discipline: one fixed rule line tells the model to cite goals and deadlines exactly as
//     written and invent none.
//   * A Brain with nothing strategic adds ONE fixed line, not an empty heading.
// PURE (the switch reads an injected env reader).

import type { SharedBrainContext } from "../companyBrainContextLoader.ts";
import { agentStrategyStamp, strategicContextBlock, type AgentStrategyStamp } from "../companyBrainAgentViews.ts";
import { DEFAULT_BUDGET, type AgentTask } from "./agentContext.ts";

export const STRATEGY_PROMPT_FLAG = "AGENTORY_BRAIN_STRATEGY_PROMPT";
export const STRATEGY_PROMPT_VERSION = "sprompt1";
/** The tasks whose prompts may carry the block (LISA and ATLAS deliberately absent). */
export type PromptTask = Extract<AgentTask, "orion.brief" | "lyra.draft">;

export const STRATEGY_PROMPT_RULES =
  "How to use STRATEGIC CONTEXT: use it to explain why something matters and in what order. It never changes who is eligible, " +
  "excluded or included. Quote goals, deadlines and days left exactly as written; never invent a goal, a deadline, a target or progress " +
  "towards it. \"Learned\" lines are ranking preferences the team approved; say whether the team told us or Agentory noticed, as written.";
export const STRATEGY_PROMPT_EMPTY = "STRATEGIC CONTEXT: no goals, offer or buying triggers are recorded in the Company Brain yet. Do not assume any.";

/** Off unless explicitly switched on. */
export function strategyPromptEnabled(read: (k: string) => string | undefined = (k) => {
  try { return (globalThis as { Deno?: { env: { get(k: string): string | undefined } } }).Deno?.env.get(k); } catch { return undefined; }
}): boolean {
  return ["true", "1", "on"].includes(String(read(STRATEGY_PROMPT_FLAG) ?? "").trim().toLowerCase());
}

export interface StrategyPrompt {
  /** "" when off or when there is no Brain context; otherwise the block + the rule line. */
  text: string;
  /** What the output should record about the strategy it was given (null when nothing was added). */
  stamp: (AgentStrategyStamp & { prompt_version: typeof STRATEGY_PROMPT_VERSION; chars: number }) | null;
}

/** The most a prompt can grow by for this task (the size guard tests hold every site to it). */
export function strategyPromptMaxChars(task: PromptTask): number {
  return DEFAULT_BUDGET[task] + STRATEGY_PROMPT_RULES.length + 1;
}

export function strategyPromptBlock(ctx: SharedBrainContext | null, task: PromptTask, opts: { enabled: boolean; now?: Date }): StrategyPrompt {
  if (!opts.enabled || !ctx || ctx.status === "missing") return { text: "", stamp: null };
  const now = opts.now ?? new Date();
  const block = strategicContextBlock(ctx, task, now);
  const text = block ? `${block}\n${STRATEGY_PROMPT_RULES}` : STRATEGY_PROMPT_EMPTY;
  return { text, stamp: { ...agentStrategyStamp(ctx, task, now), prompt_version: STRATEGY_PROMPT_VERSION, chars: text.length } };
}

/** Append the block to an existing prompt section ("" or null section stays as it was). */
export function withStrategy(section: string | null, p: StrategyPrompt): string | null {
  return section && p.text ? `${section}\n\n${p.text}` : section;
}

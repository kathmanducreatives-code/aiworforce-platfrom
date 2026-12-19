// MISSION CONTRACT v4 WIRING for lead-pipeline's strategy requests — one module, used by the
// edge function AND by the offline integration acceptance (tests A–M), so a test exercises the
// production path rather than a copy of it.
//
//   interpret         GPT reads the request into a contract (interpretContract); the workspace's
//                     CANONICAL Company Brain (loadBrainPlanningContext: profile + approved /
//                     person-authored memory) is applied to the contract before approval
//                     (applyCompanyBrain); a conflict is a question, never a silent winner (G3).
//   recompile         a run executes exactly the signed contract (hash checked), no model call.
//   brainFingerprint  G4: the Brain's rules now, compared with the approval's.
//
// `db` is a Supabase client (service role in the edge function; a fake offline).

import { readContract, type ContractGenerate } from "../missionContract/gptInterpreter.ts";
import { applyCompanyBrain, workspaceRulesFingerprint } from "../missionContract/brain.ts";
import { compileContract, ContractInvalidError } from "../missionContract/compile.ts";
import { contractHash, isExecutable, type MissionContract } from "../missionContract/contract.ts";
import { isNothingToCheckQuestion } from "../missionContract/interpret.ts";
import { mentionsBrainReference } from "../missionContract/semanticClasses.ts";
import { loadBrainPlanningContext } from "./brainContext.ts";
import type { StrategyDeps } from "./service.ts";

export const BRAIN_EMPTY_QUESTION = "You asked for companies matching your Company Brain, but it has no targeting rules I can apply yet. Which industry, location, size or signal should a company match?";

/** Only the named companies' identity would be checked: no REQUIRED ICP rule, from the request or the Brain. */
export function identityOnly(c: MissionContract): boolean {
  // Exclusions only narrow (authority.ts); they never say what a customer must BE, so a contract
  // whose only other REQUIRED rules are exclusions still has nothing to qualify the company against.
  const required = c.requirements.filter((r) => r.necessity === "required" && isExecutable(r) && r.dimension !== "exclusion");
  return required.length > 0 && required.every((r) => r.dimension === "known_companies");
}
export function identityOnlyQuestion(c: MissionContract): string {
  const names = c.requirements.flatMap((r) => (r.dimension === "known_companies" ? r.companies : []));
  return `I can find ${names.join(", ")} and prove who ${names.length === 1 ? "it is" : "they are"}, but your Company Brain has no required ICP rule to qualify ${names.length === 1 ? "it" : "them"} against yet. Which industry, location, size or signal must a customer match?`;
}

export function contractModeDeps(db: unknown, generate: ContractGenerate, o: { now?: () => Date } = {}): Pick<StrategyDeps, "interpret" | "recompile" | "brainFingerprint"> {
  return {
    interpret: async (query, ws, _count, input) => {
      // Read, apply the Brain, THEN freeze: an open request ("companies we should sell to") is
      // complete only once the Brain's ICP is on the contract (readContract's note).
      const r = await readContract(query, generate, input ?? {});
      if (!r.ok) return { error: r.error };
      const brain = await loadBrainPlanningContext(db as never, ws);
      // "What should a company match?" is premature while the Brain may still answer it: hold it
      // back, apply the Brain, and ask it again only if the contract is still not checkable.
      const held = r.contract.ambiguities.filter(isNothingToCheckQuestion);
      const read = held.length ? { ...r.contract, ambiguities: r.contract.ambiguities.filter((a) => !isNothingToCheckQuestion(a)) } : r.contract;
      const applied = applyCompanyBrain(read, brain.contractInput ?? null, { workspaceId: ws, ...(o.now ? { now: o.now() } : {}) });
      const report = applied.report;
      const withHeld = held.length && !applied.contract.requirements.some(isExecutable)
        ? { ...applied.contract, ambiguities: [...applied.contract.ambiguities, ...held] } : applied.contract;
      // "Matching our Company Brain" with a Brain that adds nothing: ask, never plan as if it had.
      const brainAdded = withHeld.requirements.some((x) => x.origin.source === "company_brain_policy" || x.origin.source === "company_brain_preference");
      const brainEmpty = mentionsBrainReference(query) && !brainAdded
        ? { ...withHeld, ambiguities: [...withHeld.ambiguities, { span: query.trim(), question: BRAIN_EMPTY_QUESTION }] } : withHeld;
      // QUALIFYING A NAMED COMPANY NEEDS SOMETHING TO QUALIFY IT AGAINST (D1 2026-12-19). Proving who a
      // company is never makes it a qualified customer: when nothing but its identity would be
      // checked, ask for the ICP, never plan an identity-only "qualification".
      const contract = !brainEmpty.ambiguities.length && identityOnly(brainEmpty)
        ? { ...brainEmpty, ambiguities: [...brainEmpty.ambiguities, { span: query.trim(), question: identityOnlyQuestion(brainEmpty) }] } : brainEmpty;
      if (contract.ambiguities.length) {
        return { error: "needs_clarification", clarification: { questions: contract.ambiguities.map((a) => a.question), message: contract.ambiguities.map((a) => a.question).join(" ") } };
      }
      let mission: Awaited<ReturnType<typeof compileContract>>;
      try { mission = await compileContract(contract); } catch (e) {
        if (e instanceof ContractInvalidError) return { error: e.message };
        throw e;
      }
      const hash = await contractHash(contract);
      return {
        mission, contract,
        brain: { status: brain.status, fields: brain.fields, applied: report.applied, rejected: report.notApplied,
          ...(report.merged ? { merged: report.merged } : {}), ...(report.refusedMemory ? { refusedMemory: report.refusedMemory } : {}) },
        replay: { proposal: { contract, contractHash: hash }, brain: { status: brain.status, fields: brain.fields, context: null,
          fingerprint: await workspaceRulesFingerprint(brain.contractInput ?? null, { workspaceId: ws, ...(o.now ? { now: o.now() } : {}) }) } },
      } as never;
    },
    recompile: async (_query, _count, replay) => {
      const approved = replay.proposal as { contract?: MissionContract; contractHash?: string } | null;
      if (!approved?.contract) return { error: "the approval carries no mission contract; plan again" };
      if (await contractHash(approved.contract) !== approved.contractHash) return { error: "the approved contract does not match its hash; plan again" };
      return { mission: await compileContract(approved.contract), contract: approved.contract };
    },
    brainFingerprint: async (ws) => {
      const b = await loadBrainPlanningContext(db as never, ws);
      return b.status === "unreadable" ? null : workspaceRulesFingerprint(b.contractInput ?? null, { workspaceId: ws, ...(o.now ? { now: o.now() } : {}) });
    },
  };
}

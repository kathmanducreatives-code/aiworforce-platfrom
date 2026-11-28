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
import { loadBrainPlanningContext } from "./brainContext.ts";
import type { StrategyDeps } from "./service.ts";

export function contractModeDeps(db: unknown, generate: ContractGenerate, o: { now?: () => Date } = {}): Pick<StrategyDeps, "interpret" | "recompile" | "brainFingerprint"> {
  return {
    interpret: async (query, ws) => {
      // Read, apply the Brain, THEN freeze: an open request ("companies we should sell to") is
      // complete only once the Brain's ICP is on the contract (readContract's note).
      const r = await readContract(query, generate);
      if (!r.ok) return { error: r.error };
      const brain = await loadBrainPlanningContext(db as never, ws);
      // "What should a company match?" is premature while the Brain may still answer it: hold it
      // back, apply the Brain, and ask it again only if the contract is still not checkable.
      const held = r.contract.ambiguities.filter(isNothingToCheckQuestion);
      const read = held.length ? { ...r.contract, ambiguities: r.contract.ambiguities.filter((a) => !isNothingToCheckQuestion(a)) } : r.contract;
      const applied = applyCompanyBrain(read, brain.contractInput ?? null, { workspaceId: ws, ...(o.now ? { now: o.now() } : {}) });
      const report = applied.report;
      const contract = held.length && !applied.contract.requirements.some(isExecutable)
        ? { ...applied.contract, ambiguities: [...applied.contract.ambiguities, ...held] } : applied.contract;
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

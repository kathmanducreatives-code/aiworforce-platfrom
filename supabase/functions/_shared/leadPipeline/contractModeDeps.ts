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

import { interpretContract, type ContractGenerate } from "../missionContract/gptInterpreter.ts";
import { applyCompanyBrain, workspaceRulesFingerprint } from "../missionContract/brain.ts";
import { compileContract } from "../missionContract/compile.ts";
import { contractHash, type MissionContract } from "../missionContract/contract.ts";
import { loadBrainPlanningContext } from "./brainContext.ts";
import type { StrategyDeps } from "./service.ts";

export function contractModeDeps(db: unknown, generate: ContractGenerate, o: { now?: () => Date } = {}): Pick<StrategyDeps, "interpret" | "recompile" | "brainFingerprint"> {
  return {
    interpret: async (query, ws) => {
      const r = await interpretContract(query, generate);
      if (!r.ok) return { error: r.error };
      const brain = await loadBrainPlanningContext(db as never, ws);
      const { contract, report } = applyCompanyBrain(r.contract, brain.contractInput ?? null, { workspaceId: ws, ...(o.now ? { now: o.now() } : {}) });
      if (contract.ambiguities.length) {
        return { error: "needs_clarification", clarification: { questions: contract.ambiguities.map((a) => a.question), message: contract.ambiguities.map((a) => a.question).join(" ") } };
      }
      const hash = await contractHash(contract);
      return {
        mission: await compileContract(contract), contract,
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

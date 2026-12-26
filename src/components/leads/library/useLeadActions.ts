// The lead's two provider actions, through the SAME production path the Workbench uses
// (runLeadAction → supabase.functions.invoke('run-agent')). The lead_candidate id + its matching plan come from
// the canonical read model, workspace/session are guarded, a SYNCHRONOUS single-flight guard prevents duplicate
// requests, and the canonical query is invalidated on success. Nothing here runs without a click.

import { useRef, useState } from "react";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { useWorkspace } from "@/contexts/WorkspaceContext";
import { useAuth } from "@/hooks/useAuth";
import { runLeadAction } from "@/lib/leadActions";
import type { LeadRow } from "@/lib/leadLibrary/types";
import { planLeadDetailAction, createLeadActionController, researchActionLabel, decisionMakerActionLabel, type LeadDetailActionKind } from "@/lib/leadLibrary/leadDetailActions";

export function useLeadActions(lead: LeadRow) {
  const { workspaceId } = useWorkspace();
  const { session } = useAuth();
  const qc = useQueryClient();
  const [running, setRunning] = useState<LeadDetailActionKind | null>(null);

  // Latest values captured in a ref so the stable controller reads fresh deps.
  const depsRef = useRef({ lead, workspaceId, session });
  depsRef.current = { lead, workspaceId, session };

  // Controller created ONCE. Its in-flight flag is a plain closure variable, so
  // two clicks in the same tick can never both fire a request.
  const controllerRef = useRef<ReturnType<typeof createLeadActionController>>();
  if (!controllerRef.current) {
    controllerRef.current = createLeadActionController({
      runLeadAction,
      onStateChange: setRunning,
      onSuccess: async (kind) => {
        const ws = depsRef.current.workspaceId;
        toast.success(kind === "find_decision_makers" ? "Decision-maker search complete." : "Company research complete.");
        // Single canonical refetch: the open company is derived live from these rows.
        await qc.invalidateQueries({ queryKey: ["lead-library", ws, "canonical-v1"] });
      },
      onBlocked: (m) => toast.warning(m),
      onError: (m) => toast.error(m),
    });
  }

  const gate = planLeadDetailAction({ lead, activeWorkspaceId: workspaceId, hasSession: !!session }, "find_decision_makers");
  const run = (kind: LeadDetailActionKind) => {
    const { lead: l, workspaceId: ws, session: s } = depsRef.current;
    void controllerRef.current!.run(planLeadDetailAction({ lead: l, activeWorkspaceId: ws, hasSession: !!s }, kind), kind);
  };
  return {
    run, running,
    disabled: gate.ok !== true || running !== null,
    disabledReason: gate.ok === true ? null : gate.message,
    canVerify: !!workspaceId,
    researchLabel: researchActionLabel(lead.canonical?.research.status),
    peopleLabel: decisionMakerActionLabel(!!lead.selectedRecipient),
  };
}

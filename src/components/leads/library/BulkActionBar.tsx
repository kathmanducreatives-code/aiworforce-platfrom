import { X, Download, Archive, Tag, ListPlus, CheckCircle2, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { VerifyLeadsPanel } from "@/components/discovery/VerifyLeadsPanel";
import { VERIFY_MAX_COMPANIES } from "@/lib/leadVerification";
import { downloadCsv, leadsToCsv, type LeadRow } from "@/lib/leadLibrary/types";
import { loadLocalAug, saveLocalAug } from "@/hooks/leadLibrary/useLeadLibrary";
import { toast } from "sonner";
import AskAgent from "@/components/agents/AskAgent";
import { askCompare, COMPARE_MAX } from "@/lib/agentExperience/asks";
import { companyAsk } from "@/lib/leadLibrary/companyRecord";
import { deriveLeadDecisionState } from "@/lib/leadLibrary/leadDecisionState";
import { NameDialog, type NameAsk } from "./NameDialog";
import { useQueryClient } from "@tanstack/react-query";

export function BulkActionBar({
  selectedRows,
  onClear,
  workspaceId,
}: {
  selectedRows: LeadRow[];
  onClear: () => void;
  workspaceId: string;
}) {
  const qc = useQueryClient();
  const [verifyIds, setVerifyIds] = useState<string[] | null>(null);
  const [ask, setAsk] = useState<NameAsk | null>(null);
  if (selectedRows.length === 0) return null;

  const count = `${selectedRows.length} lead${selectedRows.length === 1 ? "" : "s"}`;
  const known = (k: "lists" | "tags") => { const a = loadLocalAug(workspaceId); return [...new Set([...Object.values(a[k]).flat(), ...(k === "lists" ? a.savedViews.filter((v) => !v.filters).map((v) => v.name) : [])])].sort(); };
  const ineligible = selectedRows.filter((r) => !r.strongestSource || !r.selectedRecipient?.verified).length;

  const markContacted = () => {
    const aug = loadLocalAug(workspaceId);
    for (const r of selectedRows) {
      aug.manualEngagement[r.id] = "contacted";
      aug.activity.unshift({
        id: crypto.randomUUID(),
        leadId: r.id,
        at: new Date().toISOString(),
        type: "Engagement marked Contacted",
        detail: "bulk manual",
        owner: null,
        manual: true,
      });
    }
    saveLocalAug(workspaceId, aug);
    qc.invalidateQueries({ queryKey: ["lead-library", workspaceId] });
    toast.success(`Marked ${selectedRows.length} lead${selectedRows.length === 1 ? "" : "s"} as contacted`);
  };

  const archive = () => {
    const aug = loadLocalAug(workspaceId);
    for (const r of selectedRows) {
      aug.activity.unshift({
        id: crypto.randomUUID(), leadId: r.id, at: new Date().toISOString(),
        type: "Archived", detail: "bulk manual", owner: null, manual: true,
      });
    }
    saveLocalAug(workspaceId, aug);
    qc.invalidateQueries({ queryKey: ["lead-library", workspaceId] });
    toast.success("Archive noted in Activity", { description: "It is recorded in this browser. The leads stay in the library." });
  };

  const addTag = (tag: string) => {
    const aug = loadLocalAug(workspaceId);
    for (const r of selectedRows) {
      const cur = new Set(aug.tags[r.id] ?? []);
      cur.add(tag);
      aug.tags[r.id] = Array.from(cur);
    }
    saveLocalAug(workspaceId, aug);
    qc.invalidateQueries({ queryKey: ["lead-library", workspaceId] });
    toast.success(`Tagged ${count} with #${tag}`);
  };

  const addToList = (list: string) => {
    const aug = loadLocalAug(workspaceId);
    for (const r of selectedRows) {
      const cur = new Set(aug.lists[r.id] ?? []);
      cur.add(list);
      aug.lists[r.id] = Array.from(cur);
    }
    saveLocalAug(workspaceId, aug);
    qc.invalidateQueries({ queryKey: ["lead-library", workspaceId] });
    toast.success(`Added ${count} to “${list}”`);
  };

  const exportCsv = () => {
    downloadCsv(`leads-${Date.now()}.csv`, leadsToCsv(selectedRows));
  };

  return (
    <div className="lib-bulk" role="region" aria-label="Selected leads">
      <span><b>{selectedRows.length} selected</b>{ineligible > 0 && <span className="lib-none"> · {ineligible} without a verified buyer</span>}</span>
      <div className="lib-bulk__acts">
        {selectedRows.length > 1 && selectedRows.length <= COMPARE_MAX && <AskAgent agent="orion" label="Ask Orion to compare" ask={() => askCompare(selectedRows.map((r) => companyAsk(r, deriveLeadDecisionState(r))))} />}
        <button type="button" disabled={selectedRows.length > VERIFY_MAX_COMPANIES}
          title={selectedRows.length > VERIFY_MAX_COMPANIES ? `Select at most ${VERIFY_MAX_COMPANIES} companies to verify` : "Plan a verification of the selected companies (nothing is bought until you approve)"}
          onClick={() => setVerifyIds(selectedRows.map((r) => r.id))} data-testid="bulk-verify"><ShieldCheck aria-hidden />Verify</button>
        <button type="button" onClick={() => setAsk({ title: "Add to a list", description: `Adds ${count}. A new name creates a new list, kept in this browser.`, label: "List name", button: "Add to list", suggestions: known("lists"), onDone: addToList })}><ListPlus aria-hidden />Add to list</button>
        <button type="button" onClick={() => setAsk({ title: "Add a tag", description: `Tags ${count}. Tags are kept in this browser.`, label: "Tag", button: "Add tag", suggestions: known("tags"), onDone: addTag })}><Tag aria-hidden />Add tag</button>
        <button type="button" onClick={markContacted}><CheckCircle2 aria-hidden />Mark contacted</button>
        <button type="button" onClick={archive}><Archive aria-hidden />Archive</button>
        <button type="button" onClick={exportCsv}><Download aria-hidden />Export CSV</button>
        <button type="button" aria-label="Clear selection" title="Clear selection" onClick={onClear}><X aria-hidden /></button>
      </div>
      <NameDialog ask={ask} onClose={() => setAsk(null)} />
      <Dialog open={!!verifyIds} onOpenChange={(o) => { if (!o) setVerifyIds(null); }}>
        <DialogContent className="max-w-2xl">
          <DialogHeader><DialogTitle>Verify {verifyIds?.length ?? 0} selected compan{verifyIds?.length === 1 ? "y" : "ies"}</DialogTitle></DialogHeader>
          {verifyIds && <VerifyLeadsPanel selection={{ account_ids: verifyIds }} title="ATLAS verification plan" />}
        </DialogContent>
      </Dialog>
    </div>
  );
}

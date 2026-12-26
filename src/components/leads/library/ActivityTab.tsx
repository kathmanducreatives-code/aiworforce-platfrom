import type { LeadRow } from "@/lib/leadLibrary/types";
import { formatDistanceToNowStrict } from "date-fns";
import { loadLocalAug } from "@/hooks/leadLibrary/useLeadLibrary";
import { History } from "lucide-react";
import DepartmentEmptyState from "@/components/layout/department/DepartmentEmptyState";

export function ActivityTab({ rows, workspaceId, onOpenLead }: { rows: LeadRow[]; workspaceId: string; onOpenLead: (id: string) => void }) {
  const aug = loadLocalAug(workspaceId);
  const byId = new Map(rows.map((r) => [r.id, r]));

  const events: Array<{
    id: string;
    at: string;
    type: string;
    leadId: string;
    manual: boolean;
    owner?: string | null;
  }> = [];

  for (const r of rows) {
    if (r.createdAt) events.push({ id: `${r.id}-created`, at: r.createdAt, type: "Added to the library", leadId: r.id, manual: false });
    if (r.opener?.generatedAt) events.push({ id: `${r.id}-op`, at: r.opener.generatedAt, type: "Personalized opener generated", leadId: r.id, manual: false });
  }
  for (const a of aug.activity) {
    if (byId.has(a.leadId)) events.push({ id: a.id, at: a.at, type: a.type, leadId: a.leadId, manual: true, owner: a.owner });
  }

  events.sort((a, b) => b.at.localeCompare(a.at));

  if (events.length === 0) return <DepartmentEmptyState className="py-16" icon={History} title="No activity yet" description="Discoveries, drafts and the statuses you set appear here." />;

  return (
    <>
      <ul className="lib-rows">
        {events.slice(0, 300).map((e) => (
          <li key={e.id}>
            <button type="button" onClick={() => onOpenLead(e.leadId)} className="lib-line">
              <span className="lib-line__t">{byId.get(e.leadId)?.name}<small>{e.type}{e.manual && " · set by hand"}</small></span>
              <span title={new Date(e.at).toLocaleString()}>{formatDistanceToNowStrict(new Date(e.at))} ago</span>
            </button>
          </li>
        ))}
      </ul>
      {events.length > 300 && <p className="lib-note">Showing the latest 300 of {events.length}.</p>}
    </>
  );
}

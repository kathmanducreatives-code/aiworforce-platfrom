import { Search } from "lucide-react";
import { formatDistanceToNowStrict } from "date-fns";
import DepartmentEmptyState from "@/components/layout/department/DepartmentEmptyState";
import type { LeadRow } from "@/lib/leadLibrary/types";
import { runKeyOf, sourceName } from "@/lib/leadLibrary/companyRecord";

export function SearchRunsTab({ rows, onOpenRun }: { rows: LeadRow[]; onOpenRun: (key: string) => void }) {
  const groups = new Map<string, LeadRow[]>();
  for (const r of rows) { const k = runKeyOf(r); if (k) groups.set(k, [...(groups.get(k) ?? []), r]); }
  const list = [...groups].map(([key, leads]) => ({ key, leads, at: leads.map((l) => l.createdAt).sort().at(-1) ?? "", src: leads[0].strongestSource! })).sort((a, b) => b.at.localeCompare(a.at));
  if (list.length === 0) return <DepartmentEmptyState className="py-16" icon={Search} title="No search runs recorded" description="A run appears here once Atlas or a workflow finds new accounts." />;
  return (
    <ul className="lib-rows">
      {list.map(({ key, leads, at, src }) => (
        <li key={key}>
          <button type="button" className="lib-line" onClick={() => onOpenRun(key)}>
            <span className="lib-line__t">{src.searchQuery ?? sourceName(src.discoveryMethod) ?? "Source not recorded"}<small>{[src.searchQuery ? sourceName(src.discoveryMethod) : "The search text was not recorded", at && `latest ${formatDistanceToNowStrict(new Date(at))} ago`].filter(Boolean).join(" · ")}</small></span>
            <span>{leads.length} found</span><span>{leads.filter((l) => l.accountStatus === "qualified").length} qualified</span><span>{leads.filter((l) => l.selectedRecipient?.verified).length} with a verified buyer</span><span>{leads.filter((l) => l.opener?.status === "draft_ready").length} with a draft</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

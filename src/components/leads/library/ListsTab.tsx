import { FolderPlus } from "lucide-react";
import DepartmentEmptyState from "@/components/layout/department/DepartmentEmptyState";
import type { LeadRow } from "@/lib/leadLibrary/types";

export function ListsTab({ rows, empty, onOpenList }: { rows: LeadRow[]; /** Lists that were created but hold no lead yet. */ empty: string[]; onOpenList: (list: string) => void }) {
  const lists = new Map<string, LeadRow[]>(empty.map((n) => [n, []]));
  for (const r of rows) for (const l of r.lists) lists.set(l, [...(lists.get(l) ?? []), r]);
  if (lists.size === 0) return <DepartmentEmptyState className="py-16" icon={FolderPlus} title="No lists yet" description="Select leads under All leads and choose Add to list, or create an empty list first." />;
  return (
    <>
      <ul className="lib-rows">
        {[...lists].map(([name, ls]) => (
          <li key={name}>
            {ls.length === 0 ? <div className="lib-line"><span className="lib-line__t">{name}</span><span>No leads yet</span></div> : (
              <button type="button" className="lib-line" onClick={() => onOpenList(name)}>
                <span className="lib-line__t">{name}</span>
                <span>{ls.length} lead{ls.length === 1 ? "" : "s"}</span><span>{ls.filter((l) => l.selectedRecipient?.verified).length} with a verified buyer</span><span>{ls.filter((l) => l.opener?.status === "draft_ready").length} with a draft</span>
              </button>
            )}
          </li>
        ))}
      </ul>
      <p className="lib-note">Lists are kept in this browser. Other people in the workspace do not see them.</p>
    </>
  );
}

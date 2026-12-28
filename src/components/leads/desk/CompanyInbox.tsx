// The library as a compact list beside the open company. One button per company; the open one is marked.
import type { LeadRow } from "@/lib/leadLibrary/types";
import type { LeadDecisionState } from "@/lib/leadLibrary/leadDecisionState";
import { companyLine, fitShortLabel, fitToneClass } from "@/lib/leadLibrary/labels";
import { decisionStatus } from "@/lib/leadLibrary/companyRecord";
import { StatusPill } from "../library/StatusPill";

interface Props { rows: LeadRow[]; states: Map<string, LeadDecisionState>; selectedId: string; onOpen: (id: string) => void }
export default function CompanyInbox({ rows, states, selectedId, onOpen }: Props) {
  return (
    <ul className="rd-list" aria-label="Leads">
      {rows.map((r) => {
        const d = decisionStatus(r, states.get(r.id)!);
        return (
          <li key={r.id}>
            <button type="button" className="rd-item" data-lead-id={r.id} data-selected={r.id === selectedId} aria-current={r.id === selectedId || undefined} title={r.name} onClick={() => onOpen(r.id)}>
              <span className="rd-item__top"><b>{r.name}</b><span className={fitToneClass(r.fitScore).trim()} aria-label={r.fitScore == null ? "Fit unknown" : `Fit ${r.fitScore}, ${fitShortLabel(r.fitScore)}`}>{r.fitScore ?? "—"}</span></span>
              <span className="rd-item__status">{companyLine(r)}</span>
              <span className="rd-item__meta"><StatusPill label={d.label} tone={d.tone} /></span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

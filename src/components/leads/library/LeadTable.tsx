// The accounts, one row each. Columns give way by priority as the space narrows (library.css): updated, then timing,
// then buyer. Account, fit, decision and next action always stay; the rest is one click away in the company's desk.
import { ArrowRight } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import type { LeadRow } from "@/lib/leadLibrary/types";
import type { LeadDecisionState } from "@/lib/leadLibrary/leadDecisionState";
import { companyLine, fitShortLabel, fitToneClass, relativeTime } from "@/lib/leadLibrary/labels";
import { bestPerson, decisionStatus, nextStep, personStatus, timingEvidence, type DeskTab } from "@/lib/leadLibrary/companyRecord";
import { StatusPill } from "./StatusPill";

export interface LeadListProps {
  rows: LeadRow[]; states: Map<string, LeadDecisionState>; selected: Set<string>;
  onToggle: (id: string) => void; onToggleAll: (all: boolean) => void; onOpen: (id: string, tab?: DeskTab) => void;
}
const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
export function LeadTable({ rows, states, selected, onToggle, onToggleAll, onOpen }: LeadListProps) {
  const on = rows.filter((r) => selected.has(r.id)).length;
  return (
    <div className="lib-tablebox">
      <table className="lib-table">
        <thead>
          <tr>
            <th className="lib-c-chk"><Checkbox aria-label="Select every lead on this page" checked={on === rows.length ? true : on ? "indeterminate" : false} onCheckedChange={(v) => onToggleAll(!!v)} /></th>
            <th>Account</th><th className="lib-c-fit">Fit</th><th className="lib-c-time">Timing evidence</th><th className="lib-c-buyer">Recommended buyer</th><th className="lib-c-dec">Decision</th><th className="lib-c-next">Next action</th><th className="lib-c-upd">Updated</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const s = states.get(r.id)!, d = decisionStatus(r, s), next = nextStep(r, s), t = timingEvidence(r), p = bestPerson(r), who = p && personStatus(p), at = r.lastActivity?.at ?? r.updatedAt;
            return (
              <tr key={r.id} data-lead-id={r.id} data-checked={selected.has(r.id)} onClick={() => onOpen(r.id)}>
                <td className="lib-c-chk" onClick={(e) => e.stopPropagation()}><Checkbox aria-label={`Select ${r.name}`} checked={selected.has(r.id)} onCheckedChange={() => onToggle(r.id)} /></td>
                <td>
                  <div className="lib-acct">
                    <span className="lib-mark" aria-hidden>{r.name.slice(0, 1).toUpperCase()}</span>
                    <div className="min-w-0"><button type="button" className="lib-name" title={r.name} onClick={(e) => { e.stopPropagation(); onOpen(r.id); }}>{r.name}</button><span className="lib-sub">{companyLine(r)}</span></div>
                  </div>
                </td>
                <td className="lib-c-fit"><span className="lib-fit">{r.fitScore ?? "—"}</span><span className={`lib-sub${fitToneClass(r.fitScore)}`}>{fitShortLabel(r.fitScore)}</span></td>
                <td className="lib-c-time">{t[0] ? <span className="lib-two" title={t[0].text}>{t[0].date && <span className="lib-none">{day(t[0].date)} · </span>}{t[0].text}{t.length > 1 && <span className="lib-none"> · {t.length - 1} more</span>}</span> : <span className="lib-none">None recorded</span>}</td>
                <td className="lib-c-buyer">{p && who ? <><span className="lib-main" title={p.name ?? undefined}>{p.name ?? "Name not recorded"}</span><span className="lib-sub" title={p.title ?? undefined}>{who.tone === "positive" ? p.title ?? "Title not recorded" : <><span className={`lib-t-${who.tone}`}>{who.label}</span>{p.title && ` · ${p.title}`}</>}</span></> : <span className="lib-none">No buyer yet</span>}</td>
                <td className="lib-c-dec"><StatusPill label={d.label} tone={d.tone} title={d.note ?? undefined} />{d.note && <span className="lib-sub">{d.note.charAt(0).toUpperCase() + d.note.slice(1)}</span>}</td>
                <td className="lib-c-next">{next.kind === "none" ? <span className="lib-none">{next.label}</span> : <button type="button" className="lib-next" title={next.why} aria-label={`${next.label}: ${r.name}`} onClick={(e) => { e.stopPropagation(); onOpen(r.id, next.tab); }}>{next.label}<ArrowRight aria-hidden /></button>}</td>
                <td className="lib-c-upd" title={at ? new Date(at).toLocaleString() : undefined}>{relativeTime(at)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Phones: the same facts as rows to tap. */
export function LeadCards({ rows, states, selected, onToggle, onOpen }: LeadListProps) {
  return (
    <ul className="lib-cards" aria-label="Leads">
      {rows.map((r) => {
        const s = states.get(r.id)!, d = decisionStatus(r, s), t = timingEvidence(r)[0], p = bestPerson(r), who = p && personStatus(p);
        return (
          <li key={r.id} data-lead-id={r.id}>
            <div className="lib-cards__chk"><Checkbox aria-label={`Select ${r.name}`} checked={selected.has(r.id)} onCheckedChange={() => onToggle(r.id)} /></div>
            <button type="button" className="lib-row lib-name-row" onClick={() => onOpen(r.id)}>
              <span className="lib-row__top"><b>{r.name}</b><span className={`lib-fit${fitToneClass(r.fitScore)}`} aria-label={r.fitScore == null ? "Fit unknown" : `Fit ${r.fitScore} of 100, ${fitShortLabel(r.fitScore)}`}>{r.fitScore ?? "—"}</span></span>
              <span className="lib-row__meta">{companyLine(r)}</span>
              {t && <span className="lib-row__meta">{t.text}{t.date && ` · ${day(t.date)}`}</span>}
              <span className="lib-row__meta">{p && who ? <>{p.name}{p.title && `, ${p.title}`} · <span className={`lib-t-${who.tone}`}>{who.label}</span></> : "No buyer yet"}</span>
              <span className="lib-row__foot"><StatusPill label={d.label} tone={d.tone} /><span>{nextStep(r, s).label}</span></span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

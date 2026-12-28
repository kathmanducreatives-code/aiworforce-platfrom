// The pipeline in one row: eight stages with their full names, each one a filter. Counts and rows come from the
// same rule (matchesCounter). A count that is not known is a dash, never a zero.
import type { CounterKey, LeadDecisionState } from "@/lib/leadLibrary/leadDecisionState";
import { countByKey } from "@/lib/leadLibrary/leadDecisionState";
import { METRICS } from "./FilterBar";

export function MetricStrip({ states, active, onSelect }: { states: LeadDecisionState[] | null; active: CounterKey; onSelect: (k: CounterKey) => void }) {
  return (
    <div className="lib-stages max-sm:overflow-x-auto" role="group" aria-label="Pipeline stages">
      {METRICS.map((m) => {
        const n = states ? countByKey(states, m.key) : null;
        return (
          <button key={m.key} type="button" className="lib-stage" title={m.help} aria-pressed={active === m.key} data-zero={n === 0} onClick={() => onSelect(m.key)}>
            <b>{n ?? "—"}</b>{m.label}
          </button>
        );
      })}
    </div>
  );
}

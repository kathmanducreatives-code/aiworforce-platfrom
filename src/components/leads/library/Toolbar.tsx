// One toolbar: search, filters, sort and saved views, then a line saying exactly what is applied.
import { useMemo } from "react";
import { ArrowDownUp, Bookmark, Check, ListFilter, Search, Trash2, X } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import type { LeadRow } from "@/lib/leadLibrary/types";
import type { SortKey } from "@/lib/leadLibrary/leadDecisionState";
import { activeCount, filterFields, metricLabel, type Filters, type MetricKey, type SavedView } from "./FilterBar";

const SORT_OPTS: { id: SortKey; label: string }[] = [
  { id: "recommended", label: "Recommended" }, { id: "outreach", label: "Outreach order" }, { id: "latest_signal", label: "Latest signal" }, { id: "updated", label: "Recently updated" },
];

interface Props {
  rows: LeadRow[]; filters: Filters; onFilters: (f: Filters) => void; sort: SortKey; onSort: (s: SortKey) => void;
  metric: MetricKey; onMetric: (m: MetricKey) => void; onReset: () => void;
  views: SavedView[]; onView: (v: SavedView) => void; onSaveView: () => void; onDeleteView: (v: SavedView) => void;
  /** Beside an open company: search and filters only. */
  compact?: boolean;
}

export function Toolbar({ rows, filters, onFilters, sort, onSort, metric, onMetric, onReset, views, onView, onSaveView, onDeleteView, compact = false }: Props) {
  const fields = useMemo(() => filterFields(rows), [rows]);
  const n = activeCount(filters);
  const set = (k: keyof Filters, v: string) => onFilters({ ...filters, [k]: v } as Filters);
  const applied = fields.filter((f) => filters[f.key] !== "any");
  const any = n > 0 || !!filters.q || metric !== "all";

  return (
    <>
      <div className="rd-toolbar">
        <div className="rd-search">
          <Search aria-hidden />
          <input className="rd-input" value={filters.q} onChange={(e) => set("q", e.target.value)} placeholder="Search companies, people, sources…" aria-label="Search leads" />
        </div>
        <Popover>
          <PopoverTrigger asChild><button type="button" className="rd-chipbtn" data-active={n > 0}><ListFilter aria-hidden /> Filters{n > 0 && ` · ${n}`}</button></PopoverTrigger>
          <PopoverContent align="start" className="lib-filters">
            <div className="lib-filters__grid">
              {fields.map((f) => (
                <label key={f.key}>{f.label}
                  <select className="lib-select" value={filters[f.key]} disabled={f.options.length === 0} onChange={(e) => set(f.key, e.target.value)}>
                    <option value="any">{f.options.length ? "Any" : "None recorded"}</option>
                    {f.options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                </label>
              ))}
            </div>
          </PopoverContent>
        </Popover>
        {!compact && (
          <div className="lib-tools">
            <DropdownMenu>
              <DropdownMenuTrigger asChild><button type="button" className="rd-chipbtn" aria-label={`Sort: ${SORT_OPTS.find((o) => o.id === sort)!.label}`}><ArrowDownUp aria-hidden /> {SORT_OPTS.find((o) => o.id === sort)!.label}</button></DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {SORT_OPTS.map((o) => <DropdownMenuItem key={o.id} onSelect={() => onSort(o.id)}>{o.label}{o.id === sort && <Check className="ml-auto h-3.5 w-3.5" aria-label="chosen" />}</DropdownMenuItem>)}
              </DropdownMenuContent>
            </DropdownMenu>
            <DropdownMenu>
              <DropdownMenuTrigger asChild><button type="button" className="rd-chipbtn"><Bookmark aria-hidden /> Views</button></DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-[220px]">
                <DropdownMenuItem onSelect={onSaveView}>Save this view…</DropdownMenuItem>
                <DropdownMenuSeparator />
                {views.length === 0 ? <DropdownMenuLabel className="text-[13px] font-normal text-[var(--ag-fg-3)]">No saved views yet</DropdownMenuLabel>
                  : views.map((v) => <DropdownMenuItem key={v.id} onSelect={() => onView(v)}>{v.name}</DropdownMenuItem>)}
                {views.length > 0 && <><DropdownMenuSeparator />{views.map((v) => <DropdownMenuItem key={v.id} onSelect={() => onDeleteView(v)} className="text-[var(--ag-fg-3)]"><Trash2 className="mr-2 h-3.5 w-3.5" aria-hidden />Delete “{v.name}”</DropdownMenuItem>)}</>}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        )}
      </div>
      {any && (
        <div className="lib-active" role="group" aria-label="Applied filters">
          {metric !== "all" && <button type="button" className="lib-chip" onClick={() => onMetric("all")} aria-label={`Remove stage filter ${metricLabel(metric)}`}><span><i>Pipeline</i> {metricLabel(metric)}</span><X aria-hidden /></button>}
          {applied.map((f) => { const l = f.options.find(([v]) => v === filters[f.key])?.[1] ?? filters[f.key]; return <button key={f.key} type="button" className="lib-chip" onClick={() => set(f.key, "any")} aria-label={`Remove filter ${f.label}: ${l}`}><span title={l}><i>{f.label}</i> {l}</span><X aria-hidden /></button>; })}
          {filters.q && <button type="button" className="lib-chip" onClick={() => set("q", "")} aria-label="Clear the search"><span><i>Search</i> {filters.q}</span><X aria-hidden /></button>}
          <button type="button" className="rd-reset" onClick={onReset}>Clear all</button>
        </div>
      )}
    </>
  );
}

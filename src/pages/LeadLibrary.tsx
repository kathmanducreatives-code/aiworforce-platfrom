// THE LEAD LIBRARY: Atlas's companies as one table, and each company as a desk beside it.
//
// The table, its filters and the open company are the page's state, so switching companies keeps the place, the
// tab being compared and everything that was filtered. Opening a company only reads what is already loaded.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Building2, SearchX } from "lucide-react";
import { toast } from "sonner";
import "@/components/signals/radar/radar.css";
import "@/components/signals/dossier/dossier.css";
import "@/components/leads/library/library.css";

import { useLeadLibrary, loadLocalAug, saveLocalAug } from "@/hooks/leadLibrary/useLeadLibrary";
import { useWorkspace } from "@/contexts/WorkspaceContext";
import { useIsMobile } from "@/hooks/use-mobile";
import { useDepartmentAgentStatus, useDepartmentAgentBlockReason } from "@/hooks/useDepartmentAgentStatus";
import { PUBLIC_AGENTS } from "@/config/agentRegistry";
import DepartmentTabs from "@/components/layout/department/DepartmentTabs";
import DepartmentEmptyState from "@/components/layout/department/DepartmentEmptyState";
import IntelligenceDesk from "@/components/signals/dossier/IntelligenceDesk";
import DossierPanel from "@/components/signals/dossier/DossierPanel";
import { DESK_MIN_WIDTH, useDockable } from "@/components/signals/radar/DockPanel";
import CompanyInbox from "@/components/leads/desk/CompanyInbox";
import CompanyIntelPanel from "@/components/leads/desk/CompanyIntelPanel";
import { MetricStrip } from "@/components/leads/library/MetricStrip";
import { applyFilters, EMPTY_FILTERS, readSavedView, runName, TABS, type Filters, type MetricKey, type SavedView, type TabId } from "@/components/leads/library/FilterBar";
import { LeadCards, LeadTable } from "@/components/leads/library/LeadTable";
import { BulkActionBar } from "@/components/leads/library/BulkActionBar";
import { ListsTab } from "@/components/leads/library/ListsTab";
import { SearchRunsTab } from "@/components/leads/library/SearchRunsTab";
import { ActivityTab } from "@/components/leads/library/ActivityTab";
import { LibraryActions, LibraryHeader } from "@/components/leads/library/LibraryHeader";
import { Toolbar } from "@/components/leads/library/Toolbar";
import { Pagination } from "@/components/leads/library/Pagination";
import { NameDialog, type NameAsk } from "@/components/leads/library/NameDialog";
import AskAgent from "@/components/agents/AskAgent";
import { askStarter } from "@/lib/agentExperience/asks";
import { useCompanyBrain } from "@/hooks/useCompanyBrain";
import { normalizeCompanyBrain } from "@/lib/normalizeCompanyBrain";
import { downloadCsv, leadsToCsv } from "@/lib/leadLibrary/types";
import { deriveLeadDecisionState, matchesCounter, sortRows, type SortKey } from "@/lib/leadLibrary/leadDecisionState";
import type { DeskTab } from "@/lib/leadLibrary/companyRecord";

const count = (n: number) => `${n} lead${n === 1 ? "" : "s"}`;

export default function LeadLibrary() {
  const { workspaceId } = useWorkspace();
  const { data, isLoading, isFetching, error, refetch } = useLeadLibrary();
  const { data: brainRow } = useCompanyBrain();
  const rows = useMemo(() => data ?? [], [data]);
  const unknown = isLoading || (!!error && rows.length === 0);
  const [params, setParams] = useSearchParams();
  const setParam = (patch: Record<string, string | null>) => setParams((now) => {
    const n = new URLSearchParams(now);
    for (const [k, v] of Object.entries(patch)) if (v === null) n.delete(k); else n.set(k, v);
    return n;
  }, { replace: true });

  const tab = TABS.find((t) => t.id === params.get("tab"))?.id ?? "all";
  const openId = params.get("lead");
  const [metric, setMetric] = useState<MetricKey>("all");
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [sort, setSort] = useState<SortKey>("recommended");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [ask, setAsk] = useState<NameAsk | null>(null);
  const [deskTab, setDeskTab] = useState<DeskTab>("overview");
  const [expanded, setExpanded] = useState(false);
  // Companies with a verification or a search under way stay mounted while others are read.
  const [held, setHeld] = useState<string[]>([]);
  const hold = useCallback((id: string, on: boolean) => setHeld((h) => (h.includes(id) === on ? h : on ? [...h, id] : h.filter((x) => x !== id))), []);
  const mobile = useIsMobile();
  const wide = useDockable(DESK_MIN_WIDTH);

  // One decision per row, shared by the pipeline, filters, table and desk, so they can never disagree.
  const states = useMemo(() => new Map(rows.map((r) => [r.id, deriveLeadDecisionState(r)])), [rows]);
  const sorted = useMemo(() => sortRows(applyFilters(rows.filter((r) => matchesCounter(states.get(r.id)!, metric)), filters), states, sort), [rows, states, metric, filters, sort]);
  useEffect(() => { setPage(1); }, [filters, metric, pageSize, sort]);
  const pages = Math.max(1, Math.ceil(sorted.length / pageSize)), at = Math.min(page, pages);
  const pageRows = sorted.slice((at - 1) * pageSize, at * pageSize);
  const selectedRows = useMemo(() => rows.filter((r) => selected.has(r.id)), [rows, selected]);

  // ── lists and saved views: kept in this browser ──
  const [augVersion, bump] = useState(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const aug = useMemo(() => (workspaceId ? loadLocalAug(workspaceId) : null), [workspaceId, augVersion, data]);
  const views: SavedView[] = (aug?.savedViews ?? []).filter((v) => !!v.filters).map(readSavedView);
  // A list with no leads yet is kept as a named entry without filters.
  const emptyLists = (aug?.savedViews ?? []).filter((v) => !v.filters).map((v) => v.name);
  const writeViews = (fn: (v: ReturnType<typeof loadLocalAug>["savedViews"]) => ReturnType<typeof loadLocalAug>["savedViews"]) => {
    if (!workspaceId) return;
    const a = loadLocalAug(workspaceId); a.savedViews = fn(a.savedViews); saveLocalAug(workspaceId, a); bump((n) => n + 1);
  };
  const createList = () => setAsk({ title: "Create a list", description: "Lists are kept in this browser. Add leads to it by selecting them.", label: "List name", button: "Create list", onDone: (name) => {
    writeViews((v) => (v.some((x) => !x.filters && x.name === name) ? v : [...v, { id: crypto.randomUUID(), name, filters: null }])); closeLead(); setParam({ tab: "lists", lead: null }); toast.success(`List “${name}” created`);
  } });
  const saveView = () => setAsk({ title: "Save this view", description: "Keeps the current search, filters, stage and sort, in this browser.", label: "View name", button: "Save view", onDone: (name) => { writeViews((v) => [...v, { id: crypto.randomUUID(), name, filters: { ...filters, metric, sort } }]); toast.success(`View “${name}” saved`); } });
  const exportAll = () => { if (!sorted.length) { toast.info("Nothing to export", { description: "No leads match this view." }); return; } downloadCsv(`lead-library-${Date.now()}.csv`, leadsToCsv(sorted)); toast.success(`Exported ${count(sorted.length)}`); };
  const actionProps = {
    onAddLead: () => toast.info("Adding a lead by hand is not available yet", { description: "Nothing was changed." }),
    onImport: () => toast.info("CSV import is not available yet", { description: "Nothing was changed." }),
    onExport: exportAll, onCreateList: createList,
  };
  const reset = () => { setFilters(EMPTY_FILTERS); setMetric("all"); };

  // ── the open company. Closing returns to the same place in the table, on the same row. ──
  const root = useRef<HTMLDivElement>(null);
  const place = useRef(0);
  const refocus = useRef<{ id: string } | { step: "Next" | "Previous" } | null>(null);
  const scroller = () => {
    let el: Element | null = root.current;
    while (el && !(el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY))) el = el.parentElement;
    return el ?? document.scrollingElement!;
  };
  const lead = openId ? rows.find((r) => r.id === openId) ?? null : null;
  const lastOpen = useRef<string | null>(null);
  const open = (id: string, t?: DeskTab) => {
    lastOpen.current = id;
    if (!lead) place.current = scroller().scrollTop;
    if (t) setDeskTab(t);
    const i = sorted.findIndex((r) => r.id === id);
    if (i >= 0) setPage(Math.floor(i / pageSize) + 1);
    setParam({ lead: id, tab: null });
  };
  const closeLead = () => { if (lead) refocus.current = { id: lead.id }; setExpanded(false); setDeskTab("overview"); setHeld([]); };
  const close = () => { closeLead(); setParam({ lead: null }); };
  const setTab = (t: TabId) => { closeLead(); refocus.current = null; setParam({ tab: t === "all" ? null : t, lead: null }); };
  const deskOpen = wide && !!lead;
  const wasOpen = useRef(false);
  useLayoutEffect(() => {
    if (deskOpen !== wasOpen.current) { wasOpen.current = deskOpen; scroller().scrollTo({ top: deskOpen ? 0 : place.current, behavior: "instant" }); }
    const f = refocus.current; refocus.current = null;
    if (!f) return;
    const q = "id" in f ? `[data-lead-id="${CSS.escape(f.id)}"] :is(.lib-name, .lib-row, .rd-item)` : `.sd:not([hidden]) [aria-label="${f.step} company"]`;
    (root.current?.querySelector<HTMLElement>(q) ?? document.querySelector<HTMLElement>(q))?.focus({ preventScroll: true });
  }, [deskOpen, openId]);

  const pos = lead ? sorted.findIndex((r) => r.id === lead.id) : -1;
  const step = (to: number, dir: "Next" | "Previous") => (sorted[to] && sorted[to].id !== lead?.id ? () => { refocus.current = { step: dir }; open(sorted[to].id); } : undefined);
  const nav = { position: pos < 0 ? null : pos + 1, total: sorted.length, onPrev: pos > 0 ? step(pos - 1, "Previous") : undefined, onNext: step(pos + 1, "Next") };
  const report = lead ? rows.filter((r) => r.id === lead.id || held.includes(r.id)).map((r) => (
    <CompanyIntelPanel key={r.id} lead={r} state={states.get(r.id)!} active={r.id === lead.id} tab={deskTab} onTab={setDeskTab} nav={nav} onHold={hold} canAsk={wide || held.length === 0}
      expanded={wide && expanded} onToggleExpand={wide ? () => setExpanded((x) => !x) : undefined} onClose={close} back={wide ? undefined : "Back to leads"} onRefresh={() => void refetch()} refreshing={isFetching} />
  )) : null;

  // Atlas's live state — the same source as his dashboard card.
  const atlasStatus = useDepartmentAgentStatus(workspaceId, "atlas");
  const atlasBlockReason = useDepartmentAgentBlockReason(workspaceId, "atlas");
  const atlas = PUBLIC_AGENTS.atlas;

  const tabs = <DepartmentTabs label="Library views" tabs={TABS} active={tab} onChange={setTab} />;
  const list = { rows: pageRows, states, selected, onOpen: open,
    onToggle: (id: string) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; }),
    onToggleAll: (all: boolean) => setSelected((s) => { const n = new Set(s); for (const r of pageRows) if (all) n.add(r.id); else n.delete(r.id); return n; }) };
  const toolbar = (compact: boolean) => (
    <Toolbar compact={compact} rows={rows} filters={filters} onFilters={setFilters} sort={sort} onSort={setSort} metric={metric} onMetric={setMetric} onReset={reset} views={views}
      onView={(v) => { setFilters(v.filters); setMetric(v.metric); setSort(v.sort); }} onSaveView={saveView} onDeleteView={(v) => { writeViews((xs) => xs.filter((x) => x.id !== v.id)); toast.success(`View “${v.name}” deleted`); }} />
  );
  const failed = !!error && (
    <div className="rd-notice rd-notice--neg mt-4" role="alert"><span>{rows.length ? "The library could not be refreshed. These are the last leads that loaded." : "Your leads did not load. Nothing has been lost."} <button type="button" className="underline underline-offset-2" onClick={() => void refetch()}>Try again</button></span></div>
  );
  const none = (
    <DepartmentEmptyState className="px-6 py-16" icon={rows.length ? SearchX : Building2} title={rows.length ? "No leads match this view" : "No leads yet"}
      description={rows.length ? "Clear the filters to see the whole library." : "Atlas finds companies that fit your customer profile. You see the plan and its cost first, and they appear here once they are saved."}
      actions={rows.length > 0 ? <button type="button" onClick={reset} className="ag-btn ag-btn-secondary h-[34px] rounded-lg px-3 text-[13px]">Clear filters</button>
        : <AskAgent agent="atlas" label="Ask Atlas to find companies" ask={() => askStarter("atlas", "find", brainRow?.profile ? normalizeCompanyBrain(brainRow.profile) : null)} />} />
  );
  const paging = (compact: boolean) => <Pagination page={at} pageSize={pageSize} total={sorted.length} onPage={setPage} onPageSize={setPageSize} compact={compact} />;

  return (
    <div ref={root} className="rd lib">
      {deskOpen && lead ? (
        <IntelligenceDesk selectedId={lead.id} expanded={expanded} onExpanded={setExpanded} onClose={close} listLabel="Lead list" reportLabel="Company intelligence" itemAttr="data-lead-id" testId="company-panel"
          bar={<><h1>Lead Library</h1>{tabs}<div className="ws-actions"><LibraryActions {...actionProps} /></div></>}
          inbox={<>{toolbar(true)}{failed}{sorted.length ? <><CompanyInbox rows={pageRows} states={states} selectedId={lead.id} onOpen={open} />{sorted.length > pageSize && paging(true)}</> : none}</>}>
          {report}
        </IntelligenceDesk>
      ) : (
        <div className="ws-page">
          <LibraryHeader {...actionProps} agent={{ name: atlas.name, role: atlas.title, image: atlas.avatar, status: atlasStatus, note: atlasBlockReason }} />
          <MetricStrip states={unknown ? null : [...states.values()]} active={metric} onSelect={(m) => { setMetric(m); if (tab !== "all") setTab("all"); }} />
          {tabs}
          <div role="tabpanel">
            {tab === "all" && toolbar(false)}
            {failed}
            {isLoading ? <div className="mt-4 grid gap-2" aria-busy="true" aria-label="Loading leads">{Array.from({ length: 7 }, (_, i) => <div key={i} className="rd-skel !h-[46px] !rounded-lg" />)}</div>
              : unknown ? null
              : tab === "all" ? (sorted.length === 0 ? none : <>{mobile ? <LeadCards {...list} /> : <LeadTable {...list} />}{paging(false)}</>)
              : tab === "lists" ? <ListsTab rows={rows} empty={emptyLists} onOpenList={(name) => { setMetric("all"); setFilters({ ...EMPTY_FILTERS, list: name }); setTab("all"); }} />
              : tab === "runs" ? <SearchRunsTab rows={rows} onOpenRun={(key) => { setMetric("all"); setFilters({ ...EMPTY_FILTERS, run: key }); setTab("all"); toast.info(`Showing leads from ${runName(rows, key)}`); }} />
              : workspaceId && <ActivityTab rows={rows} workspaceId={workspaceId} onOpenLead={(id) => open(id, "activity")} />}
          </div>
          {workspaceId && selectedRows.length > 0 && tab === "all" && <BulkActionBar workspaceId={workspaceId} selectedRows={selectedRows} onClear={() => setSelected(new Set())} />}
        </div>
      )}
      {!wide && <DossierPanel keep={held.length > 0} open={!!lead} onClose={close} onReturnFocus={() => { const id = lastOpen.current; if (id) root.current?.querySelector<HTMLElement>(`[data-lead-id="${CSS.escape(id)}"] :is(.lib-name, .lib-row)`)?.focus({ preventScroll: true }); }} title={lead ? `${lead.name}: company intelligence` : "Company intelligence"} description="Assessment, qualification, people, evidence and activity for one company" testId="company-panel">{report}</DossierPanel>}
      <NameDialog ask={ask} onClose={() => setAsk(null)} />
    </div>
  );
}

import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Award, Building2, Clock, DollarSign, Eye, RefreshCw } from "lucide-react";

import PageHeader from "@/components/shared/PageHeader";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { supabase } from "@/integrations/supabase/client";
import {
  clientAverages, clientTotals, fastestToFill, formatDays, formatMoney, topByPlacements,
  type ClientMetric,
} from "@/lib/clientMetricsModel";

/** A label from the client's own record only — never a claim about data we do not have. */
function performanceOf(c: ClientMetric): { label: string; strong: boolean } {
  if (c.placements === 0) return { label: "New", strong: false };
  if (c.placements >= 10 && c.avgTimeToFill !== null && c.avgTimeToFill <= 21) return { label: "Excellent", strong: true };
  if (c.placements >= 8) return { label: "Good", strong: true };
  return { label: "Developing", strong: false };
}

function Kpi({ icon: Icon, label, value, unit, note }: { icon: typeof Award; label: string; value: string; unit?: string; note: string }) {
  return (
    <div className="ag-glass rounded-2xl p-5">
      <div className="flex items-center gap-2 text-[12px] font-medium text-muted-foreground">
        <span className="rounded-lg bg-[var(--ag-primary)]/10 p-1.5"><Icon className="h-3.5 w-3.5 text-[var(--ag-primary)]" aria-hidden /></span>
        {label}
      </div>
      <div className="mt-3 flex items-baseline gap-1.5">
        <span className="text-[28px] font-semibold leading-none tabular-nums text-foreground">{value}</span>
        {unit && value !== "—" && <span className="text-[13px] text-muted-foreground">{unit}</span>}
      </div>
      <p className="mt-2 text-[12.5px] text-muted-foreground">{note}</p>
    </div>
  );
}

const ClientMetrics = () => {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [clients, setClients] = useState<ClientMetric[]>([]);

  const fetchClientMetrics = useCallback(async () => {
    setLoading(true);
    setFailed(false);
    try {
      const { data: clientsData, error: clientsError } = await supabase
        .from("clients")
        .select("*")
        .order("created_at", { ascending: false });
      if (clientsError) throw clientsError;

      const rows = await Promise.all(
        (clientsData ?? []).map(async (client) => {
          const { data: placementsData, error: placementsError } = await supabase
            .from("client_placements")
            .select("time_to_fill_days, cost_per_hire")
            .eq("client_id", client.id);
          if (placementsError) throw placementsError;

          const { count: activeCount, error: activeError } = await supabase
            .from("client_active_positions")
            .select("*", { count: "estimated", head: true })
            .eq("client_id", client.id)
            .eq("status", "open");
          if (activeError) throw activeError;

          return {
            id: client.id,
            clientName: client.client_name,
            placements: placementsData?.length ?? 0,
            ...clientAverages(placementsData ?? []),
            activePositions: activeCount ?? 0,
          } satisfies ClientMetric;
        }),
      );
      setClients(rows);
    } catch (error) {
      console.error("Error fetching client metrics:", error);
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void fetchClientMetrics(); }, [fetchClientMetrics]);

  const totals = useMemo(() => clientTotals(clients), [clients]);
  const top = useMemo(() => topByPlacements(clients), [clients]);
  const fastest = useMemo(() => fastestToFill(clients), [clients]);

  return (
    <div className="min-h-screen w-full">
      <main className="max-w-[1280px] mx-auto px-6 lg:px-8 py-6 space-y-6">
        <PageHeader
          title="Client Metrics"
          subtitle="Placements, time-to-fill and cost per hire across your client relationships."
          breadcrumbs={[{ label: "Analytics", href: "/data-dashboard" }, { label: "Client Metrics" }]}
          secondaryActions={[{ label: "Refresh", onClick: () => void fetchClientMetrics(), icon: <RefreshCw className="h-4 w-4" />, variant: "outline" }]}
        />

        {loading ? (
          <div className="space-y-6" aria-busy="true" aria-label="Loading client metrics">
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
              {[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-[132px] rounded-2xl" />)}
            </div>
            <Skeleton className="h-80 rounded-2xl" />
          </div>
        ) : failed ? (
          <div role="alert" className="ag-glass flex flex-wrap items-center justify-between gap-3 rounded-2xl p-5 text-[13.5px]">
            <span className="text-[var(--ag-attention)]">Client metrics could not be loaded.</span>
            <Button size="sm" variant="outline" onClick={() => void fetchClientMetrics()}>
              <RefreshCw className="mr-1.5 h-3.5 w-3.5" /> Try again
            </Button>
          </div>
        ) : (
          <>
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
              <Kpi icon={Award} label="Total placements" value={String(totals.placements)}
                note={`Across ${totals.clients} client${totals.clients === 1 ? "" : "s"}`} />
              <Kpi icon={Clock} label="Avg. time-to-fill" value={totals.avgTimeToFill === null ? "—" : String(totals.avgTimeToFill)} unit="days"
                note={totals.avgTimeToFill === null ? "No placements with a fill time yet" : "Opening to placement, per placement"} />
              <Kpi icon={DollarSign} label="Avg. cost per hire" value={formatMoney(totals.avgCostPerHire)}
                note={totals.avgCostPerHire === null ? "No placements with a cost yet" : "Per placement"} />
              <Kpi icon={Building2} label="Active positions" value={String(totals.activePositions)}
                note={`${totals.clientsHiring} client${totals.clientsHiring === 1 ? "" : "s"} hiring`} />
            </div>

            <section className="ag-glass rounded-2xl" aria-labelledby="cm-overview">
              <div className="px-5 pb-2 pt-5">
                <h2 id="cm-overview" className="flex items-center gap-2 text-[15px] font-semibold text-foreground">
                  <Building2 className="h-4 w-4 text-[var(--ag-primary)]" aria-hidden /> Client performance
                </h2>
                <p className="mt-1 text-[12.5px] text-muted-foreground">Open a client for the full breakdown.</p>
              </div>
              {clients.length > 0 ? (
                <Table>
                  <TableHeader>
                    <TableRow className="border-[var(--ag-hairline)]">
                      <TableHead>Client</TableHead>
                      <TableHead className="text-right">Placements</TableHead>
                      <TableHead className="text-right">Avg. time-to-fill</TableHead>
                      <TableHead className="text-right">Cost per hire</TableHead>
                      <TableHead className="text-right">Open positions</TableHead>
                      <TableHead>Performance</TableHead>
                      <TableHead><span className="sr-only">Actions</span></TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {clients.map((client) => {
                      const perf = performanceOf(client);
                      return (
                        <TableRow key={client.id} className="group cursor-pointer border-[var(--ag-hairline)] hover:bg-white/[0.025]"
                          onClick={() => navigate(`/client/${client.id}`)}>
                          <TableCell className="font-medium text-foreground">{client.clientName}</TableCell>
                          <TableCell className="text-right tabular-nums text-foreground">{client.placements}</TableCell>
                          <TableCell className="text-right tabular-nums text-[var(--ag-fg-body)]">{formatDays(client.avgTimeToFill)}</TableCell>
                          <TableCell className="text-right tabular-nums text-[var(--ag-fg-body)]">{formatMoney(client.costPerHire)}</TableCell>
                          <TableCell className="text-right tabular-nums text-[var(--ag-fg-body)]">{client.activePositions}</TableCell>
                          <TableCell>
                            <span className={`inline-flex rounded-full px-2 py-0.5 text-[11.5px] font-medium ${perf.strong ? "bg-[var(--ag-primary)]/12 text-[var(--ag-mint)]" : "bg-white/[0.05] text-muted-foreground"}`}>
                              {perf.label}
                            </span>
                          </TableCell>
                          <TableCell className="text-right">
                            <Button variant="ghost" size="sm" className="gap-1.5 text-muted-foreground group-hover:text-foreground"
                              onClick={(e) => { e.stopPropagation(); navigate(`/client/${client.id}`); }}
                              aria-label={`View ${client.clientName}`}>
                              <Eye className="h-3.5 w-3.5" aria-hidden /> View
                            </Button>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              ) : (
                <div className="px-5 py-12 text-center">
                  <Building2 className="mx-auto mb-3 h-10 w-10 text-muted-foreground/50" aria-hidden />
                  <p className="text-[14px] text-foreground">No clients yet</p>
                  <p className="mt-1 text-[13px] text-muted-foreground">Add clients to start tracking placements and fill times.</p>
                </div>
              )}
            </section>

            {(top.length > 0 || fastest.length > 0) && (
              <div className="grid gap-4 lg:grid-cols-2">
                <section className="ag-glass rounded-2xl p-5" aria-labelledby="cm-top">
                  <h2 id="cm-top" className="text-[15px] font-semibold text-foreground">Most placements</h2>
                  <ol className="mt-3 space-y-2">
                    {top.length ? top.map((c, i) => (
                      <li key={c.id} className="flex items-center justify-between rounded-xl bg-white/[0.03] px-3 py-2.5">
                        <span className="flex items-center gap-3 text-[13.5px] text-foreground">
                          <span className="grid h-6 w-6 place-items-center rounded-full bg-white/[0.06] text-[12px] font-semibold tabular-nums text-muted-foreground">{i + 1}</span>
                          {c.clientName}
                        </span>
                        <span className="text-[12.5px] tabular-nums text-[var(--ag-mint)]">{c.placements} placement{c.placements === 1 ? "" : "s"}</span>
                      </li>
                    )) : <li className="text-[13px] text-muted-foreground">No placements recorded yet.</li>}
                  </ol>
                </section>
                <section className="ag-glass rounded-2xl p-5" aria-labelledby="cm-fastest">
                  <h2 id="cm-fastest" className="text-[15px] font-semibold text-foreground">Fastest time-to-fill</h2>
                  <ol className="mt-3 space-y-2">
                    {fastest.length ? fastest.map((c) => (
                      <li key={c.id} className="flex items-center justify-between rounded-xl bg-white/[0.03] px-3 py-2.5">
                        <span className="text-[13.5px] text-foreground">{c.clientName}</span>
                        <span className="text-[12.5px] tabular-nums text-[var(--ag-mint)]">{formatDays(c.avgTimeToFill)}</span>
                      </li>
                    )) : <li className="text-[13px] text-muted-foreground">No fill times recorded yet.</li>}
                  </ol>
                </section>
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
};

export default ClientMetrics;

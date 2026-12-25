// THE SIGNAL BEHIND A LEAD — where a hand-off lead's canonical signal is stored and read.
//
// `lead_candidates.signal_id` has a foreign key to the LEGACY `signals` table. A LISA → ATLAS hand-off
// names a `signal_events` row, so writing its id there is refused by Postgres (23503) and the whole
// lead is lost (Brain TEST, 2026-12-25). The canonical id is kept in the lead's own provenance,
// `raw.agentory_pipeline.provenance.source_signal_id` — a key ATLAS discovery already owns
// (pipelineStore.ts) — and every reader resolves it through this module. Pure.

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? v as Obj : {});
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null);

/** PostgREST select item, for readers that never load the whole `raw`. */
export const LEAD_SOURCE_SIGNAL = "source_signal_id:raw->agentory_pipeline->provenance->>source_signal_id";

/** The canonical signal an attribution (`raw.agentory_pipeline`) names. */
export const attributionSignalId = (ap: unknown): string | null => str(obj(obj(ap).provenance).source_signal_id);

/** The signal a stored lead names: its legacy column, else its provenance (whole `raw` or the select item). */
export function leadSourceSignalId(row: unknown): string | null {
  const r = obj(row);
  return str(r.signal_id) ?? str(r.source_signal_id) ?? attributionSignalId(obj(r.raw).agentory_pipeline);
}

/** The attribution with its signal recorded; unchanged when there is none. */
export function withSourceSignal(ap: Obj, signalId: string | null | undefined): Obj {
  return signalId ? { ...ap, provenance: { ...obj(ap.provenance), source_signal_id: signalId } } : ap;
}

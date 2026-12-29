// SCRIBE — CONTENT STRATEGIST. The side panel, about the draft you are editing.
//
// One Content employee, one name. The page used to host "Mira" here — but in
// the product's own registry Mira is the OUTREACH writer (Penn), while every
// Content generation runs on Scribe. So this panel is Scribe, and it works on
// the open draft:
//
//   Scribe    contextual revisions ("Improve hook", "Make more concise", …) and
//             "Ask Scribe…" — each a typed revision on the one generation path,
//             written as a new version. "Generate visual" is the image operation.
//   History   this draft's versions and images. Viewing an old version never
//             makes it current; nothing here can overwrite either.
//
// Collapsible to a thin rail so the editor can take the whole width.

import { useState } from "react";
import {
  PanelRightClose, PanelRightOpen, PenLine, History as HistoryIcon, Loader2, ArrowUp,
  Image as ImageIcon,
} from "lucide-react";
import type { ContentItem, ContentItemVersion } from "@/lib/content/contentItems";
import type { StudioAsset } from "@/components/content/ContentStudioEditor";
import { SCRIBE_ACTIONS, VIEWER_REASON, versionLabel } from "@/lib/content/contentStudioModel";
import AgentStatus from "@/components/layout/department/AgentStatus";
import { ACCENT, FIELD, ROW_IDLE, ROW_SELECTED } from "@/components/content/studioStyles";

type Tab = "scribe" | "history";

export default function ScribePanel({
  collapsed, onToggle, item, dirty, versions, assets, previewId, onPreview, onRevise, onImage, status = null, canEdit = true,
}: {
  collapsed: boolean;
  onToggle: () => void;
  item: ContentItem | null;
  /** An unsaved edit exists: Scribe would write over it, so it waits. */
  dirty: boolean;
  /** False for a viewer: history can be read, nothing asked for. */
  canEdit?: boolean;
  versions: ContentItemVersion[];
  assets: StudioAsset[];
  previewId: string | null;
  onPreview: (v: ContentItemVersion | null) => void;
  onRevise: (revision: string) => Promise<void>;
  onImage: () => Promise<void>;
  /** The content writer's live status word (useDepartmentAgentStatus), or null while unknown. */
  status?: string | null;
}) {
  const [tab, setTab] = useState<Tab>("scribe");
  const [ask, setAsk] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (collapsed) {
    return (
      <aside className="flex h-full w-12 shrink-0 flex-col items-center gap-2 border-l border-[var(--ag-line)] rt-pane py-4">
        <button onClick={onToggle} aria-label="Open Lyra panel" title="Open Lyra"
          className="rounded-lg p-2 text-[var(--ag-fg-3)] hover:bg-white/[0.05] hover:text-foreground">
          <PanelRightOpen className="h-4 w-4" />
        </button>
        <button onClick={() => { setTab("scribe"); onToggle(); }} aria-label="Lyra" title="Lyra"
          className="rounded-lg p-2 text-[var(--ag-fg-3)] hover:text-foreground"><PenLine className="h-4 w-4" /></button>
        <button onClick={() => { setTab("history"); onToggle(); }} aria-label="History" title="History"
          className="rounded-lg p-2 text-[var(--ag-fg-3)] hover:text-foreground"><HistoryIcon className="h-4 w-4" /></button>
      </aside>
    );
  }

  const hasCopy = !!item && (item.body ?? "").trim().length > 0;
  const blocked = !item ? "Open a draft — Lyra works on the one you are editing."
    : !canEdit ? VIEWER_REASON
    : item.status === "archived" ? "This draft is archived. Restore it to keep working."
    : dirty ? "Save your edit first — Lyra would write over it."
    : null;

  const run = async (key: string, fn: () => Promise<void>, done: string) => {
    if (busy) return;
    setBusy(key); setError(null); setNotice(null);
    try { await fn(); setNotice(done); }
    catch (e) { setError(e instanceof Error ? e.message : "Something went wrong"); }
    finally { setBusy(null); }
  };

  return (
    <aside className="flex h-full w-[320px] shrink-0 flex-col border-l border-[var(--ag-line)] rt-pane" aria-label="Lyra panel">
      {/* identity + tabs */}
      <AgentStatus
        className="px-4 pb-3 pt-4"
        agentId="scribe"
        name="Lyra"
        role="Content & Marketing"
        status={status}
        trailing={
          <button onClick={onToggle} aria-label="Collapse Lyra panel" title="Collapse"
            className="rounded-lg p-1.5 text-[var(--ag-fg-3)] hover:bg-white/[0.05] hover:text-foreground">
            <PanelRightClose className="h-4 w-4" />
          </button>
        }
      />
      <div className="mx-4 flex gap-1 border-b border-[var(--ag-line)]" role="tablist">
        {(["scribe", "history"] as const).map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
            className="ag-tab-line flex-1 py-2 text-[12.5px] font-medium">
            {t === "scribe" ? "Lyra" : `History${versions.length ? ` · ${versions.length}` : ""}`}
            {tab === t && <span className="ag-tab-underline absolute inset-x-3 -bottom-px h-[2px] rounded-full" aria-hidden />}
          </button>
        ))}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4 pt-4">
        {tab === "scribe" ? (
          <div className="space-y-5">
            {item && (
              <p className="text-[12.5px] leading-relaxed text-[var(--ag-fg-3)]">
                Working on <span className="text-foreground/85">{item.title || "this draft"}</span>.
                Each change is a new version — nothing is lost.
              </p>
            )}
            <div className="space-y-1">
              {SCRIBE_ACTIONS.map((a) => {
                // Every action needs copy: a revision edits it, a visual illustrates it.
                const disabled = !!blocked || !!busy || !hasCopy;
                return (
                  <button key={a.id} disabled={disabled}
                    onClick={() => a.revision
                      ? run(a.id, () => onRevise(a.revision!), "Lyra wrote a new version.")
                      : run(a.id, onImage, "New image ready. The text is unchanged.")}
                    className="flex w-full items-center gap-2.5 rounded-lg border border-transparent px-3 py-2 text-left text-[13px] text-foreground/85 transition-colors hover:border-white/[0.06] hover:bg-white/[0.07] disabled:cursor-not-allowed disabled:text-[var(--ag-fg-3)] disabled:hover:border-transparent disabled:hover:bg-transparent">
                    {busy === a.id
                      ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      : a.id === "visual" ? <ImageIcon className="h-3.5 w-3.5 text-[var(--ag-fg-3)]" /> : <PenLine className="h-3.5 w-3.5 text-[var(--ag-fg-3)]" />}
                    {a.label}
                  </button>
                );
              })}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const text = ask.trim();
                if (!text) return;
                void run("ask", async () => { await onRevise(text); setAsk(""); }, "Lyra wrote a new version.");
              }}
              className={`rounded-xl ${FIELD}`}>
              <textarea value={ask} onChange={(e) => setAsk(e.target.value)} rows={3}
                disabled={!!blocked || !hasCopy}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); (e.currentTarget.form as HTMLFormElement)?.requestSubmit(); } }}
                placeholder={hasCopy ? "Ask Lyra… e.g. “open with the customer’s pain”" : "Ask Lyra once there is a draft."}
                aria-label="Ask Lyra"
                className="block w-full resize-none bg-transparent px-3 pt-2.5 text-[13px] text-foreground/90 outline-none placeholder:text-[var(--ag-fg-3)] disabled:cursor-not-allowed" />
              <div className="flex justify-end px-2 pb-2">
                <button type="submit" disabled={!!blocked || !ask.trim() || !!busy} aria-label="Send to Lyra"
                  className={`inline-flex h-7 w-7 items-center justify-center rounded-md border ${ACCENT.accentBorder} ${ACCENT.accentBg} ${ACCENT.accentText} hover:bg-white/[0.07] disabled:border-white/[0.06] disabled:bg-transparent disabled:text-[var(--ag-fg-3)]`}>
                  {busy === "ask" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ArrowUp className="h-3.5 w-3.5" />}
                </button>
              </div>
            </form>
            <div className="text-[12px]" aria-live="polite">
              {blocked && <p className="text-[var(--ag-fg-3)]">{blocked}</p>}
              {!blocked && !hasCopy && item && <p className="text-[var(--ag-fg-3)]">Draft the post first — then Lyra can revise it.</p>}
              {notice && !error && <p className="text-emerald-300/85">{notice}</p>}
              {error && <p className="text-amber-300/90">{error}</p>}
            </div>
          </div>
        ) : (
          <div className="space-y-6">
            {!item ? (
              <p className="text-[12.5px] text-[var(--ag-fg-3)]">Open a draft to see its history.</p>
            ) : (
              <>
                <section>
                  <p className="mb-2 text-[12px] font-medium text-[var(--ag-fg-3)]">Versions</p>
                  {versions.length === 0 && <p className="text-[12.5px] text-[var(--ag-fg-3)]">No versions yet.</p>}
                  <ul className="space-y-0.5">
                    {versions.map((v) => {
                      const isCurrent = v.id === item.current_version_id;
                      const selected = previewId === v.id;
                      return (
                        <li key={v.id}>
                          <button onClick={() => onPreview(isCurrent || selected ? null : v)}
                            aria-current={isCurrent ? "true" : undefined}
                            className={`w-full rounded-lg border px-3 py-2 text-left transition-colors ${
                              selected ? ROW_SELECTED : ROW_IDLE
                            }`}>
                            <span className="flex items-center gap-2 text-[12.5px]">
                              <span className="font-semibold text-foreground/90">v{v.version}</span>
                              {isCurrent && <span className={`text-[11px] ${ACCENT.accentText}`}>current</span>}
                              <span className="ml-auto text-[11px] text-[var(--ag-fg-3)]">{new Date(v.created_at).toLocaleString([], { dateStyle: "short", timeStyle: "short" })}</span>
                            </span>
                            <span className="mt-0.5 block truncate text-[12px] text-[var(--ag-fg-3)]">{versionLabel(v)}</span>
                            {v.model && (
                              <span className="block truncate text-[11px] text-muted-foreground/45">{[v.provider, v.model].filter(Boolean).join(" / ")}</span>
                            )}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </section>
                <section>
                  <p className="mb-2 text-[12px] font-medium text-[var(--ag-fg-3)]">Images</p>
                  {assets.length === 0 && <p className="text-[12.5px] text-[var(--ag-fg-3)]">No images yet.</p>}
                  <ul className="grid grid-cols-2 gap-2">
                    {assets.map((a) => {
                      const isCurrent = a.id === item.current_asset_id;
                      const forV = versions.find((v) => v.id === a.content_version_id)?.version;
                      return (
                        <li key={a.id} className="min-w-0">
                          {a.url
                            ? <img src={a.url} alt={isCurrent ? "Current image" : "Earlier image"} loading="lazy"
                                className={`aspect-square w-full rounded-lg border object-cover ${isCurrent ? "border-white/10" : "border-white/[0.06]"}`} />
                            : <div className="flex aspect-square w-full items-center justify-center rounded-lg border border-dashed border-white/[0.08] bg-white/[0.02] p-2 text-center text-[10.5px] leading-snug text-[var(--ag-fg-3)]" title={a.failure_reason ?? undefined}>
                                {a.status === "failed" ? "Failed" : a.status}
                              </div>}
                          <p className="mt-1 truncate text-[11px] text-[var(--ag-fg-3)]">
                            {isCurrent ? "current · " : ""}{forV ? `v${forV} · ` : ""}{new Date(a.created_at).toLocaleDateString()}
                          </p>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              </>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}

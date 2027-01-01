// CONTENT STUDIO — THE DRAFT, AND ONLY WHAT SERVES IT.
//
// The centre of the page. One content object: what Scribe decided (format,
// audience, angle — and why), the structure it made, the caption, its visual,
// and the actions that move it towards approval. The decision is SHOWN, with
// "Change format" and "Change angle", instead of having been asked for up
// front; the old strategy fields remain as optional overrides. History and Scribe live in the side panel; they are
// context for this, not competitors with it.
//
// It owns no data. The row, its versions and its current image arrive as props
// from the page, which reads them through `contentService`; every action calls
// back into the page, which calls the service. Local state is only the unsaved
// editing buffer — reload the page and what you see is what is persisted.

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Loader2, PenLine, RefreshCw, Image as ImageIcon, Check, Archive, RotateCcw, Save,
  ChevronDown, MoreHorizontal, Eye, ExternalLink, Shapes, Compass, AlertTriangle, Copy,
} from "lucide-react";
import type { ContentItem, ContentItemVersion } from "@/lib/content/contentItems";
import type { ContentAssetRow, ContentApprovalRow } from "@/lib/content/contentService";
import { ContentReviewError, type ContentFinding } from "@/lib/content/contentReview";
import type { ContentBriefFields, SignalSubject } from "@/lib/content/contentInstruction";
import {
  briefFieldsOf, deriveHook, describeContentSource, studioActions, versionLabel,
  studioStrategyOf, artifactOf, reviewFlagsOf, switchableFormats, REVIEW_FLAG_TEXT, STATUS_LABEL, VIEWER_REASON,
} from "@/lib/content/contentStudioModel";
import { FORMAT_SPECS, type ContentFormatKind } from "../../../supabase/functions/_shared/contentFormats";
import ContentArtifactView from "@/components/content/ContentArtifactView";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { PRIMARY_BUTTON, SECONDARY_BUTTON } from "@/components/content/studioStyles";
import { GLASS_RAISED } from "@/components/layout/workspaceStyles";

// The Leads/Signals look, shared with the rest of the Content page — see studioStyles.

export interface StudioAsset extends ContentAssetRow {
  /** A short-lived signed URL, minted by the page. Null for a failed asset. */
  url: string | null;
}

type Busy = null | "save" | "text" | "image" | "approve" | "archive" | "restore" | "format" | "angle";

export default function ContentStudioEditor({
  item, versions, assets, signal, preview, onExitPreview,
  onSave, onWriteText, onImage, onApprove, onArchive, onRestore, onDirtyChange,
  onChangeFormat, onChangeAngle, canEdit = true, findings = null, approvals = [],
}: {
  item: ContentItem;
  versions: ContentItemVersion[];
  assets: StudioAsset[];
  /** The source signal as the page read it — ownership from the row, not from the draft. */
  signal?: { title: string | null; subject: SignalSubject } | null;
  /** An older version being looked at. Read-only; it never becomes current by being viewed. */
  preview?: ContentItemVersion | null;
  onExitPreview?: () => void;
  onSave: (patch: { body?: string; fields?: ContentBriefFields }) => Promise<void>;
  onWriteText: () => Promise<void>;
  onImage: () => Promise<void>;
  /** Approve the version on screen, with the ids of the warnings the person accepted. */
  onApprove: (acknowledged: string[]) => Promise<void>;
  /** False for a viewer: everything can be read and copied, nothing changed. */
  canEdit?: boolean;
  /** What the server's checks say about the saved text. Null until they have answered. */
  findings?: ContentFinding[] | null;
  /** The review record, newest first. */
  approvals?: ContentApprovalRow[];
  onArchive: () => Promise<void>;
  onRestore: () => Promise<void>;
  /** Lets the page (and Scribe) know an unsaved edit exists, so nothing overwrites it. */
  onDirtyChange?: (dirty: boolean) => void;
  /** Override Scribe's format choice — a new version. `auto` hands it back to Scribe. */
  onChangeFormat?: (format: ContentFormatKind | "auto") => Promise<void>;
  /** Give Scribe an angle to write from — a new version. */
  onChangeAngle?: (angle: string) => Promise<void>;
}) {
  const [draftBody, setDraftBody] = useState(item.body ?? "");
  const [fields, setFields] = useState(() => briefFieldsOf(item));
  const [strategyOpen, setStrategyOpen] = useState(false);
  const [angleOpen, setAngleOpen] = useState(false);
  const [angleDraft, setAngleDraft] = useState("");
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [accepted, setAccepted] = useState<string[]>([]);
  // A refused approval says what it found; that is newer than what the page had.
  const [refused, setRefused] = useState<ContentFinding[] | null>(null);
  // Text Lyra wrote that could not be saved. Kept on screen until the person dismisses it.
  const [unsaved, setUnsaved] = useState<string | null>(null);

  // What the editor was last seeded from — not state, so it never renders.
  const seeded = useRef(item.body ?? "");
  const seededFields = useRef(briefFieldsOf(item));

  // A DIFFERENT draft opened: hard reset.
  useEffect(() => {
    const incoming = item.body ?? "";
    setDraftBody(incoming);
    seeded.current = incoming;
    const f = briefFieldsOf(item);
    setFields(f);
    seededFields.current = f;
    setStrategyOpen(false);
    setAngleOpen(false);
    setAngleDraft("");
    setError(null);
    setNotice(null);
    setUnsaved(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.id]);

  // An acceptance is for one version. New text, new reading.
  useEffect(() => { setAccepted([]); setRefused(null); }, [item.id, item.current_version_id]);

  // THE SAME draft changed underneath us — Scribe writes the row server-side
  // and the page re-reads it. Adopt the new copy ONLY when nothing is unsaved.
  useEffect(() => {
    const incoming = item.body ?? "";
    if (incoming === seeded.current) return;
    setDraftBody((current) => (current === seeded.current ? incoming : current));
    seeded.current = incoming;
  }, [item.body]);

  const dirtyBody = draftBody !== seeded.current;
  const dirtyBrief = JSON.stringify(fields) !== JSON.stringify(seededFields.current);
  useEffect(() => { onDirtyChange?.(dirtyBody || dirtyBrief); }, [dirtyBody, dirtyBrief, onDirtyChange]);

  const source = useMemo(() => describeContentSource(item, signal), [item, signal]);
  const readyAssets = assets.filter((a) => a.status === "ready");
  // Only the image on the draft is shown as its image: an approval covers that one, not the newest in history.
  const current = assets.find((a) => a.id === item.current_asset_id) ?? null;
  const previewing = !!preview && preview.id !== item.current_version_id;
  const shownBody = previewing ? preview!.body : draftBody;
  const strategy = studioStrategyOf(item);
  // A version snapshot carries its own structure; the live item carries the current one.
  const artifact = previewing ? artifactOf(preview!.prompt_context as Record<string, unknown>) : artifactOf(item.metadata);
  const checked = refused ?? findings;
  // The live checks replace the flags the writer left: a flag stays on a draft whose wording was fixed.
  const flags = previewing || checked ? [] : reviewFlagsOf(item);
  const shown = previewing || dirtyBody || item.status === "archived" ? [] : checked ?? [];
  const blockers = shown.filter((f) => f.severity === "block");
  const warnings = shown.filter((f) => f.severity === "warn");
  const notes = shown.filter((f) => f.severity === "note");
  const lastApproval = item.status === "approved" ? approvals.find((a) => a.decision === "approved") ?? null : null;
  const hook = (!previewing && strategy.hook) || deriveHook(shownBody);
  const formats = switchableFormats(item);
  const visualFormat = FORMAT_SPECS[strategy.format].visual !== "none";
  const actions = studioActions({
    status: item.status, body: draftBody, dirtyBody, dirtyBrief,
    assetCount: readyAssets.length, busy: busy !== null || previewing, canEdit,
    blockers: blockers.length, openWarnings: item.status === "draft" ? warnings.filter((w) => !accepted.includes(w.id)).length : 0,
  });
  const versionNo = (id: string | null) => versions.find((v) => v.id === id)?.version ?? null;
  const strategySummary = [fields.audience, fields.objective, fields.angle].filter(Boolean).join(" · ");
  const decided = !!(strategy.reason || strategy.audience || strategy.angle);

  const run = async (kind: Exclude<Busy, null>, fn: () => Promise<void>, done?: string) => {
    if (busy) return;
    setBusy(kind); setError(null); setNotice(null);
    try {
      await fn();
      if (done) setNotice(done);
    } catch (err) {
      // The user's text stays in the editor. A failed write must never look
      // like a successful one, and must never cost them what they typed.
      setError(err instanceof Error ? err.message : "Something went wrong");
      if (err instanceof ContentReviewError) setRefused(err.review.findings);
      const lost = (err as { unsavedText?: unknown } | null)?.unsavedText;
      if (typeof lost === "string" && lost.trim()) setUnsaved(lost);
    } finally {
      setBusy(null);
    }
  };

  const copy = async (text: string) => {
    setError(null); setNotice(null);
    try { await navigator.clipboard.writeText(text); setNotice("Copied. Nothing is posted — paste it where you publish."); }
    catch { setError("Your browser did not allow copying. Select the text and copy it by hand."); }
  };

  const save = () => run("save", async () => {
    await onSave({
      ...(dirtyBody ? { body: draftBody } : {}),
      ...(dirtyBrief ? { fields } : {}),
    });
    if (dirtyBody) seeded.current = draftBody;
    if (dirtyBrief) seededFields.current = fields;
  }, dirtyBody ? "Saved as a new version." : "Strategy saved — the next generation uses it.");

  return (
    <article className="flex min-h-full flex-col">
      {/* ── meta: type, status, source, whose news ─────────────────────── */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[12px] text-[var(--ag-fg-3)]">
        <span>{strategy.label} · LinkedIn</span>
        <Dot />
        <StatusText status={item.status} />
        {lastApproval && (
          <span>v{versionNo(lastApproval.content_version_id) ?? "?"} approved {new Date(lastApproval.created_at).toLocaleDateString()} by {lastApproval.reviewer_role ?? "a reviewer"}</span>
        )}
        {versionNo(item.current_version_id) !== null && (<><Dot /><span>v{versionNo(item.current_version_id)}</span></>)}
        <Dot />
        <span className="min-w-0 truncate">{source.label}{source.about ? ` — ${source.about}` : ""}</span>
        {source.subject && source.kind !== "idea" && (
          <span className="rounded-md border border-white/[0.06] bg-white/[0.03] px-1.5 py-0.5 text-[11px] text-muted-foreground">
            About: {subjectText(source.subject)} — not us
          </span>
        )}
        {source.url && (
          <a href={source.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[var(--ag-fg-3)] hover:text-foreground">
            <ExternalLink className="h-3 w-3" /> post
          </a>
        )}
      </div>

      {/* ── version preview banner ──────────────────────────────────────── */}
      {previewing && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 ag-glass rounded-xl border-white/10 px-4 py-2.5 text-[13px]">
          <span className="inline-flex items-center gap-2 text-foreground/85">
            <Eye className="h-3.5 w-3.5" />
            Viewing v{preview!.version} · {versionLabel(preview!)} — not the current version
          </span>
          <button onClick={onExitPreview} className="text-[12.5px] font-medium text-foreground hover:underline">Back to current</button>
        </div>
      )}

      {/* ── what the writer flagged: needs a human look before approval ── */}
      {flags.length > 0 && (
        <div className="mt-4 space-y-1.5" role="status">
          {flags.map((f) => (
            <p key={f} className="flex items-start gap-2 rounded-lg bg-amber-500/[0.07] px-3 py-2 text-[12.5px] text-amber-200/90 shadow-[inset_0_0_0_1px_rgba(245,158,11,0.22)]">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {REVIEW_FLAG_TEXT[f] ?? f}
            </p>
          ))}
        </div>
      )}

      {/* ── what must be fixed, and what must be read and accepted ───────── */}
      {(blockers.length > 0 || warnings.length > 0 || notes.length > 0) && (
        <section className="mt-4 space-y-1.5" aria-label="Checks before approval">
          {blockers.map((f) => (
            <Finding key={f.id} finding={f} label="Fix before approving" />
          ))}
          {warnings.map((f) => (
            <Finding key={f.id} finding={f} label="Check this">
              {canEdit && item.status === "draft" && (
                <label className="mt-1.5 flex cursor-pointer items-center gap-2 text-foreground/85">
                  <input type="checkbox" checked={accepted.includes(f.id)}
                    onChange={(e) => setAccepted((a) => e.target.checked ? [...a, f.id] : a.filter((x) => x !== f.id))} />
                  I have checked this and accept it
                </label>
              )}
            </Finding>
          ))}
          {notes.map((f) => <p key={f.id} className="px-3 text-[12px] text-[var(--ag-fg-3)]">{f.message}</p>)}
        </section>
      )}

      {/* ── text Lyra wrote that could not be saved: never lost silently ── */}
      {unsaved && (
        <section className="mt-4 ag-glass rounded-xl px-4 py-3.5" aria-label="Unsaved text from Lyra">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[12.5px] font-medium text-foreground/85">Lyra's text was not saved to this draft</p>
            <span className="flex gap-1.5">
              <ActionButton onClick={() => void copy(unsaved)} icon={Copy}>Copy text</ActionButton>
              <ActionButton onClick={() => setUnsaved(null)} icon={Check}>Dismiss</ActionButton>
            </span>
          </div>
          <p className="mt-2 max-h-64 overflow-y-auto whitespace-pre-wrap text-[13px] leading-relaxed text-foreground/85">{unsaved}</p>
        </section>
      )}

      {/* ── what Scribe decided — shown, never asked for first ─────────── */}
      {!previewing && (
        <section className="mt-5 ag-glass rounded-xl px-4 py-3.5" aria-label="Lyra's strategy">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[12px] font-medium text-[var(--ag-fg-3)]">{decided ? "Lyra chose" : "Format"}</p>
              <p className="mt-0.5 text-[15px] font-semibold text-foreground">
                {strategy.label}
                {strategy.audience && <span className="font-normal text-muted-foreground"> · for {strategy.audience}</span>}
              </p>
              {strategy.angle && <p className="mt-1 text-[13px] text-foreground/85"><span className="text-[var(--ag-fg-3)]">Angle: </span>{strategy.angle}</p>}
              {strategy.reason && <p className="mt-1 text-[12.5px] text-[var(--ag-fg-3)]">{strategy.reason}</p>}
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-1.5">
              {canEdit && formats.length > 0 && onChangeFormat && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button disabled={busy !== null || item.status === "archived" || dirtyBody}
                      title={dirtyBody ? "Save your edit first" : undefined}
                      className={`inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-[12px] ${SECONDARY_BUTTON}`}>
                      {busy === "format" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Shapes className="h-3.5 w-3.5" />}
                      Change format
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-60">
                    <DropdownMenuItem onSelect={() => run("format", () => onChangeFormat("auto"), "Lyra chose the format again. The previous version is kept.")}>
                      Auto — let Lyra decide
                    </DropdownMenuItem>
                    {formats.map((f) => (
                      <DropdownMenuItem key={f} disabled={f === strategy.format}
                        onSelect={() => run("format", () => onChangeFormat(f), `Remade as a ${FORMAT_SPECS[f].label.toLowerCase()}. The previous version is kept.`)}>
                        {FORMAT_SPECS[f].label}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
              {canEdit && onChangeAngle && (
                <button onClick={() => setAngleOpen((v) => !v)}
                  disabled={busy !== null || item.status === "archived" || dirtyBody}
                  title={dirtyBody ? "Save your edit first" : undefined} aria-expanded={angleOpen}
                  className={`inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-[12px] ${SECONDARY_BUTTON}`}>
                  {busy === "angle" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Compass className="h-3.5 w-3.5" />}
                  Change angle
                </button>
              )}
            </div>
          </div>
          {angleOpen && onChangeAngle && (
            <form className="mt-3 flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const a = angleDraft.trim();
                if (!a) return;
                void run("angle", async () => { await onChangeAngle(a); setAngleOpen(false); setAngleDraft(""); },
                  "Lyra rewrote it from your angle. The previous version is kept.");
              }}>
              <input value={angleDraft} onChange={(e) => setAngleDraft(e.target.value)} autoFocus
                placeholder='e.g. "coordination beats more AI tools"' aria-label="New angle"
                className="ag-field h-8 min-w-0 flex-1 rounded-lg px-3 text-[13px] text-foreground placeholder:text-[var(--ag-fg-3)]" />
              <button type="submit" disabled={!angleDraft.trim() || busy !== null}
                className={`inline-flex h-8 items-center rounded-lg px-3 text-[12.5px] ${PRIMARY_BUTTON}`}>Rewrite</button>
            </form>
          )}

          {/* The user's own overrides — optional, never a setup step. */}
          <button onClick={() => setStrategyOpen((v) => !v)} aria-expanded={strategyOpen}
            className="mt-3 flex w-full items-center justify-between gap-3 border-t border-[var(--ag-line)] pt-2.5 text-left">
            <span className="flex min-w-0 items-baseline gap-2">
              <span className="shrink-0 text-[12px] font-medium text-[var(--ag-fg-3)]">Your overrides</span>
              <span className="truncate text-[12.5px] text-[var(--ag-fg-3)]">
                {strategySummary || "Optional — audience, objective, angle, call to action"}
              </span>
            </span>
            <ChevronDown className={`h-4 w-4 shrink-0 text-[var(--ag-fg-3)] transition-transform ${strategyOpen ? "rotate-180" : ""}`} />
          </button>
          {strategyOpen && canEdit && (
            <div className="mt-3 grid gap-x-6 gap-y-4 sm:grid-cols-2">
              <Field label="Audience" value={fields.audience} onChange={(v) => setFields({ ...fields, audience: v })} placeholder="Who is this for?" />
              <Field label="Objective" value={fields.objective} onChange={(v) => setFields({ ...fields, objective: v })} placeholder="What should it achieve?" />
              <Field label="Angle" value={fields.angle} onChange={(v) => setFields({ ...fields, angle: v })} placeholder="Our point of view" />
              <Field label="Call to action" value={fields.cta} onChange={(v) => setFields({ ...fields, cta: v })} placeholder="What should a reader do?" />
              <p className="text-[12px] text-[var(--ag-fg-3)] sm:col-span-2">
                Leave these empty and Lyra decides from the Company Brain. Saved overrides are used the next time Lyra writes.
              </p>
            </div>
          )}
        </section>
      )}

      {/* ── hook ────────────────────────────────────────────────────────── */}
      <section className="mt-7">
        <p className="text-[12px] font-medium text-[var(--ag-fg-3)]">Hook</p>
        <p className="mt-2 text-[19px] font-semibold leading-snug tracking-[-0.01em] text-foreground">
          {hook ?? <span className="font-normal text-[var(--ag-fg-3)]">The draft's opening line appears here.</span>}
        </p>
        {!previewing && strategy.alternative_hooks.length > 0 && (
          <ul className="mt-3 space-y-1 text-[13px] text-foreground/85" aria-label="Alternative opening lines">
            {strategy.alternative_hooks.map((h) => <li key={h}><span className="text-[var(--ag-fg-3)]">Or: </span>{h}</li>)}
          </ul>
        )}
      </section>

      {/* ── the structure Scribe made, in its own shape ──────────────────── */}
      {artifact && artifact.format !== "text" && artifact.format !== "comment" && (
        <ContentArtifactView artifact={artifact} />
      )}

      {/* ── the draft — the thing this page exists for ──────────────────── */}
      <section className="mt-5">
        {artifact && FORMAT_SPECS[artifact.format].visual === "required" && (
          <p className="mb-2 text-[12px] font-medium text-[var(--ag-fg-3)]">Caption</p>
        )}
        <textarea
          value={shownBody}
          readOnly={previewing || item.status === "archived" || !canEdit}
          onChange={(e) => { setDraftBody(e.target.value); setNotice(null); }}
          rows={14}
          placeholder="Write your draft, or ask Lyra to draft it. It is saved to this workspace — never posted."
          aria-label="Draft"
          className={`w-full resize-y ag-glass rounded-2xl px-6 py-5 text-[15px] leading-[1.75] shadow-[inset_0_1px_0_rgba(255,255,255,0.04),0_30px_70px_-40px_rgba(0,0,0,0.95)] outline-none transition-[border-color,box-shadow] duration-200 hover:border-white/[0.1] focus:border-emerald-500/35  ${
            previewing ? "text-foreground/70" : "text-foreground/95"
          }`}
        />
      </section>

      {/* ── visual ──────────────────────────────────────────────────────── */}
      {!previewing && (
        <section className="mt-6">
          <div className="flex items-center justify-between">
            <p className="text-[12px] font-medium text-[var(--ag-fg-3)]">Visual</p>
            {readyAssets.length > 1 && <span className="text-[12px] text-[var(--ag-fg-3)]">{readyAssets.length} images · earlier ones kept</span>}
          </div>
          {visualFormat && strategy.visual_direction && (
            <p className="mt-1.5 text-[12.5px] text-[var(--ag-fg-3)]">
              <span className="text-foreground/70">Lyra's visual brief · </span>{strategy.visual_direction}
            </p>
          )}
          {current?.url ? (
            <img src={current.url} alt="Current image for this draft" loading="lazy"
              className="mt-3 w-full max-w-[420px] rounded-xl border border-white/[0.07] shadow-[0_24px_60px_-32px_rgba(0,0,0,0.95)]" />
          ) : (
            <div className="mt-3 flex max-w-[420px] items-center justify-between gap-3 rounded-xl border border-dashed border-[var(--ag-line-strong)] bg-[var(--ag-fill)] px-4 py-5">
              <span className="text-[13px] text-[var(--ag-fg-3)]">No visual yet.</span>
              <ActionButton onClick={() => run("image", onImage, "Image ready. The text is unchanged.")}
                disabled={!actions.image.enabled} busy={busy === "image"} icon={ImageIcon} title={actions.image.reason ?? undefined}>
                Generate image
              </ActionButton>
            </div>
          )}
        </section>
      )}

      {/* ── actions: one bar, the primary one obvious ───────────────────── */}
      <div className={`sticky bottom-3 z-10 mt-8 flex flex-wrap items-center gap-2 rounded-2xl px-3 py-2.5 ${GLASS_RAISED}`}>
        <ActionButton primary onClick={save} disabled={!actions.save.enabled} busy={busy === "save"} icon={Save}>
          Save
        </ActionButton>
        <ActionButton onClick={() => run("text", onWriteText, "Lyra wrote a new version. The previous one is kept.")}
          disabled={!actions.writeText.enabled} busy={busy === "text"}
          icon={(item.body ?? "").trim() ? RefreshCw : PenLine} title={actions.writeText.reason ?? undefined}>
          {actions.writeText.label}
        </ActionButton>
        {readyAssets.length > 0 && (
          <ActionButton onClick={() => run("image", onImage, "New image ready. The text is unchanged; earlier images are kept.")}
            disabled={!actions.image.enabled} busy={busy === "image"} icon={ImageIcon} title={actions.image.reason ?? undefined}>
            {actions.image.label}
          </ActionButton>
        )}
        {item.status !== "archived" && (
          <ActionButton onClick={() => run("approve", () => onApprove(accepted), "Approved. Nothing is posted — publish it yourself.")}
            disabled={!actions.approve.enabled} busy={busy === "approve"} icon={Check} title={actions.approve.reason ?? undefined}>
            Approve
          </ActionButton>
        )}
        <ActionButton onClick={() => void copy(shownBody)} disabled={!shownBody.trim()} icon={Copy}>Copy</ActionButton>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button aria-label="More actions" className="ml-auto inline-flex h-8 w-8 items-center justify-center rounded-lg border border-transparent text-[var(--ag-fg-3)] hover:border-white/[0.08] hover:bg-white/[0.04] hover:text-foreground">
              <MoreHorizontal className="h-4 w-4" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {item.status !== "archived" ? (
              <DropdownMenuItem disabled={!actions.archive.enabled}
                onSelect={() => run("archive", onArchive, "Archived. Its versions and images stay in History.")}>
                <Archive className="mr-2 h-3.5 w-3.5" /> Archive
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem disabled={!actions.restore.enabled}
                onSelect={() => run("restore", onRestore, "Restored to drafts.")}>
                <RotateCcw className="mr-2 h-3.5 w-3.5" /> Restore
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
        <div className="basis-full px-1 text-[12px] empty:-mt-2" aria-live="polite">
          {actions.writeText.reason && (dirtyBody || dirtyBrief) && !previewing && (
            <p className="text-[var(--ag-fg-3)]">{actions.writeText.reason}</p>
          )}
          {!canEdit && <p className="text-[var(--ag-fg-3)]">{VIEWER_REASON}</p>}
          {canEdit && actions.approve.reason && !dirtyBody && !previewing && <p className="text-[var(--ag-fg-3)]">{actions.approve.reason}</p>}
          {notice && !error && <p className="text-emerald-300/85">{notice}</p>}
          {error && <p className="text-amber-300/90">{error}</p>}
        </div>
      </div>
    </article>
  );
}

function subjectText(s: SignalSubject): string {
  const base = { competitor: "Competitor", external_company: "Company", market: "Market trend", external: "External" }[s.relationship];
  return s.name ? `${base} · ${s.name}` : base;
}

function Finding({ finding, label, children }: { finding: ContentFinding; label: string; children?: React.ReactNode }) {
  return (
    <div className="flex items-start gap-2 rounded-lg bg-amber-500/[0.07] px-3 py-2 text-[12.5px] text-amber-200/90 shadow-[inset_0_0_0_1px_rgba(245,158,11,0.22)]">
      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
      <div className="min-w-0">
        <p><span className="font-medium">{label}: </span>{finding.message}</p>
        {finding.excerpt && <p className="mt-0.5 text-foreground/70">“{finding.excerpt}”</p>}
        {children}
      </div>
    </div>
  );
}

function Dot() { return <span className="h-0.5 w-0.5 shrink-0 rounded-full bg-muted-foreground/40" aria-hidden />; }

function StatusText({ status }: { status: string }) {
  const tone = status === "approved" ? "text-emerald-300/85" : status === "archived" ? "text-[var(--ag-fg-3)]" : "text-foreground/80";
  return <span className={tone}>{STATUS_LABEL[status] ?? status}</span>;
}

function Field({ label, value, onChange, placeholder }: {
  label: string; value: string; onChange: (v: string) => void; placeholder: string;
}) {
  return (
    <label className="block">
      <span className="text-[12px] text-[var(--ag-fg-3)]">{label}</span>
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder}
        className="mt-1.5 w-full rounded-lg border border-white/10 bg-black/25 px-3 py-2 text-[13.5px] text-foreground/90 outline-none transition-colors placeholder:text-[var(--ag-fg-3)] hover:border-white/[0.14] focus:border-emerald-500/35 focus:ring-1 focus:ring-primary/30" />
    </label>
  );
}

function ActionButton({ children, onClick, disabled, busy, icon: Icon, primary, title }: {
  children: React.ReactNode; onClick: () => void; disabled?: boolean; busy?: boolean;
  icon: React.ComponentType<{ className?: string }>; primary?: boolean; title?: string;
}) {
  return (
    <button onClick={onClick} disabled={disabled} title={title}
      className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[13px] font-medium transition-all duration-200 disabled:cursor-not-allowed ${
        primary
          ? PRIMARY_BUTTON
          : SECONDARY_BUTTON
      }`}>
      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Icon className="h-3.5 w-3.5" />}
      {children}
    </button>
  );
}

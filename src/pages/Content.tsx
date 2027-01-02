// CONTENT — the Studio.
//
// One workflow, left to right:
//
//   SOURCES            CONTENT STUDIO                  SCRIBE / HISTORY
//   Drafts             strategy · hook · draft ·       contextual revisions,
//   For You            visual · save / regenerate /    Ask Scribe, this draft's
//   Trends             approve                         versions and images
//   Comments
//   Ideas
//
// Find a source → create → edit → generate a visual → approve.
//
// Everything persisted is read through the canonical Content objects —
// `content_item`, its immutable versions, `content_asset` — and every write goes
// through `contentService`, which reaches Scribe on the one generation path
// (Company Brain, model ledger and spend controls on the server). The page holds
// only an unsaved editing buffer. The open draft is in the URL, so a reload
// reopens exactly what is saved.

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Plus, PanelLeft, PanelRightOpen, FileText, PenLine } from 'lucide-react';
import { useWorkspace } from '@/contexts/WorkspaceContext';
import { useSignalFeed } from '@/hooks/useSignalFeed';
import { useContentItems } from '@/hooks/useContentItems';
import type { ContentItem } from '@/lib/content/contentItems';
import { generateContentDraft } from '@/lib/content/generateContentDraft';
import { listContentItemVersions, type ContentFormat, type ContentItemVersion } from '@/lib/content/contentItems';
import {
  buildContentInstruction, type ContentBriefFields, type InstructionInput, type MarketContextSignal,
} from '@/lib/content/contentInstruction';
import type { ContentFormatKind } from '../../supabase/functions/_shared/contentFormats';
import {
  regenerateContentText, draftContentText, reviseContentText, generateContentImage, getContentAssets, signedAssetUrl,
  changeContentFormat, changeContentAngle,
  saveContentEdit, saveContentBrief, approveContent, archiveContent, restoreContent, signalForItem,
  getContentApprovals, type ContentApprovalRow, type ContentResult,
} from '@/lib/content/contentService';
import { forYou } from '@/lib/content/contentStudioModel';
import { checkContentItem, ContentReviewError, type ContentFinding, type PastedPost } from '@/lib/content/contentReview';
import { useWorkspaceRole } from '@/hooks/useWorkspaceRole';
import { canBrain } from '@/lib/brainRole';
import { toast } from 'sonner';
import { useSignalReviews } from '@/hooks/useSignalReviews';
import { sendAgentCommand } from '@/lib/agentCommand';
import { postDraftOutputs, commentDraftOutputs, commentDraftRows } from '@/lib/contentBuckets';
import type { FeedSignal } from '@/lib/signalFeedModel';
import { signalContentSource, buildSignalContextMetadata } from '@/lib/signalIdeaActions';
import ReplyComposer from '@/components/content/ReplyComposer';
import ContentComposer, { type ComposerSubmission } from '@/components/content/ContentComposer';
import ContentStudioEditor, { type StudioAsset } from '@/components/content/ContentStudioEditor';
import ContentSourcesPanel, { type SourceNav, type CommentSource } from '@/components/content/ContentSourcesPanel';
import TopicResearch from '@/components/content/TopicResearch';
import ScribePanel from '@/components/content/ScribePanel';
import { useDepartmentAgentStatus } from '@/hooks/useDepartmentAgentStatus';
import SourcePreview from '@/components/content/SourcePreview';
import { PRIMARY_BUTTON, SECONDARY_BUTTON } from '@/components/content/studioStyles';
import { resolveAgent } from '@/lib/agentResolver';
import DepartmentHeader, { DEPT_ACTION, HeaderMetrics } from '@/components/layout/department/DepartmentHeader';
import AskAgent from '@/components/agents/AskAgent';
import { askStarter } from '@/lib/agentExperience/asks';
import DepartmentEmptyState from '@/components/layout/department/DepartmentEmptyState';

/**
 * A `content_item` in the shape the legacy saved_outputs readers use, so an
 * older read-only draft and a canonical one can be told apart by one lookup.
 */
function contentItemAsOutput(item: ContentItem) {
  return {
    id: item.id,
    type: 'content_draft',
    title: item.title,
    body: item.body,
    created_at: item.created_at,
    raw: { subtype: item.format, status: item.status, source: item.source, ...item.metadata } as Record<string, unknown>,
  };
}

/** A failed action, with the server's sentence and any text that must not be lost. */
function failure(res: Pick<ContentResult, 'error' | 'message' | 'unsavedText'>, fallback: string): Error {
  return Object.assign(new Error(res.message ?? res.error ?? fallback), { unsavedText: res.unsavedText ?? null });
}

/** Small screens show one area at a time. */
type Pane = 'sources' | 'studio' | 'scribe';

const SCRIBE_COLLAPSED_KEY = 'agentory.content.scribeCollapsed';
const readScribeCollapsed = () => { try { return localStorage.getItem(SCRIBE_COLLAPSED_KEY) === '1'; } catch { return false; } };

export default function Content() {
  const { workspaceId } = useWorkspace();
  // The content writer's live state. Content drafts run as backend agent
  // `scribe` (generateContentDraft), which the shared legacy map attributes to
  // the same visual identity as the dashboard card — so both say the same word.
  const scribeStatus = useDepartmentAgentStatus(workspaceId, 'scribe');
  const { savedOutputs, drafts, signals, loading } = useSignalFeed(workspaceId);
  const {
    items: contentItems, create: createContentDraft, reload: reloadContentDrafts,
    loading: draftsLoading, error: draftsError,
  } = useContentItems(workspaceId);
  const { reviewsBySignal } = useSignalReviews(workspaceId);
  // A viewer reads and copies. The server and the database enforce it; this only avoids dead buttons.
  const { role, loading: roleLoading } = useWorkspaceRole();
  const canEdit = canBrain(role, 'edit');

  // THE OPEN DRAFT LIVES IN THE URL — a reload reopens the same persisted item.
  const [params, setParams] = useSearchParams();
  const openDraftId = params.get('item');
  const setOpenDraftId = useCallback((id: string | null) => {
    setParams((p) => { const n = new URLSearchParams(p); if (id) n.set('item', id); else n.delete('item'); return n; }, { replace: true });
  }, [setParams]);

  const [nav, setNav] = useState<SourceNav>('drafts');
  const [pane, setPane] = useState<Pane>('studio');
  const [selectedSignal, setSelectedSignal] = useState<FeedSignal | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [startIdea, setStartIdea] = useState('');
  const [replyOpen, setReplyOpen] = useState(false);
  const [versions, setVersions] = useState<ContentItemVersion[]>([]);
  const [previewVersion, setPreviewVersion] = useState<ContentItemVersion | null>(null);
  const [editorDirty, setEditorDirty] = useState(false);
  const [scribeCollapsed, setScribeCollapsed] = useState(readScribeCollapsed);
  const [scribeOverlay, setScribeOverlay] = useState(false);
  const [lostText, setLostText] = useState<string | null>(null);

  const toggleScribe = useCallback(() => {
    setScribeCollapsed((v) => {
      try { localStorage.setItem(SCRIBE_COLLAPSED_KEY, v ? '0' : '1'); } catch { /* per-viewer convenience only */ }
      return !v;
    });
  }, []);

  // ---- data (all real) ------------------------------------------------------

  // Persisted content items first, then any legacy content-shaped saved_outputs
  // (read-only, never written).
  const posts = useMemo(
    () => [...contentItems.map(contentItemAsOutput), ...postDraftOutputs(savedOutputs)],
    [contentItems, savedOutputs],
  );

  const commentSources: CommentSource[] = useMemo(() => [
    // CANONICAL FIRST. Engagement comments are `content_item` rows, one per post.
    ...contentItems.filter((it) => it.format === 'linkedin_comment' && it.status !== 'archived').map((it) => ({
      id: it.id, title: it.title ?? 'Comment draft', status: it.status, preview: it.body || undefined, canonical: true,
    })),
    ...commentDraftRows(drafts).map((d) => ({
      id: d.id, title: d.subject ?? 'Comment draft', status: d.status, preview: d.body ?? undefined, canonical: false,
    })),
    ...commentDraftOutputs(savedOutputs).map((o) => ({
      id: o.id, title: o.title ?? 'Comment draft', status: (o.raw as { status?: string } | null)?.status ?? 'draft',
      preview: o.body ?? undefined, canonical: false,
    })),
  ], [contentItems, drafts, savedOutputs]);

  const contentSignals = useMemo(() => {
    const KEEP = ['news', 'funding', 'hiring', 'launch', 'product', 'post', 'engagement', 'competitor'];
    return signals
      .filter((s) => KEEP.some((k) => (s.signal_type ?? '').toLowerCase().includes(k)))
      .filter((s) => reviewsBySignal[s.id]?.status !== 'ignored')
      .slice(0, 10);
  }, [signals, reviewsBySignal]);
  const forYouSignals = useMemo(() => forYou(contentSignals), [contentSignals]);
  const savedIdeas = useMemo(
    () => signals.filter((s) => reviewsBySignal[s.id]?.status === 'saved'),
    [signals, reviewsBySignal],
  );

  const stats = {
    trends: contentSignals.length,
    drafts: contentItems.filter((it) => it.status === 'draft').length,
    awaiting: contentItems.filter((it) => it.status === 'draft' && (it.body ?? '').trim()).length,
    approved: contentItems.filter((it) => it.status === 'approved').length,
  };

  // A count that has not loaded is shown as a dash, never as zero.
  const known = (n: number) => (loading ? null : n);
  const knownDrafts = (n: number) => (draftsLoading || draftsError ? null : n);
  const lyra = resolveAgent('lyra');

  // ---- opening things -------------------------------------------------------

  const openInStudio = useCallback((id: string) => {
    setSelectedSignal(null);
    setPreviewVersion(null);
    setOpenDraftId(id);
    setPane('studio');
  }, [setOpenDraftId]);

  const selectSignal = useCallback((s: FeedSignal) => {
    setOpenDraftId(null);
    setPreviewVersion(null);
    setSelectedSignal(s);
    setPane('studio');
  }, [setOpenDraftId]);

  // ── ONE WAY TO START A DRAFT ───────────────────────────────────────────
  //
  // The composer and a signal card both land here: the typed brief (goal or
  // signal, who it happened to, market context, the Company Brain switch, and a
  // format that is Auto unless the user forced one), the canonical row first,
  // then Scribe. Scribe decides the strategy and the format; the page never
  // asks for them.
  const startDraft = useCallback(async (i: {
    surface: ContentFormat;
    idea: string;
    signal: FeedSignal | null;
    contentFormat?: ContentFormatKind | 'auto';
    useMarketSignals?: boolean;
    useCompanyBrain?: boolean;
    /** The pasted post this answers. Kept on the draft; the server quotes it to Lyra from there. */
    post?: PastedPost;
  }): Promise<{ ok: boolean; error?: string }> => {
    if (!workspaceId) return { ok: false, error: 'No workspace' };
    // ONLY A CANONICAL SIGNAL IS A SIGNAL SOURCE. A legacy-only feed row has no
    // `signal_events` row for the FK to point at, so it becomes an idea about
    // that signal, with where it came from kept on the row — never a fake FK.
    const source = i.signal ? signalContentSource(i.signal) : null;
    // MARKET CONTEXT is other companies' news, each with its own owner — never
    // the signal the draft is about, never more than a few.
    const marketSignals: MarketContextSignal[] = i.useMarketSignals && !i.signal
      ? forYouSignals.slice(0, 3).map((sg) => {
        const subject = signalContentSource(sg).subject;
        return { title: sg.title, relationship: subject?.relationship ?? 'external', name: subject?.name ?? null };
      })
      : [];
    const briefInput: InstructionInput = {
      format: i.surface,
      sourceType: source ? source.source_type : 'idea',
      idea: i.idea,
      signalTitle: i.signal?.title ?? null,
      // WHO IT HAPPENED TO travels with the brief — for a legacy signal too.
      signalSubject: source?.subject ?? null,
      fields: null,
      contentFormat: i.contentFormat ?? 'auto',
      marketSignals,
      useCompanyBrain: i.useCompanyBrain !== false,
      ...(i.post ? { suppliedPost: i.post } : {}),
    };
    const instruction = buildContentInstruction(briefInput);
    const item = await createContentDraft({
      title: i.signal ? i.signal.title : i.post ? `Reply: ${i.post.text.replace(/\s+/g, ' ').slice(0, 72)}` : (i.idea.slice(0, 80) || 'New content'),
      format: i.surface,
      source: 'content_surface',
      source_type: briefInput.sourceType,
      source_signal_id: source ? source.source_signal_id : null,
      body: '',
      metadata: {
        brief: instruction, brief_input: briefInput,
        topic: i.idea || i.signal?.title || null, ...(source?.metadata ?? {}),
      },
    });
    if (!item) return { ok: false, error: canEdit ? 'Could not create the draft' : 'Only an owner, admin or editor can create content' };
    openInStudio(item.id);
    const forced = briefInput.contentFormat && briefInput.contentFormat !== 'auto' ? briefInput.contentFormat : null;
    const res = await generateContentDraft({
      contentItemId: item.id, workspaceId, instruction, format: i.surface,
      topic: i.idea || i.signal?.title || null,
      // Scribe's related signals are canonical ids only, like the FK.
      relatedSignalIds: source?.source_signal_id ? [source.source_signal_id] : [],
      baseVersionId: item.current_version_id,
      contentFormat: forced,
      useCompanyBrain: briefInput.useCompanyBrain !== false,
    });
    await reloadContentDrafts();
    // The draft exists either way; only the generation can fail.
    if (res.ok) return { ok: true };
    // Lyra wrote it but it could not be saved: the page keeps the text on screen to copy.
    if (res.unsavedText) setLostText(res.unsavedText);
    return { ok: false, error: res.message ?? res.error ?? 'Lyra could not write this draft' };
  }, [workspaceId, createContentDraft, reloadContentDrafts, openInStudio, forYouSignals, canEdit]);

  // SIGNAL -> CONTENT: Scribe decides what it becomes. A comment is only ever a
  // reply, so it stays an explicit, separate choice.
  const turnSignalInto = useCallback(async (kind: 'post' | 'comment', sg: FeedSignal) => {
    const res = await startDraft({
      surface: kind === 'comment' ? 'linkedin_comment' : 'linkedin_post',
      idea: '', signal: sg,
    });
    if (!res.ok) toast.error(res.error ?? 'Lyra could not write this draft');
  }, [startDraft]);

  // ── THE OPEN DRAFT ────────────────────────────────────────────────────
  //
  // Versions and assets for the open draft only, through the service. Images
  // are shown from SIGNED urls minted here and never stored — the bucket is
  // private because a draft is unpublished work.
  const [studioAssets, setStudioAssets] = useState<StudioAsset[]>([]);

  const loadAssets = useCallback(async () => {
    if (!openDraftId) { setStudioAssets([]); return; }
    const { assets } = await getContentAssets(openDraftId);
    const signed = await Promise.all(assets.map(async (a) => ({
      ...a,
      url: a.status === 'ready' && a.storage_path ? (await signedAssetUrl(a.storage_path)).url : null,
    })));
    setStudioAssets(signed);
  }, [openDraftId]);

  const loadVersions = useCallback(async () => {
    if (!openDraftId) { setVersions([]); return; }
    const { versions: rows } = await listContentItemVersions(openDraftId);
    setVersions(rows);
  }, [openDraftId]);

  useEffect(() => { void loadAssets(); void loadVersions(); setPreviewVersion(null); }, [loadAssets, loadVersions]);

  const studioItem = useMemo(
    () => (openDraftId ? contentItems.find((it) => it.id === openDraftId) ?? null : null),
    [openDraftId, contentItems],
  );

  // A LEGACY saved_outputs draft has nothing to save back to, so it opens
  // read-only; every action needs a real content_item.
  const legacyOpen = useMemo(
    () => (openDraftId && !contentItems.some((it) => it.id === openDraftId)
      ? posts.find((p) => p.id === openDraftId) ?? null : null),
    [openDraftId, contentItems, posts],
  );

  // WHOSE NEWS IT IS, read from the signal row for the open draft.
  const [studioSignal, setStudioSignal] = useState<Awaited<ReturnType<typeof signalForItem>>>(null);
  useEffect(() => {
    let live = true;
    const id = studioItem?.source_type === 'signal' ? studioItem.source_signal_id : null;
    if (!id) { setStudioSignal(null); return; }
    void signalForItem(id).then((s) => { if (live) setStudioSignal(s); });
    return () => { live = false; };
  }, [studioItem?.source_type, studioItem?.source_signal_id]);

  // THE CHECKS ON THE SAVED TEXT, asked again whenever the version changes. No model is called.
  const [findings, setFindings] = useState<ContentFinding[] | null>(null);
  const [approvals, setApprovals] = useState<ContentApprovalRow[]>([]);
  const reviewId = studioItem?.id ?? null;
  const reviewVersion = studioItem?.current_version_id ?? null;
  const reviewStatus = studioItem?.status ?? null;
  useEffect(() => {
    let live = true;
    setFindings(null);
    setApprovals([]);
    if (!reviewId || !workspaceId) return;
    void getContentApprovals(reviewId).then((a) => { if (live) setApprovals(a); });
    if (reviewVersion && reviewStatus === 'draft') {
      void checkContentItem(workspaceId, reviewId).then((c) => {
        if (live && c.ok && c.versionId === reviewVersion) setFindings(c.findings);
      });
    }
    return () => { live = false; };
  }, [reviewId, reviewVersion, reviewStatus, workspaceId]);

  /** After any write: re-read the row, its versions and its assets — the server is the writer. */
  const refreshStudio = useCallback(async () => {
    await reloadContentDrafts();
    await loadVersions();
    await loadAssets();
  }, [reloadContentDrafts, loadVersions, loadAssets]);

  // EVERY STUDIO ACTION GOES THROUGH THE SERVICE, and throws its real reason so
  // the editor can show it — a spend-ceiling refusal and a provider failure are
  // different facts.
  const studioHandlers = studioItem && workspaceId ? {
    onSave: async ({ body, fields }: { body?: string; fields?: ContentBriefFields }) => {
      if (fields) {
        const r = await saveContentBrief(studioItem, fields);
        if (!r.ok) throw new Error(r.error ?? 'Could not save the brief');
      }
      if (body !== undefined) {
        // A person's edit: a new version, recorded as `manual_edit`, no model.
        const r = await saveContentEdit(studioItem.id, { body });
        if (!r.ok) throw new Error(r.error ?? 'Could not save');
      }
      await refreshStudio();
    },
    onWriteText: async () => {
      // Text only. The image pointer is not touched, so the picture stays.
      const res = (studioItem.body ?? '').trim()
        ? await regenerateContentText(workspaceId, studioItem)
        : await draftContentText(workspaceId, studioItem);
      if (!res.ok) throw failure(res, 'Lyra could not write this draft');
      await refreshStudio();
    },
    // Scribe's decision, overridden by the user — a new version either way.
    onChangeFormat: async (format: ContentFormatKind | 'auto') => {
      const res = await changeContentFormat(workspaceId, studioItem, format);
      if (!res.ok) throw failure(res, 'Lyra could not remake this draft');
      await refreshStudio();
    },
    onChangeAngle: async (angle: string) => {
      const res = await changeContentAngle(workspaceId, studioItem, angle);
      if (!res.ok) throw failure(res, 'Lyra could not rewrite this draft');
      await refreshStudio();
    },
    onImage: async () => {
      // Image only. A new asset and a moved pointer; the text is not touched.
      const res = await generateContentImage(workspaceId, studioItem.id, studioItem.current_version_id);
      if (!res.ok) throw new Error(res.error ?? 'Could not generate an image');
      await refreshStudio();
    },
    onApprove: async (acknowledged: string[]) => {
      const res = await approveContent(studioItem, acknowledged);
      if (!res.ok) {
        if (res.review) throw new ContentReviewError(res.review);
        throw new Error(res.message ?? res.error ?? 'Could not approve');
      }
      await refreshStudio();
    },
    onArchive: async () => {
      const res = await archiveContent(studioItem.id);
      if (!res.ok) throw new Error(res.error ?? 'Could not archive');
      await refreshStudio();
    },
    onRestore: async () => {
      const res = await restoreContent(studioItem.id);
      if (!res.ok) throw new Error(res.error ?? 'Could not restore');
      await refreshStudio();
    },
  } : null;

  /** Scribe's contextual revisions — the same one generation path, a new version each. */
  const onRevise = useCallback(async (revision: string) => {
    if (!studioItem || !workspaceId) throw new Error('Open a draft first');
    const res = await reviseContentText(workspaceId, studioItem, revision);
    if (!res.ok) {
      if (res.unsavedText) setLostText(res.unsavedText);
      throw failure(res, 'Lyra could not revise this draft');
    }
    await refreshStudio();
  }, [studioItem, workspaceId, refreshStudio]);

  const scribe = (
    <ScribePanel status={scribeStatus}
      collapsed={scribeCollapsed}
      onToggle={toggleScribe}
      item={studioItem}
      dirty={editorDirty}
      canEdit={canEdit}
      versions={versions}
      assets={studioAssets}
      previewId={previewVersion?.id ?? null}
      onPreview={setPreviewVersion}
      onRevise={onRevise}
      onImage={async () => { if (!studioHandlers) throw new Error('Open a draft first'); await studioHandlers.onImage(); }}
    />
  );

  // ---- render ----------------------------------------------------------------

  return (
    <div className="relative flex h-[calc(100dvh-168px)] min-h-[560px] flex-col overflow-hidden md:-mb-12 md:h-dvh">
      {/* The shared workspace header and counts, at the same gutter as Signals and the Lead Library. */}
      <div className="ws-page shrink-0 !max-w-none border-b border-[var(--ag-hairline)] !pb-4">
        <DepartmentHeader
          title="Content"
          description="Draft, review and refine posts and replies."
          agent={{ name: 'Lyra', role: 'Content & Marketing', image: lyra.image, status: scribeStatus }}
          actions={
            <>
              <button onClick={() => setScribeOverlay(true)} className={`${SECONDARY_BUTTON} !hidden lg:!inline-flex xl:!hidden`} aria-haspopup="dialog"><PanelRightOpen aria-hidden /> Open Lyra</button>
              <button onClick={() => setCreateOpen(true)} disabled={!canEdit} title={!canEdit && !roleLoading ? 'Only an owner, admin or editor can create content' : undefined} className={PRIMARY_BUTTON}><Plus aria-hidden /> New content</button>
            </>
          }
        />
        <HeaderMetrics label="Content counts" items={[
          { label: 'Trends', value: known(stats.trends) }, { label: 'Drafts', value: knownDrafts(stats.drafts) },
          { label: 'Awaiting review', value: knownDrafts(stats.awaiting) }, { label: 'Approved', value: knownDrafts(stats.approved) },
        ]} />
      </div>

      {/* ── small screens: one area at a time ──────────────────────────── */}
      <div className="flex shrink-0 gap-1 border-b border-white/[0.06] px-4 lg:hidden" role="tablist" aria-label="Content areas">
        {([['sources', 'Sources', PanelLeft], ['studio', 'Studio', FileText], ['scribe', 'Lyra', PanelRightOpen]] as const).map(([id, label, Icon]) => (
          <button key={id} role="tab" aria-selected={pane === id} onClick={() => setPane(id)}
            className="ag-tab-line inline-flex flex-1 items-center justify-center gap-1.5 py-2.5 text-[12.5px] font-medium">
            <Icon className="h-3.5 w-3.5" /> {label}
            {pane === id && <span className="ag-tab-underline absolute inset-x-4 -bottom-px h-[2px] rounded-full" aria-hidden />}
          </button>
        ))}
      </div>

      <div className="flex min-h-0 flex-1">
        {/* ── SOURCES ─────────────────────────────────────────────────── */}
        <aside className={`${pane === 'sources' ? 'flex' : 'hidden'} w-full min-w-0 flex-col px-3 py-4 lg:flex lg:w-[284px] lg:shrink-0 lg:border-r lg:border-[var(--ag-line)]`}>
          <ContentSourcesPanel
            nav={nav}
            onNav={setNav}
            items={contentItems}
            openId={openDraftId}
            onOpenItem={openInStudio}
            forYou={forYouSignals}
            trends={contentSignals}
            ideas={savedIdeas}
            comments={commentSources}
            selectedSignalId={selectedSignal?.id ?? null}
            onSelectSignal={(s) => selectSignal(s as FeedSignal)}
            onNewIdea={() => setCreateOpen(true)}
            topicResearch={canEdit && workspaceId ? <TopicResearch workspaceId={workspaceId} onUse={(idea) => { setStartIdea(idea); setCreateOpen(true); }} /> : undefined}
            onAnswerPost={canEdit ? () => setReplyOpen(true) : undefined}
            loading={loading}
          />
        </aside>

        {/* ── CONTENT STUDIO — the dominant area ─────────────────────── */}
        <main className={`${pane === 'studio' ? 'block' : 'hidden'} min-w-0 flex-1 overflow-y-auto lg:block`}>
          <div className="mx-auto w-full max-w-[760px] px-5 py-7 lg:px-10 lg:py-9">
            {/* A FAILED LOAD IS NOT AN EMPTY LIST. */}
            {draftsError && (
              <p role="alert" className="mb-5 rounded-lg bg-amber-500/[0.07] px-3 py-2 text-[12.5px] text-amber-200/90">
                Your drafts could not be loaded. They are not lost.{' '}
                <button onClick={() => void reloadContentDrafts()} className="font-medium underline">Try again</button>
              </p>
            )}
            {lostText && (
              <section className="mb-5 ag-glass rounded-xl px-4 py-3.5" aria-label="Unsaved text from Lyra">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[12.5px] font-medium text-foreground/85">Lyra wrote this, but it was not saved. Copy it to keep it.</p>
                  <button onClick={() => setLostText(null)} className="text-[12px] text-[var(--ag-fg-3)] hover:text-foreground">Dismiss</button>
                </div>
                <p className="mt-2 max-h-64 select-all overflow-y-auto whitespace-pre-wrap text-[13px] leading-relaxed text-foreground/85">{lostText}</p>
              </section>
            )}
            {studioItem && studioHandlers ? (
              <ContentStudioEditor
                item={studioItem}
                versions={versions}
                assets={studioAssets}
                signal={studioSignal}
                preview={previewVersion}
                onExitPreview={() => setPreviewVersion(null)}
                onDirtyChange={setEditorDirty}
                canEdit={canEdit}
                findings={findings}
                approvals={approvals}
                {...studioHandlers}
              />
            ) : selectedSignal ? (
              <SourcePreview
                signal={selectedSignal}
                onCreate={(kind) => turnSignalInto(kind, selectedSignal)}
                onAskPilot={async (text) => {
                  // THE PROVEN CHAT PATH: the signal's id as metadata, verified
                  // by Pilot against the workspace — never a title in a sentence.
                  const ok = await sendAgentCommand(`Context: Signal: ${selectedSignal.title}. ${text}`, {
                    success: 'Sent to Orion',
                    action_source: 'content_copilot',
                    metadata: buildSignalContextMetadata(selectedSignal),
                  });
                  if (!ok) throw new Error("Couldn't reach Orion. Open the chat and try again.");
                }}
              />
            ) : legacyOpen ? (
              <article>
                <p className="text-[12px] text-[var(--ag-fg-3)]">Earlier draft · read-only</p>
                <h2 className="mt-2 text-[20px] font-semibold text-foreground">{legacyOpen.title ?? 'Untitled'}</h2>
                <p className="mt-5 whitespace-pre-wrap text-[15px] leading-[1.7] text-foreground/85">{legacyOpen.body}</p>
                <p className="mt-6 text-[12px] text-[var(--ag-fg-3)]">Written before drafts were versioned. It can be read, not edited.</p>
              </article>
            ) : (
              <EmptyStudio onNew={() => setCreateOpen(true)} onSources={() => { setNav('foryou'); setPane('sources'); }} />
            )}
          </div>
        </main>

        {/* ── SCRIBE / HISTORY: inline on wide screens ───────────────── */}
        <div className="hidden min-h-0 xl:flex">{scribe}</div>
        {/* medium screens: a drawer over the Studio, opened from the header */}
        {scribeOverlay && (
          <div className="fixed inset-0 z-40 hidden lg:block xl:hidden" onClick={() => setScribeOverlay(false)}>
            <div className="absolute inset-0 bg-black/50" />
            <div className="absolute right-0 top-0 h-full bg-[var(--ag-graphite)] shadow-[-24px_0_48px_-24px_rgba(0,0,0,0.8)]" onClick={(e) => e.stopPropagation()}>
              <ScribePanel status={scribeStatus}
                collapsed={false}
                onToggle={() => setScribeOverlay(false)}
                item={studioItem}
                dirty={editorDirty}
                canEdit={canEdit}
                versions={versions}
                assets={studioAssets}
                previewId={previewVersion?.id ?? null}
                onPreview={setPreviewVersion}
                onRevise={onRevise}
                onImage={async () => { if (!studioHandlers) throw new Error('Open a draft first'); await studioHandlers.onImage(); }}
              />
            </div>
          </div>
        )}
        {/* small screens: its own pane */}
        <div className={`${pane === 'scribe' ? 'flex' : 'hidden'} min-h-0 w-full lg:hidden [&>aside]:w-full [&>aside]:border-l-0`}>
          <ScribePanel status={scribeStatus}
            collapsed={false}
            onToggle={() => setPane('studio')}
            item={studioItem}
            dirty={editorDirty}
            canEdit={canEdit}
            versions={versions}
            assets={studioAssets}
            previewId={previewVersion?.id ?? null}
            onPreview={(v) => { setPreviewVersion(v); if (v) setPane('studio'); }}
            onRevise={onRevise}
            onImage={async () => { if (!studioHandlers) throw new Error('Open a draft first'); await studioHandlers.onImage(); }}
          />
        </div>
      </div>

      {/* THE TYPED CREATION PATH. The draft row is created first, then Scribe is
          asked — so a failed model call leaves the user a draft to retry. */}
      <ContentComposer
        open={createOpen}
        onClose={() => { setCreateOpen(false); setStartIdea(''); }}
        initialIdea={startIdea}
        signals={contentSignals.map((sg) => ({
          id: sg.id, title: sg.title,
          signal_type: sg.signal_type, account_name: sg.account_name,
        }))}
        onSubmit={async (input: ComposerSubmission) => {
          const picked = input.signalId ? contentSignals.find((sg) => sg.id === input.signalId) ?? null : null;
          const res = await startDraft({
            surface: 'linkedin_post',
            idea: input.idea,
            signal: picked,
            contentFormat: input.format,
            useMarketSignals: input.useMarketSignals,
            useCompanyBrain: input.useCompanyBrain,
          });
          if (!res.ok) throw new Error(res.error ?? 'Lyra could not write this draft');
        }}
      />
      <ReplyComposer
        open={replyOpen}
        workspaceId={workspaceId}
        onClose={() => setReplyOpen(false)}
        onSubmit={async ({ post, idea }) => {
          const res = await startDraft({ surface: 'linkedin_comment', idea, signal: null, post });
          if (!res.ok) throw new Error(res.error ?? 'Lyra could not write this reply');
        }}
      />
    </div>
  );
}

function EmptyStudio({ onNew, onSources }: { onNew: () => void; onSources: () => void }) {
  return (
    <DepartmentEmptyState
      className="min-h-[420px]"
      size="lg"
      align="start"
      icon={PenLine}
      kicker="Content Studio"
      title="Pick something to work on"
      description="Open a draft, choose a source from For You or Trends, or start from your own idea. Lyra drafts it here for your review."
      actions={
        <>
          <button onClick={onNew} className={`${DEPT_ACTION} px-3.5 ${PRIMARY_BUTTON}`}>
            <Plus className="h-3.5 w-3.5" /> New content
          </button>
          <button onClick={onSources} className={`${DEPT_ACTION} ${SECONDARY_BUTTON}`}>
            Browse sources
          </button>
          <AskAgent agent="lyra" label="Ask Lyra for ideas" ask={() => askStarter('lyra', 'ideas', null)} />
        </>
      }
    />
  );
}

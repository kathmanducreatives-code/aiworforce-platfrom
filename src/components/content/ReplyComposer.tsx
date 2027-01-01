// ANSWER A POST — paste what somebody wrote, see whether it is worth answering, then have Lyra draft the reply.
//
// Agentory does not open LinkedIn. The person brings the text; the link is only kept so they can find the post again.
// The advice costs nothing and calls no model. Nothing is posted: the reply is a draft like any other.

import { useEffect, useState } from 'react';
import { Loader2, PenLine, X } from 'lucide-react';
import { assessPost, type PastedPost, type PostAssessment } from '@/lib/content/contentReview';

const VERDICT: Record<PostAssessment['verdict'], string> = {
  answer: 'Worth answering', maybe: 'Could be worth answering', skip: 'Better to leave this one',
};

export default function ReplyComposer({ open, workspaceId, onClose, onSubmit }: {
  open: boolean;
  workspaceId: string | null;
  onClose: () => void;
  /** Creates the draft and asks Lyra. Rejects on failure, and the window stays open. */
  onSubmit: (i: { post: PastedPost; idea: string }) => Promise<void>;
}) {
  const [text, setText] = useState('');
  const [role, setRole] = useState('');
  const [author, setAuthor] = useState('');
  const [url, setUrl] = useState('');
  const [date, setDate] = useState('');
  const [replies, setReplies] = useState('');
  const [idea, setIdea] = useState('');
  const [advice, setAdvice] = useState<PostAssessment | null>(null);
  const [anyway, setAnyway] = useState(false);
  const [busy, setBusy] = useState<'assess' | 'write' | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setText(''); setRole(''); setAuthor(''); setUrl(''); setDate(''); setReplies(''); setIdea('');
    setAdvice(null); setAnyway(false); setBusy(null); setError(null);
  }, [open]);
  // Advice is about exactly what was pasted. Change it, and the advice is gone.
  useEffect(() => { setAdvice(null); setAnyway(false); }, [text, role, author, url, date, replies]);

  if (!open) return null;
  const post = (): PastedPost => ({
    text: text.trim(), author: author.trim() || null, role: role.trim() || null, url: url.trim() || null, posted_at: date || null,
    replies: replies.split(/\n\s*\n/).map((r) => r.trim()).filter(Boolean), sensitive_ok: anyway,
  });
  const run = async (kind: 'assess' | 'write') => {
    if (busy || !workspaceId) return;
    setBusy(kind); setError(null);
    try {
      if (kind === 'assess') setAdvice(await assessPost(workspaceId, post()));
      else { await onSubmit({ post: post(), idea: idea.trim() }); onClose(); }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That did not work. Please try again.');
    } finally { setBusy(null); }
  };
  const mustConfirm = !!advice && advice.verdict === 'skip';
  const field = 'ag-field w-full rounded-lg px-3 py-2 text-[13.5px] text-foreground placeholder:text-[var(--ag-fg-3)]';
  const label = 'mb-1 block text-[12.5px] font-medium text-foreground/85';

  return (
    <div className="ag-overlay fixed inset-0 z-[80] flex items-center justify-center p-4" onClick={busy ? undefined : onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="reply-title" onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => { if (e.key === 'Escape' && !busy) onClose(); }}
        className="ag-float ag-edge-light max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl p-6">
        <div className="mb-4 flex items-start justify-between">
          <div>
            <h3 id="reply-title" className="text-[19px] font-semibold tracking-[-0.015em] text-foreground">Answer a post</h3>
            <p className="mt-1 text-[13.5px] text-muted-foreground">Paste a post you have seen. Agentory does not open links, and nothing is posted for you.</p>
          </div>
          <button onClick={onClose} disabled={!!busy} aria-label="Close"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-[var(--ag-fill-hover)] hover:text-foreground disabled:opacity-40">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3">
          <div>
            <label className={label} htmlFor="reply-text">The post</label>
            <textarea id="reply-text" autoFocus rows={6} maxLength={3000} value={text} disabled={!!busy} onChange={(e) => setText(e.target.value)}
              placeholder="Paste the full text" className={`${field} resize-y leading-relaxed`} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div><label className={label} htmlFor="reply-role">Author's role (optional)</label>
              <input id="reply-role" value={role} disabled={!!busy} onChange={(e) => setRole(e.target.value)} placeholder="Head of operations" className={field} /></div>
            <div><label className={label} htmlFor="reply-author">Author's name (optional)</label>
              <input id="reply-author" value={author} disabled={!!busy} onChange={(e) => setAuthor(e.target.value)} className={field} /></div>
            <div><label className={label} htmlFor="reply-url">Link (optional)</label>
              <input id="reply-url" type="url" value={url} disabled={!!busy} onChange={(e) => setUrl(e.target.value)} className={field} /></div>
            <div><label className={label} htmlFor="reply-date">Posted on (optional)</label>
              <input id="reply-date" type="date" value={date} disabled={!!busy} onChange={(e) => setDate(e.target.value)} className={field} /></div>
          </div>
          <div>
            <label className={label} htmlFor="reply-replies">Replies already there (optional, leave an empty line between them)</label>
            <textarea id="reply-replies" rows={2} value={replies} disabled={!!busy} onChange={(e) => setReplies(e.target.value)} className={`${field} resize-y`} />
          </div>
          <div>
            <label className={label} htmlFor="reply-idea">What do you want to say? (optional)</label>
            <input id="reply-idea" value={idea} disabled={!!busy} onChange={(e) => setIdea(e.target.value)} placeholder="Something you have seen yourself" className={field} />
          </div>
        </div>

        {advice && (
          <section aria-label="Advice" aria-live="polite" className="mt-4 rounded-xl bg-[var(--ag-fill)] px-4 py-3 text-[13px] shadow-[inset_0_0_0_1px_var(--ag-line)]">
            <p className="font-medium text-foreground">{VERDICT[advice.verdict]}</p>
            <p className="mt-1 text-foreground/80">{advice.approach}</p>
            <List title="Why" items={[...advice.stops, ...advice.reasons.map((r) => r.says)]} />
            <List title="What we could not tell" items={advice.unsure} />
            {mustConfirm && (
              <label className="mt-3 flex items-start gap-2 text-foreground/90">
                <input type="checkbox" className="mt-0.5" checked={anyway} onChange={(e) => setAnyway(e.target.checked)} />
                I have read this and want to answer anyway.
              </label>
            )}
          </section>
        )}
        {error && <p role="alert" className="mt-3 text-[13px] text-amber-300/90">{error}</p>}

        <div className="mt-5 flex items-center justify-end gap-2">
          <button onClick={onClose} disabled={!!busy} className="ag-btn ag-btn-ghost h-9 rounded-lg px-3.5 text-[13.5px] disabled:opacity-40">Cancel</button>
          {advice
            ? (
              <button onClick={() => void run('write')} disabled={!!busy || (mustConfirm && !anyway)}
                className="ag-btn ag-btn-primary inline-flex h-9 items-center gap-1.5 rounded-lg px-4 text-[13.5px] font-medium disabled:cursor-not-allowed disabled:opacity-45">
                {busy === 'write' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <PenLine className="h-3.5 w-3.5" />}
                {busy === 'write' ? 'Lyra is writing…' : 'Draft a reply'}
              </button>
            )
            : (
              <button onClick={() => void run('assess')} disabled={!!busy || !text.trim()}
                className="ag-btn ag-btn-primary inline-flex h-9 items-center gap-1.5 rounded-lg px-4 text-[13.5px] font-medium disabled:cursor-not-allowed disabled:opacity-45">
                {busy === 'assess' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Is it worth answering?
              </button>
            )}
        </div>
      </div>
    </div>
  );
}

function List({ title, items }: { title: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <div className="mt-2">
      <p className="text-[12px] text-[var(--ag-fg-3)]">{title}</p>
      <ul className="mt-0.5 list-disc space-y-0.5 pl-4 text-foreground/80">{items.map((x) => <li key={x}>{x}</li>)}</ul>
    </div>
  );
}

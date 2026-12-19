// Marks an ORION draft as TEXT ONLY: written in the chat, not sent, not
// published, not saved, and with campaign execution disabled. Rendered only
// when the server attached `metadata.orion_draft` (pilot-chat R1.1).
// UI-2: a quiet note with an "info" status, not a coloured pill.
import { PenLine } from 'lucide-react';
import { ORION_DRAFT_CHIP_TEXT, readOrionDraft } from '@/lib/chat/orionDraft';

export default function OrionDraftChip({ metadata }: { metadata: unknown }) {
  const d = readOrionDraft(metadata);
  if (!d) return null;
  return (
    <div
      className="mt-3 inline-flex max-w-full flex-wrap items-center gap-x-2 gap-y-0.5 rounded-lg px-3 py-1.5 text-[13px] text-[var(--ag-fg-2)] shadow-[inset_0_0_0_1px_var(--ag-hairline-strong)]"
      data-testid="orion-draft-chip"
      role="note"
    >
      <PenLine className="h-3.5 w-3.5 text-tone-info" aria-hidden />
      <span className="font-medium text-[var(--ag-fg)]">{d.labels.join(' · ')}</span>
      <span>— {ORION_DRAFT_CHIP_TEXT}</span>
    </div>
  );
}

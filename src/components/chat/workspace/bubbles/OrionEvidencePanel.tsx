// The evidence behind one ORION answer: what each [E#] in the reply refers to,
// where it came from, how old it is, and whether it is verified, single-source,
// stale or contradicted. Rendered only when the server attached evidence
// (AGENTORY_ORION_EVIDENCE_CONTEXT); otherwise nothing changes.
//
// Intelligence Chat UI-2: the approved "Sources" list — one row per record, the provenance as a
// semantic Status (positive / neutral / info / attention / negative / muted), source and age as
// metadata. Same reader (readOrionEvidence), same records, same caution count.
import '@/components/intelligence/intelligence.css';
import { useState } from 'react';
import { ChevronDown, ExternalLink } from 'lucide-react';
import { Status, type Tone } from '@/components/intelligence/primitives';
import { ageText, readOrionEvidence, type EvidenceTone } from '@/lib/chat/orionEvidence';

const TONE: Record<EvidenceTone, Tone> = {
  verified: 'positive',
  single: 'neutral',
  inference: 'info',
  stale: 'attention',
  contradicted: 'negative',
  unknown: 'muted',
};

export default function OrionEvidencePanel({ metadata }: { metadata: unknown }) {
  const rows = readOrionEvidence(metadata);
  const [open, setOpen] = useState(false);
  if (rows.length === 0) return null;
  const warn = rows.filter((r) => r.tone === 'stale' || r.tone === 'contradicted' || r.tone === 'single').length;
  return (
    <section className="ix-scope mt-4" data-testid="orion-evidence" aria-label="Evidence">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open}
        className="group/ev flex w-full flex-wrap items-center gap-x-2 gap-y-0.5 rounded-lg py-1.5 text-left text-[13px] text-[var(--ag-fg-2)] hover:text-[var(--ag-fg)]">
        <ChevronDown className={`h-3.5 w-3.5 transition-transform ${open ? '' : '-rotate-90'}`} aria-hidden />
        <span className="font-medium text-[var(--ag-fg)]">Sources</span>
        <span className="tabular-nums">{rows.length} record{rows.length === 1 ? '' : 's'}</span>
        {warn > 0 && <Status tone="attention">{warn} need{warn === 1 ? 's' : ''} caution</Status>}
        <span className="ml-auto text-[12px] text-[var(--ag-fg-3)]">Stored workspace records · no live web search</span>
      </button>
      {open && (
        <ol className="mt-1 divide-y divide-[var(--ag-hairline)] border-y border-[var(--ag-hairline)]" data-testid="orion-evidence-list">
          {rows.map((r) => (
            <li key={r.ref} className="py-3 text-[13.5px] leading-[1.55]" data-testid={`orion-evidence-${r.ref}`}>
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                <span className="font-mono text-[12px] text-[var(--ag-fg-3)]">{r.ref}</span>
                <span className="font-medium text-[var(--ag-fg)]">{r.subject}</span>
                <Status tone={TONE[r.tone]}>{r.label}</Status>
                {r.excludedBy && <Status tone="negative">Excluded: {r.excludedBy}</Status>}
              </div>
              <p className="mt-1 text-[var(--ag-fg-2)]">{r.content}</p>
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[12px] text-[var(--ag-fg-3)]">
                <span>{r.sourceType}</span>
                <span>{r.date ?? 'Undated'} · {ageText(r.ageDays)}</span>
                {r.sourceUrl ? (
                  <a href={r.sourceUrl} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 text-[var(--ag-fg-2)] hover:text-[var(--ag-fg)]">
                    {r.sourceHost ?? 'Source'} <ExternalLink className="h-3 w-3" aria-hidden />
                  </a>
                ) : r.sourceHost ? <span>{r.sourceHost}</span> : null}
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

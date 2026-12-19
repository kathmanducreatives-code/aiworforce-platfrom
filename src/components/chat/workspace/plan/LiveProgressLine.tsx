import { STAGE_LINE, LONG_RUNNING_NOTE, type WorkflowStageKey } from '@/lib/chat/progressCopy';

interface Props {
  stage: WorkflowStageKey;
  /** When true, also say that this step is taking longer than usual. */
  longRunning?: boolean;
}

/**
 * The live line under an active execution step: the stage the work is actually in, one quiet line.
 * Intelligence Chat UI-2: no rotating copy — a rotating sub-step reads as progress the backend never
 * reported. The pulse marks "live"; it stops under reduced motion.
 */
export default function LiveProgressLine({ stage, longRunning = false }: Props) {
  return (
    <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px] text-[var(--ag-fg-2)]" aria-live="polite" role="status">
      <span className="relative flex h-1.5 w-1.5 shrink-0" aria-hidden>
        <span className="absolute inline-flex h-full w-full rounded-full bg-tone-info/60 motion-safe:animate-ping" />
        <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-tone-info" />
      </span>
      <span className="text-[var(--ag-fg)]">{STAGE_LINE[stage] ?? STAGE_LINE.general}</span>
      {longRunning && <span className="text-[var(--ag-fg-3)]">· {LONG_RUNNING_NOTE}</span>}
    </div>
  );
}

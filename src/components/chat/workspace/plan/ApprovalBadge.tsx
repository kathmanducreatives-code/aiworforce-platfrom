import '@/components/intelligence/intelligence.css';
import type { DBApproval } from '@/lib/orchestration';
import { Status } from '@/components/intelligence/primitives';

/** Where an approval stands, as a semantic status (UI-2). "Review" opens the existing approval flow. */
export default function ApprovalBadge({ approval, onReview }: { approval?: DBApproval | null; onReview?: () => void }) {
  if (!approval) return <Status tone="attention">Approval required</Status>;
  if (approval.status === 'approved') return <Status tone="positive">Approved</Status>;
  if (approval.status === 'rejected') return <Status tone="negative">Rejected</Status>;
  return (
    <span className="inline-flex items-center gap-2">
      <Status tone="attention">Pending approval</Status>
      {onReview && (
        <button type="button" onClick={onReview}
          className="text-[12.5px] text-[var(--ag-fg)] underline decoration-[var(--ag-fg-4)] underline-offset-2 hover:decoration-current">
          Review
        </button>
      )}
    </span>
  );
}

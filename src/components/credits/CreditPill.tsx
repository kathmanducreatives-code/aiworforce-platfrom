import { useState } from 'react';
import { IconCredits } from '@/components/nav/NavIcons';
import { useCreditBalance } from '@/hooks/useCreditBalance';
import { formatCredits } from '@/lib/credits/ledger';
import CreditDrawer from './CreditDrawer';

interface Props {
  collapsed?: boolean;
}

export default function CreditPill({ collapsed }: Props) {
  const [open, setOpen] = useState(false);
  const { state, loading, refresh } = useCreditBalance();
  // A failed read is "unavailable", never a fabricated 0 / "Low".
  const known = typeof state?.credit_balance === 'number';
  const balance = known ? (state!.credit_balance as number) : 0;
  const low = known && balance < 20;
  const text = loading ? '…' : !known ? 'Credits unavailable' : low ? `Low · ${formatCredits(balance)} credits left` : `${formatCredits(balance)} credits`;

  return (
    <>
      {/* Account status, not a call to action — a quiet emerald-inked row in
          the sidebar's own system (nav/sidebar.css). */}
      <button
        type="button"
        onClick={() => setOpen(true)}
        data-tour="sidebar-credits"
        className={low ? 'sb__row sb__button sb__credits sb__credits--low' : 'sb__row sb__button sb__credits'}
        title={collapsed ? undefined : known ? `${formatCredits(balance)} credits remaining` : undefined}
        aria-label={collapsed ? (known ? `${formatCredits(balance)} credits remaining` : 'Credits unavailable') : undefined}
      >
        <IconCredits className="sb__icon" size={18} />
        <span className="sb__label sb__credits-value">
          {text}
        </span>
        {state?.billing_status === 'trial' && <span className="sb__credits-tag">Trial</span>}
      </button>
      <CreditDrawer open={open} onClose={() => { setOpen(false); refresh(); }} />
    </>
  );
}

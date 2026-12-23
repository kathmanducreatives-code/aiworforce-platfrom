import { useNavigate } from 'react-router-dom';
import { X, Sparkles, TrendingUp, Clock, ExternalLink } from 'lucide-react';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { useCreditBalance } from '@/hooks/useCreditBalance';
import { formatCredits } from '@/lib/credits/ledger';
import { getPlan } from '@/lib/pricing/plans';

interface Props {
  open: boolean;
  onClose: () => void;
}

function relTime(iso: string): string {
  const d = Date.now() - new Date(iso).getTime();
  const m = Math.floor(d / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

export default function CreditDrawer({ open, onClose }: Props) {
  const { state, loading } = useCreditBalance();
  const navigate = useNavigate();
  const plan = getPlan(state?.plan_id ?? 'free_trial');
  // Unknown is not 0: the figures and the usage bar only render from a real balance.
  const known = typeof state?.credit_balance === 'number';
  const balance = known ? (state!.credit_balance as number) : 0;
  const allowance = state?.monthly_credit_allowance ?? plan.credits;
  const used = Math.max(0, allowance - balance);
  const pct = allowance > 0 ? Math.min(100, Math.round((used / allowance) * 100)) : 0;
  const resetDate = state?.current_period_end
    ? new Date(state.current_period_end).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
    : '—';
  const txns = (state?.transactions ?? []).slice(0, 12);

  return (
    <Sheet open={open} onOpenChange={(v) => !v && onClose()}>
      <SheetContent side="right" className="w-full sm:max-w-md bg-[#070708]/95 border-l border-white/[0.06] text-foreground overflow-y-auto">
        <SheetHeader className="text-left">
          <SheetTitle className="flex items-center gap-2 text-foreground">
            <Sparkles className="h-4 w-4 text-emerald-300" /> Credits
          </SheetTitle>
          <SheetDescription className="text-neutral-400 text-[13px]">
            Credits are used when your AI workforce runs real work. Confirmation cards always show the estimated credits first.
          </SheetDescription>
        </SheetHeader>

        <div className="mt-5 rounded-xl border border-white/[0.07] bg-white/[0.02] p-4">
          <div className="flex items-end justify-between gap-3">
            <div>
              <div className="text-[length:var(--ag-type-decision)] uppercase tracking-[0.14em] font-mono text-[var(--ag-fg-3)]">Credits remaining</div>
              <div className="text-3xl font-semibold tabular-nums text-foreground">
                {loading || !known ? '—' : formatCredits(balance)}
              </div>
              <div className="text-[12px] text-neutral-400 mt-1">
                of {formatCredits(allowance)} monthly credits · next reset {resetDate}
              </div>
            </div>
            <div className="text-right">
              <div className="text-[length:var(--ag-type-decision)] uppercase tracking-[0.14em] font-mono text-[var(--ag-fg-3)]">Plan</div>
              <div className="text-[14px] font-semibold text-emerald-300">{plan.name}</div>
              <div className="text-[length:var(--ag-type-decision)] text-[var(--ag-fg-3)] capitalize">{state?.billing_status ?? 'trial'}</div>
            </div>
          </div>

          {known && !loading && (
            <>
              <div className="mt-4 h-2 rounded-full bg-white/[0.04] overflow-hidden">
                <div className="h-full bg-gradient-to-r from-white/[0.04] to-transparent" style={{ width: `${pct}%` }} />
              </div>
              <div className="mt-1.5 flex items-center justify-between text-[length:var(--ag-type-decision)] text-[var(--ag-fg-3)] tabular-nums">
                <span>{formatCredits(used)} credits used this period</span>
                <span>{pct}%</span>
              </div>
            </>
          )}
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2">
          <Button
            variant="default"
            className="bg-emerald-600 hover:bg-emerald-500"
            onClick={() => { onClose(); navigate('/settings/billing'); }}
          >
            <TrendingUp className="h-4 w-4 mr-1.5" /> Upgrade
          </Button>
          <Button
            variant="outline"
            className="border-white/10 bg-white/[0.02] hover:bg-white/[0.05]"
            onClick={() => { onClose(); navigate('/settings/billing'); }}
          >
            Buy more credits
          </Button>
        </div>
        <p className="mt-2 text-[length:var(--ag-type-decision)] text-[var(--ag-fg-3)]">
          Overage on {plan.name}: ${plan.overagePerCredit.toFixed(2)} per credit.
        </p>

        <div className="mt-6">
          <div className="flex items-center justify-between mb-2">
            <div className="text-[length:var(--ag-type-decision)] uppercase tracking-[0.14em] font-mono text-[var(--ag-fg-3)]">Recent credit activity</div>
            <button onClick={() => { onClose(); navigate('/settings/billing'); }} className="text-[length:var(--ag-type-decision)] text-emerald-300 inline-flex items-center gap-1 hover:underline">
              View all <ExternalLink className="h-3 w-3" />
            </button>
          </div>
          {txns.length === 0 ? (
            <div className="rounded-md border border-white/[0.06] bg-white/[0.02] p-4 text-[length:var(--ag-type-decision)] text-[var(--ag-fg-3)]">
              No credit activity yet. Credits will appear here after workflows run.
            </div>
          ) : (
            <div className="space-y-1.5">
              {txns.map((t) => {
                // Signed by the ledger, not re-derived here — deriving it from
                // the type in two views is how a new type rendered a charge as
                // a credit.
                const delta = t.delta_credits;
                const positive = delta > 0;
                return (
                  <div key={t.id} className="flex items-center gap-3 rounded-md border border-white/[0.05] bg-white/[0.015] px-3 py-2">
                    <div className="flex-1 min-w-0">
                      <div className="text-[length:var(--ag-type-decision)] text-foreground break-words">
                        {t.workflow_title || t.workflow_id || labelForType(t.transaction_type)}
                      </div>
                      <div className="text-[length:var(--ag-type-decision)] text-[var(--ag-fg-3)] flex items-center gap-1.5">
                        <Clock className="h-3 w-3" /> {relTime(t.created_at)} · {t.status.replace('_', ' ')}
                      </div>
                    </div>
                    <div className={`text-[13px] font-mono tabular-nums ${positive ? 'text-emerald-300' : 'text-neutral-300'}`}>
                      {positive ? '+' : ''}{delta}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <button onClick={onClose} className="absolute top-4 right-4 text-[var(--ag-fg-3)] hover:text-white" aria-label="Close">
          <X className="h-4 w-4" />
        </button>
      </SheetContent>
    </Sheet>
  );
}

function labelForType(t: string): string {
  switch (t) {
    case 'monthly_grant': return 'Monthly credit grant';
    case 'refund': return 'Refund';
    case 'partial_refund': return 'Partial refund';
    case 'overage_purchase': return 'Overage purchase';
    case 'manual_adjustment': return 'Adjustment';
    default: return t.replace('_', ' ');
  }
}

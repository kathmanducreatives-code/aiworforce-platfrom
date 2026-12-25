import { Check, RefreshCw, Sparkles } from 'lucide-react';

import { Button } from '@/components/ui/button';
import PageHeader from '@/components/shared/PageHeader';
import { useCreditBalance } from '@/hooks/useCreditBalance';
import { PRICING_PLANS, getPlan } from '@/lib/pricing/plans';
import { formatCredits } from '@/lib/credits/ledger';

function relTime(iso: string): string {
  const d = Date.now() - new Date(iso).getTime();
  const m = Math.floor(d / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

export default function SettingsBilling() {
  const { state, loading, refresh } = useCreditBalance();
  const plan = getPlan(state?.plan_id ?? 'free_trial');
  // A balance we could not read is unknown, not zero: never show a number we do not have.
  const known = typeof state?.credit_balance === 'number';
  const balance = known ? (state!.credit_balance as number) : 0;
  const allowance = state?.monthly_credit_allowance ?? plan.credits;
  const used = Math.max(0, allowance - balance);
  const pct = allowance > 0 ? Math.min(100, Math.round((used / allowance) * 100)) : 0;
  const txns = state?.transactions ?? [];

  return (
    <div className="min-h-screen w-full">
      <main className="max-w-[1280px] mx-auto px-6 lg:px-8 py-6 space-y-8">
        <PageHeader
          eyebrow="Settings · Billing"
          title="Billing & Credits"
          subtitle="Credits are used only when Agentory runs real work, and you see the estimate before anything starts. If a workflow returns partial results, you are charged for what it delivered."
        />

        {/* Plan & credits */}
        <section className="ag-glass rounded-2xl p-6" aria-labelledby="billing-plan">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="text-[length:var(--ag-type-decision)] font-semibold uppercase tracking-[0.14em] text-[var(--ag-fg-3)]">Current plan</div>
              <div id="billing-plan" className="mt-0.5 text-xl font-semibold text-foreground">{plan.name}</div>
              <div className="text-[13px] text-muted-foreground">{plan.description}</div>
              <div className="mt-1 text-[12px] capitalize text-[var(--ag-fg-3)]">Billing status: {state?.billing_status ?? 'trial'}</div>
            </div>
            <div className="text-right" aria-live="polite">
              <div className="text-[length:var(--ag-type-decision)] font-semibold uppercase tracking-[0.14em] text-[var(--ag-fg-3)]">Credits remaining</div>
              {loading ? (
                <div className="mt-1 ml-auto h-9 w-20 animate-pulse rounded-md bg-white/[0.06]" aria-label="Loading credits" />
              ) : known ? (
                <>
                  <div className="text-3xl font-semibold tabular-nums text-foreground">{formatCredits(balance)}</div>
                  <div className="text-[12px] text-[var(--ag-fg-3)]">
                    of {formatCredits(allowance)} monthly credits
                    {state?.current_period_end && (
                      <> · resets {new Date(state.current_period_end).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</>
                    )}
                  </div>
                </>
              ) : (
                <div className="mt-1 flex items-center justify-end gap-2 text-[13px] text-[var(--ag-attention)]">
                  Balance unavailable
                  <Button size="sm" variant="ghost" className="h-7 px-2 text-[12px]" onClick={() => void refresh()}>
                    <RefreshCw className="mr-1 h-3 w-3" /> Retry
                  </Button>
                </div>
              )}
            </div>
          </div>
          {known && !loading && (
            <>
              <div className="mt-5 h-2 overflow-hidden rounded-full bg-white/[0.05]" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Credits used this period">
                <div className="h-full bg-[var(--ag-primary)]" style={{ width: `${pct}%` }} />
              </div>
              <div className="mt-2 flex items-center justify-between text-[12px] tabular-nums text-[var(--ag-fg-3)]">
                <span>{formatCredits(used)} credits used this period</span>
                <span>{pct}%</span>
              </div>
            </>
          )}
          <div className="mt-4 text-[12px] text-[var(--ag-fg-3)]">
            Overage: ${plan.overagePerCredit.toFixed(2)} per credit on {plan.name}.
          </div>
        </section>

        {/* Plans */}
        <section aria-labelledby="billing-plans">
          <h2 id="billing-plans" className="mb-3 text-[15px] font-semibold text-foreground">Plans</h2>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {PRICING_PLANS.map((p) => {
              const current = p.id === plan.id;
              return (
                <div key={p.id} className={`ag-glass rounded-xl p-4 ${p.highlighted ? 'ring-1 ring-[var(--ag-primary)]/35' : ''}`}>
                  <div className="flex items-center justify-between">
                    <div className="text-[14px] font-semibold text-foreground">{p.name}</div>
                    {current && (
                      <span className="rounded border border-[var(--ag-primary)]/30 px-1.5 py-0.5 text-[length:var(--ag-type-decision)] font-semibold uppercase tracking-wider text-[var(--ag-mint)]">Current</span>
                    )}
                  </div>
                  <div className="mt-1 text-[12px] text-muted-foreground">{p.description}</div>
                  <div className="mt-3">
                    <span className="text-2xl font-semibold tabular-nums text-foreground">€{p.priceMonthly}</span>
                    <span className="text-[12px] text-[var(--ag-fg-3)]">/mo</span>
                  </div>
                  <div className="mt-1 text-[12px] tabular-nums text-[var(--ag-mint)]">
                    {formatCredits(p.credits)} credits · {p.seats} seat{p.seats > 1 ? 's' : ''}
                  </div>
                  <ul className="mt-3 space-y-1.5">
                    {p.features.slice(0, 5).map((f) => (
                      <li key={f} className="flex items-start gap-1.5 text-[12px] text-[var(--ag-fg-body)]">
                        <Check className="mt-0.5 h-3 w-3 shrink-0 text-[var(--ag-primary)]" /> {f}
                      </li>
                    ))}
                  </ul>
                  <Button variant={p.highlighted ? 'default' : 'outline'} size="sm" className="mt-4 w-full" disabled={current}>
                    {current ? 'Current plan' : 'Contact us'}
                  </Button>
                </div>
              );
            })}
          </div>
          <p className="mt-3 text-[length:var(--ag-type-decision)] text-[var(--ag-fg-3)]">
            Checkout coming soon. Email founders@agentory.space to upgrade or buy overage credits.
          </p>
        </section>

        {/* Transactions */}
        <section id="history" aria-labelledby="billing-history">
          <h2 id="billing-history" className="mb-3 flex items-center gap-2 text-[15px] font-semibold text-foreground">
            <Sparkles className="h-4 w-4 text-[var(--ag-primary)]" /> Recent credit activity
          </h2>
          <div className="ag-glass overflow-hidden rounded-xl">
            {txns.length === 0 ? (
              <div className="p-6 text-[13px] text-muted-foreground">
                {known || loading ? 'No credit activity yet. Credits will appear here after workflows run.' : 'Credit activity could not be loaded.'}
              </div>
            ) : (
              <table className="w-full text-[length:var(--ag-type-decision)]">
                <thead>
                  <tr className="border-b border-[var(--ag-hairline)] text-left text-[length:var(--ag-type-decision)] uppercase tracking-[0.12em] text-[var(--ag-fg-3)]">
                    <th className="px-4 py-2 font-semibold">When</th>
                    <th className="px-4 py-2 font-semibold">Workflow</th>
                    <th className="px-4 py-2 font-semibold">Type</th>
                    <th className="px-4 py-2 font-semibold">Status</th>
                    <th className="px-4 py-2 text-right font-semibold">Credits</th>
                  </tr>
                </thead>
                <tbody>
                  {txns.map((t) => {
                    // Signed by the ledger, not re-derived per view.
                    const delta = t.delta_credits;
                    const positive = delta > 0;
                    return (
                      <tr key={t.id} className="border-t border-[var(--ag-hairline)] hover:bg-white/[0.02]">
                        <td className="px-4 py-2.5 text-muted-foreground">{relTime(t.created_at)}</td>
                        <td className="px-4 py-2.5 text-[var(--ag-fg-body)]">{t.workflow_title || t.workflow_id || '—'}</td>
                        <td className="px-4 py-2.5 capitalize text-muted-foreground">{t.transaction_type.replace('_', ' ')}</td>
                        <td className="px-4 py-2.5 capitalize text-muted-foreground">{t.status.replace('_', ' ')}</td>
                        <td className={`px-4 py-2.5 text-right tabular-nums ${positive ? 'text-[var(--ag-mint)]' : 'text-[var(--ag-fg-body)]'}`}>
                          {positive ? '+' : ''}{delta}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}

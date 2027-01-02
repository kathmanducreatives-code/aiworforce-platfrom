// ORION's recommendation cards for one answer, read from the message metadata the server wrote
// (`metadata.orion_recommendations.cards`, pilot-chat → orionRecommendations.recommendationView).
// Pure and defensive: a malformed card is dropped, never rendered half-formed. Display only —
// nothing here approves, contacts or spends; the next step names who would act and what it costs.

export interface OrionCardView {
  position: number;
  name: string;
  domain: string | null;
  synthetic: boolean;
  recommendable: boolean;
  notRecommendedBecause: string | null;
  /** Offered because a person said "Good fit". Shown as their decision, never as a check. */
  approvedByTeam: string | null;
  identity: { status: string; text: string } | null;
  eligibility: { status: string | null; text: string };
  productFit: { status: string; text: string } | null;
  opportunity: { score: number; tier: string; capped: boolean; text: string } | null;
  buyer: { status: string; text: string } | null;
  whyItMatters: string;
  whyNow: { status: string; date: string | null; dateBasis: string | null; ageDays: number | null; verification: string | null; text: string };
  refs: number[];
  next: { department: string | null; action: string; requiresApproval: boolean; paid: boolean; estimatedUsd: number | null; costNote: string | null };
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const rec = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : null);
const pair = (v: unknown): { status: string; text: string } | null => {
  const o = rec(v); const status = str(o?.status), text = str(o?.text);
  return status && text ? { status, text } : null;
};

export function readOrionRecommendations(metadata: unknown): OrionCardView[] {
  const block = rec(rec(metadata)?.orion_recommendations);
  const cards = Array.isArray(block?.cards) ? block!.cards : [];
  const out: OrionCardView[] = [];
  for (const raw of cards) {
    const c = rec(raw);
    const name = str(c?.name), why = str(c?.why_it_matters);
    const el = rec(c?.eligibility), wn = rec(c?.why_now), nx = rec(c?.next_step);
    const elText = str(el?.text), wnText = str(wn?.text), action = str(nx?.action);
    if (!c || !name || !why || !elText || !wnText || !action) continue;
    const opp = rec(c.opportunity);
    const score = num(opp?.score), tier = str(opp?.tier), oppText = str(opp?.text);
    out.push({
      position: num(c.position) ?? out.length + 1, name, domain: str(c.domain),
      // Unknown is treated as synthetic-unsafe: only an explicit false shows a card as real data.
      synthetic: c.synthetic !== false,
      recommendable: c.recommendable === true,
      notRecommendedBecause: str(c.not_recommended_because),
      approvedByTeam: c.recommendable === true ? str(rec(c.user_approved)?.text) : null,
      identity: pair(c.identity),
      eligibility: { status: str(el?.status), text: elText },
      productFit: pair(c.product_fit),
      opportunity: score != null && tier && oppText ? { score, tier, capped: opp?.capped === true, text: oppText } : null,
      buyer: pair(c.buyer),
      whyItMatters: why,
      whyNow: { status: str(wn?.status) ?? 'none', date: str(wn?.date), dateBasis: str(wn?.date_basis), ageDays: num(wn?.age_days), verification: str(wn?.verification), text: wnText },
      refs: Array.isArray(c.refs) ? (c.refs as unknown[]).filter((n): n is number => typeof n === 'number' && Number.isInteger(n) && n > 0) : [],
      next: { department: str(nx?.department), action, requiresApproval: nx?.requires_approval !== false, paid: nx?.paid === true,
        estimatedUsd: num(nx?.estimated_usd), costNote: str(nx?.cost_note) },
    });
  }
  return out;
}

/** "fresh" ≤ 30 days, "this quarter" ≤ 90, "old" beyond, "undated" when only the observation date is known. */
export function freshness(w: OrionCardView['whyNow']): { label: string; tone: 'fresh' | 'current' | 'old' | 'none' } {
  if (w.status === 'none') return { label: 'no trigger stored', tone: 'none' };
  if (w.status === 'undated' || w.dateBasis !== 'event') return { label: 'undated — observed only', tone: 'old' };
  if (w.status === 'recent') return { label: 'fresh', tone: 'fresh' };
  if (w.status === 'this_quarter') return { label: 'this quarter', tone: 'current' };
  return { label: 'older — not current', tone: 'old' };
}

export function costText(n: OrionCardView['next']): string {
  if (!n.paid) return 'no provider spend';
  if (n.estimatedUsd != null) return `up to $${n.estimatedUsd < 0.01 ? n.estimatedUsd.toFixed(5) : n.estimatedUsd.toFixed(2)}`;
  return 'priced before approval';
}

export const TIER_LABEL: Record<string, string> = {
  pursue: 'pursue', consider: 'consider', needs_verification: 'needs verification', low: 'low', not_an_opportunity: 'not an opportunity',
};

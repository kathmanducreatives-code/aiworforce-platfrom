// D1 · SIGNAL → ATLAS HAND-OFF OFFER (client side). PURE.
//
// The server owns every decision (supabase/functions/_shared/signalHandoff.ts → buildSignalAtlasHandoff):
// it rebuilds the hand-off from its own canonical row and refuses unverified, excluded, mismatched,
// foreign-workspace and fixture signals before anything is planned, and lead-pipeline still needs an
// owner/admin approval of a signed plan before anything is bought. This only decides whether the card
// OFFERS the button, so the user is not invited to try what cannot pass:
//   * canonical `signal_events` rows only (the legacy radar table has no hand-off);
//   * never a synthetic fixture;
//   * never a signal LISA already marked as a confirmed mismatch for the ICP;
//   * a company must be named.
// The query mirrors the server's recommended discovery action, for one company.
// D1 (2026-12-19): no "after its <kind> signal" clause — the mission interpreter read it as a required
// requirement no tool can check and blocked the plan. The signal itself travels as signalId.
// Then "Qualify X against our ICP" was filed whole as an uncheckable requirement too (hosted, 13:1x UTC);
// "Qualify X as a customer" is the named-company form the interpreter is tested on (the Brain applies anyway).

export interface HandoffCardInput {
  store: string;
  id: string;
  company: string | null;
  typeLabel: string;
  isFixture: boolean;
  prospectTone: string | null;
}

export interface HandoffOffer { signalId: string; query: string; messageId: string }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function atlasHandoffOffer(c: HandoffCardInput): HandoffOffer | null {
  if (c.store !== 'signal_events' || c.isFixture || c.prospectTone === 'mismatch') return null;
  const company = (c.company ?? '').trim();
  if (!company || !UUID.test(c.id)) return null;
  return {
    signalId: c.id.toLowerCase(),
    query: `Qualify ${company} as a customer`,
    messageId: `signal-${c.id.toLowerCase()}`,
  };
}

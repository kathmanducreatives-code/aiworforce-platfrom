# Outreach order: what the screens may say

Branch `claude/outreach-order-ui`, cut from `claude/agentory-canonical` at `c2bb1f40`. It implements section 4 of Account 1's `SHARED_CONTRACT.md` (`a352d67e`). Not merged or deployed.

## The rule

`lead_candidates.fit_score` (`LeadRow.fitScore`) is the order in which to look at leads. It comes from the contact's title, a listed phone and industry words. It is not company fit.

- Call it **Outreach order**. With no number, say **Not ranked**.
- Do not attach strong, good, soft or poor to it, and do not colour it.
- It may sort and filter. It must not decide a stage, decision, next action or reason.
- The stored field keeps its name. Qualification checks keep their names and values.

## What changed

| Place | Before | Now |
|---|---|---|
| Library column, phone cards, desk list | "Fit", with a band and colour | "Outreach order", number only |
| Company desk | "Account fit", with a band | "Outreach order", "Who to look at first, not company fit" |
| Filter | Strong, good, soft, poor | 80–100, 60–79, 40–59, 0–39, Not ranked |
| Sort | "Strongest fit" | "Outreach order" |
| Recommended sort | The band added points | Decision, then buyer, then outreach order, then date |
| Decision | A low score forced "Watch"; no score forced "Needs review" | The score is not read |
| Library CSV header | `fit_score` | `outreach_order` |
| Chat lead table, discovery leads only | "Strong match" | "Outreach order"; the export leaves "Qualification score" empty |

Saved views made with the old filter or sort still open with the same rows.

## Code names

Removed: `FitBand`, `fitBandFromScore`, `fitBandLabel`, `fitBand` on the decision state, `FitTier`, `fitTier`, `fitTierFromScore`, `fitTierLabel`, `fitToneFor`, `fitShortLabel`, `fitToneClass`.
Use: `OutreachRange`, `outreachRange`, `outreachRangeLabel`, `outreachOrderText`, `OUTREACH_ORDER_HELP`, and `isOutreachOrder(row)` in the chat table.

## Left as it is

- Chat leads scored by the older analyst path keep "Strong match". That is a different score.
- `components/intelligence/company.tsx` keeps "Fit score", marked preliminary. It must not be given `fit_score` from a discovery lead.
- The five answers in Account 1's `dimensions` field are not shown yet. The contract makes that optional.

`tests/frontend/outreachOrder.test.ts` fails if the old words return.

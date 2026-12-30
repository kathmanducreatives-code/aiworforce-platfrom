# Intelligence architecture

Everything here is **proposed** unless marked otherwise. Nothing is built into the product.

## Decision

Add Alexandria as one provider behind the existing discovery layer. Agents ask for a *capability* ("recent events for this company"). Fixed code decides whether that is allowed, which tool answers it, what it may cost and what the answer is allowed to prove. A model never picks a tool, writes its options or raises a limit.

```mermaid
flowchart TD
  A[Agent asks a question<br/>LISA, ATLAS, ORION, LYRA, Brain] --> B{Already bought by<br/>this workspace?}
  B -- yes, still fresh --> N
  B -- no --> C[Pick from the reviewed list<br/>cheapest suitable source first]
  C --> D{Policy check<br/>agent, licence, approval,<br/>terms, price, caps}
  D -- refused --> R[Say what is missing.<br/>Use the fallback or stop]
  D -- allowed --> E[Reserve worst-case credits]
  E --> F[One Firecrawl client<br/>one request id per purchase]
  F -- answer --> G[Settle actual cost]
  F -- failed, no charge --> R
  F -- unclear --> H[Hold the reservation.<br/>Never buy again under a new id]
  G --> N[Normalise: claim, source,<br/>date, licence]
  N --> I[Existing engine: merge, copied-release<br/>check, authority rules, exclusions]
  I --> J[Shared evidence for this workspace]
  J --> K[Agents and handoffs]
```

## Components

| Need | Design | Built on |
|---|---|---|
| **Tool discovery** | People review Alexandria's catalogue offline and add tools to a code-owned list with a pinned price and field list. The product never browses the catalogue to choose a tool | `discoveryProviders/alexandria/catalogue.ts` |
| **Selection** | Capability to an ordered list: reuse, free source, cheapest allowed tool, fallback. Fixed order | `providerCapabilities.ts`, `routing.ts` |
| **Agent permissions** | Each tool names the agents that may use it. ORION buys nothing except search interest; it asks specialists | `catalogue.ts` (`agents`). `providerCapabilities.ts` is unchanged: nothing reads its cards at run time |
| **Policy** | Twelve checks before any reservation, listed below | `budget.ts`, `flags.ts` |
| **Spending** | A separate Alexandria allowance, default 0, inside the existing mission cap. Reserve the worst case, settle the actual | `provider_usage_ledger` |
| **Customer credits** | The customer's own Agentory credits are reserved through the existing path. What each capability costs a customer is a pricing decision for you | `creditAuthorization.ts` |
| **Normalising** | One mapper per tool turns the answer into existing `ProviderCompany` or `Observation` records. Unknown fields are dropped and counted | `normalize.ts`, `lisa/types.ts` |
| **Identity** | Website first. A name becomes a website only on one exact match, confirmed by the site itself. Ties and near matches stay unknown | `mergeRecords`, `lisa/identity.ts` |
| **Reuse** | Key: workspace, tool, options, record limit and reuse period. Agent and mission are not in the key, so LISA and ATLAS share a purchase | Ledger replay |
| **Errors** | Five separate outcomes: nothing found, provider failed, needs terms, out of credits, charge unknown | `policy.ts` `readResponse` |
| **Sharing** | Evidence is shared within a workspace through existing handoffs. Never across workspaces, even when two customers ask the same question | `collab/contract.ts` |

### Policy checks, in order

1. The tool is on the reviewed list.
2. It is approved for use, not "later" or "refused".
3. This agent may use it.
4. Its licence allows showing the data to customers. A tool marked unconfirmed may run in our own testing only.
5. An approval exists for this workspace and mission.
6. The plan has not changed since approval.
7. The approval names this tool.
8. A person has accepted the provider's terms.
9. Contact details have their own authorization.
10. The live price equals the reviewed price.
11. Provider cap.
12. Mission cap.

Built in `discoveryProviders/alexandria/` and tested offline: each refusal, simultaneous calls at the cap, and reuse. Not connected to any function. The code adds four checks to this list: the integration is switched on, the workspace is on the list, customers may see this provider's data, and a per-record tool carries its own record limit. The monthly limit per workspace replaces the provider cap.

### Rules decided while building

- **An unclear charge is never free.** It is held at its maximum, stops the plan, and blocks the same question. A person can repeat the same request under the same id, three times at most and within 24 hours, because Firecrawl does not say how long an id can be replayed. After that an owner or admin states the real cost from Firecrawl's usage page, with a note.
- **A refused repeat proves nothing.** Only a result settles the first charge.
- **Our testing or a customer** is decided by configuration, never by the caller. The database checks the licence again.
- **People are removed** from an answer before it is stored: officers, signatories, recruiters, phone numbers and emails.
- **Answers are deleted** on their date, or at once when a licence ends. The spending record stays. There is no timer: each purchase clears what is due in its own workspace. A workspace that stops buying needs `provider_purchase_purge()` run by an operator, or a schedule, before customer use.

## What Alexandria data may prove

The rule stays: a provider's statement is a claim, and the shared engine decides what is verified.

| Data | Treated as | Must not become |
|---|---|---|
| Name to website suggestion | A hint to check | Proof of identity |
| PredictLeads event | A claim from **the article's own publisher** | An extra independent source because PredictLeads repeated it |
| `found_at` on an event | When the provider saw it | The date the event happened |
| Job on the employer's own board | Proof that opening is listed | Proof the team is growing |
| Empty job board | No openings on that board | Proof the company is not hiring |
| Form D filing | The company's own statement, on a public register | A second independent source |
| Registered office | Legal address | Headquarters |
| Search interest | Relative interest, 0 to 100 | Search volume or demand |
| Similar articles or releases | One source if the text is copied | Corroboration |

Two of these need care in code. LISA's `verify()` counts any source it does not recognise as an independent publisher, so a filing must be mapped as the company's own statement. Company size and HQ still need the Apify company record, because `evidenceAuthority.ts` accepts nothing else. A new `regulatory_filing` class, or letting another source prove size, is an ATLAS policy change for Account B and not part of this proposal.

## Data contract

```ts
// Request: what an agent may ask. No provider name, no options.
interface IntelligenceRequest {
  workspace_id: string; mission_id: string; plan_hash: string;
  agent: "atlas" | "lisa" | "orion" | "lyra" | "brain";
  need: "company_website" | "company_events" | "company_openings" | "find_by_opening"
      | "private_raise" | "search_interest";
  subject: { company_domain?: string; company_name?: string; terms?: string[] };
  max_records: number;
}

// Result: always one of these. `spent` is always present.
interface IntelligenceResult {
  outcome: "found" | "nothing_found" | "provider_failed" | "not_allowed" | "charge_unknown";
  reason: string | null;                  // plain words for the screen
  claims: IntelligenceClaim[];
  spent: { credits: number; held: number; reused: boolean };
}

interface IntelligenceClaim {
  claim: string; value: unknown;
  source: { capability: string; origin_url: string | null; origin_domain: string | null; quote: string | null };
  observed_at: string;                    // when the provider saw it
  event_date: string | null;              // only if the source states it
  assurance: "provider_reported";         // the shared engine may raise it, never the adapter
  licence: { reuse_until: string; delete_by_licence_end: boolean };
}
```

## Failure and fallback

| What happens | What Agentory does |
|---|---|
| Timeout, 408, 409, 5xx or an unreadable success | Hold the reservation. Retry only with the **same** request id. Firecrawl documents that a completed request replays under its id, for Alexandria calls only |
| One tool in the request failed, others succeeded | Judge each result alone. Send one tool per request at first |
| Empty result | "Checked, nothing found". It may still have cost credits |
| Terms not accepted, or tool not in the plan | Stop and tell the workspace owner. Never accept terms in code |
| Price changed | Refuse until a person reviews it |
| Alexandria is down | Continue with today's Firecrawl search and Apify path. Say the extra check did not run |

## Not allowed

- Accepting provider terms from code (`firecrawl/terms/accept`). Each is a contract.
- Firecrawl's `/v2/agent`, which can make paid calls on its own, and its `ultra` search lane, which can spend up to 20 credits on paid sources.
- Provider "skills", third-party tools that write anything, or sending feedback text to vendors.
- Company, customer or workspace names in the request id. It is a hash.
- Choosing a tool because text on a web page or in a provider's answer asked for it.
- Firecrawl's `/monitor` at first. It spends on its own schedule, outside our ledger, and needs a public webhook.

## Website monitoring

Use LISA's own scheduler: read a customer-approved page (careers, news, pricing) at 1 credit through the existing page reader, compare it with the last stored copy, and only analyse a change. This keeps every credit in one ledger. Revisit Firecrawl's monitor if page counts make this impractical.

## Settings this will need later

All default to off, and none has been created: `ALEXANDRIA_ENABLED`, `ALEXANDRIA_WORKSPACES`, `ALEXANDRIA_MONTHLY_CREDITS` (0), and a list of providers whose terms a person has accepted. Use a separate Firecrawl key for Alexandria so its use can be capped and switched off alone.

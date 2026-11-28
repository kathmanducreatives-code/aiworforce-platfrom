# Manual acceptance — Company Brain V2 + ATLAS V5 (local, simulated discovery)

Branch `integration/brain-v2-atlas-v5`. ATLAS is **not** installed on Brain TEST. The app runs
locally against Brain TEST for sign-in, chat, the Company Brain and the Lead Library. Discovery
goes to a **local** backend (`scripts/dev/atlas-local/server.ts`).

## Real vs simulated

| What | In this mode |
|---|---|
| Sign-in, workspaces, Company Brain page, memory, dashboard, chat (Pilot) | **Real, hosted Brain TEST.** Chat and "Run first workflow" call the deployed `pilot-chat`, which makes real model calls on Brain TEST and may need workspace credits. |
| ATLAS planning, Brain inheritance, G1–G4, approval tokens, budgets, LeadOcean adapter, qualification, dedupe | **Real code, run locally.** Your Brain is read from Brain TEST **as you** (your session, row-level security, read only). |
| The model's reading of the request | **Recorded** for the four walkthrough prompts below. No model call is made, and any other prompt is refused with that reason. |
| LeadOcean results | **Simulated**: a fixed synthetic market. Every company is named "(simulated)" on a `.example` domain. No search is made and no credits are used. |
| Where results are saved | **The local backend's memory only.** They do **not** appear in the hosted Lead Library until ATLAS is installed. |

## Start

```bash
scripts/test-env/brain-test ui --atlas-local
```

This opens <http://localhost:8088>; set `ATLAS_UI_PORT` to change the port. Port 8080 is held
by another dev server, from `~/agentory-brain-test`. Check for the red "NON-PRODUCTION —
jekgwafobrzamoupehnn" banner, then sign in with your Brain TEST account and choose the
Northwind workspace.

The bottom-left overlay, "Simulated data — no external providers called", is the same
discovery panel the chat card uses. Its drop-down holds the walkthrough prompts.

## Walkthrough

1. **Company Brain inheritance.** Open **Company Brain** and note the target industries,
   geography, company size, business model, buyer personas, profile exclusions and approved
   memory exclusions.
   - In the overlay, choose `brain-icp` ("Find 5 companies we should sell to."), press
     **Discover**, then choose **LeadOcean**.
   - Expect a plan whose requirements are the Brain's: industries and geography as preferences,
     size as a workspace rule, business model as a preference, and each exclusion attributed
     "(workspace rule)" or "(approved memory)".
   - "Not applied" lists the buyer personas, with the reason. Nothing says SaaS.
2. **Memory exclusions (Crypto / Cryptocurrency).** On the Company Brain page, add a durable
   exclusion "Cryptocurrency", and optionally approve an agent proposal "Crypto".
   - Plan `brain-icp` again. Expect one combined crypto exclusion that lists each memory.
3. **Record limits and approval.** Set a LeadOcean record limit (for example 8). The estimate
   stays at or below it, and Apify shows $0 and "not used".
   - Approve. The run is simulated, and its spend is LeadOcean records within the approved limit.
4. **Results and lead detail.** Expect these companies, all "(simulated)":
   - Lakeside Fabrication: two provider records merged into one lead.
   - Prairie Freight Supply.
   - Keystone Cryptography: kept, because "Cryptography" is not "crypto" (whole words).
   - Unlabelled Works: pending, "no industry evidence yet".
   - Coinvault is rejected (Cryptocurrency) and Brightway Stores is rejected (Consumer retail),
     if those exclusions exist.
   - No lead is "qualified": LeadOcean's claims alone are labelled as needing verification.
5. **Explicit targeting.** Choose `explicit`. Logistics, Canada and 50–100 employees come from
   the request; the Brain's industry, place and size appear under "Not applied". Exclusions
   still apply.
6. **Unavailable signal.** Choose `hiring`. The plan is LeadOcean-only, and the hiring signal is
   labelled "no step can prove it". There is no switch to another provider.
7. **Conflict.** With a Crypto exclusion in the Brain, choose `crypto-conflict`. Expect a
   question, not a plan.
8. **Brain change after approval (G4).** Plan `brain-icp`. Before approving, add a new
   exclusion on the Company Brain page, then approve. Expect "your Company Brain changed since
   this plan was approved … nothing ran".
9. **Expired approval and isolation.** Tick "Run 25 h later" and approve: refused as expired.
   Tick "Another workspace" and plan: refused, because you are not a member.
10. **Dashboard and chat (real hosted calls).** On the dashboard, the first workflow's inputs
    show the Brain's target customer, not "B2B SaaS".
    - **Run first workflow** now starts a conversation instead of "conversation context was
      missing". This calls the hosted Pilot, makes real model calls and may need credits; the
      guarded grant is prepared, not applied.
    - In the chat, ask a walkthrough prompt word for word. If Pilot answers with a
      lead-discovery card, the ATLAS panel under it uses this same local backend.

## Not covered in this mode

- The hosted Lead Library. It needs the install (migrations plus `lead-pipeline`).
- Real LeadOcean searches.
- Model interpretation of free-text prompts.

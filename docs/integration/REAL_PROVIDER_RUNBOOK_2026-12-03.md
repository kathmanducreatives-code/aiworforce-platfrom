# Real-provider runbook — Northwind, Brain TEST (2026-12-03)

Owner-run, in order, on the Mac. Project `jekgwafobrzamoupehnn` only; Northwind `b808bdab-224a-4dff-84e1-35273cd2b2d7`.
Deploy commit `2be5f2decc8fac353b7dfbdec3d9e19aa55e6790` (ATLAS `56abe272` integrated). The ATLAS installer is NOT rerun:
step 11 sets the same provider flags it would, without redeploying anything.

1. Checkout: `git fetch origin && git checkout --detach 2be5f2de… && npm ci`
2. Preflight: `brain-test diagnose` (note the pilot-chat/lead-pipeline build = rollback target) and `brain-test atlas-v5 … --preflight`.
   Needed for step 11: READY; `missing migrations to apply: none`; `provider-connections` in the functions list.
3. Deploy: `brain-test deploy-fn --ref 2be5f2de… --confirm jekgwafobrzamoupehnn pilot-chat lead-pipeline`; `diagnose` shows `2be5f2de`.
4. Credits: `lisa-pilot-readiness.sql` (exact name, balance) → `topup-pilot-credits.sql -v target=5` → re-check.
5. Firecrawl key `LISA_FIRECRAWL_API_KEY`: Supabase dashboard only.
6. LISA scope and caps: `LISA_V2_WORKSPACES` (Fixture Lab + Northwind), `LISA_PROVIDER_WORKSPACES` (Northwind only),
   12 requests / $1.00 / 30 candidates. `LISA_FIXTURE_WORKSPACES` untouched (Fixture Lab synthetic-only). No schedule flag.
7. Verify: `supabase secrets list` (names) and `brain-test lisa --workspace <Fixture Lab> --postflight`.
8. After confirming LeadOcean's terms: `PROVIDER_DISCOVERY_ENABLED=true PROVIDER_DISCOVERY_WORKSPACES=<Northwind> PROVIDER_LEADOCEAN_ENABLED=true LEADOCEAN_COMMERCIAL_TERMS_CONFIRMED=true`
   (exactly the installer's provider flags; Apify/Apollo flags stay unset).
9. UI: `VITE_PROVIDER_DISCOVERY=true scripts/test-env/brain-test ui --discovery` → Settings → Integrations → LeadOcean → Connect (search-scope key) → Verify.
10. LISA: one-time expansion + funding plan → approve plan → Run once (5 searches, 5 credits).
11. ATLAS: the long or short LeadOcean-only prompt → Open the discovery plan → approve up to 10 LeadOcean records.

Emergency stop: `supabase secrets unset --project-ref jekgwafobrzamoupehnn LISA_FIRECRAWL_API_KEY LEADOCEAN_COMMERCIAL_TERMS_CONFIRMED`
(LISA falls back to no provider; LeadOcean connections and runs are refused).

# Local acceptance rig

The real app and the unmodified `lead-pipeline` function over PostgREST and a throwaway Postgres built
from this repository's schema (held migrations included). Apify and LeadOcean answers are simulated and
all companies are fictional. Processes listen on 127.0.0.1 only; the function can reach nothing else.

    POSTGREST_BIN=/path/to/postgrest scripts/dev/acceptance-local/run.sh      # app on http://127.0.0.1:8110
    deno run --node-modules-dir=none --allow-net=127.0.0.1 scripts/dev/acceptance-local/check.ts   # on a fresh rig

Needs Postgres (`initdb`, `pg_ctl`), PostgREST, Deno and `node_modules`. Ctrl-C removes everything.

Sign in as the local test user from the browser console on `/auth`, then open `/signals`:

    localStorage.setItem('sb-127-auth-token', JSON.stringify(await (await fetch('http://127.0.0.1:55472/__session')).json()))

| Signal | Shows |
|---|---|
| Acme Industrial | one lead saved; an unrelated company claiming its website is not admitted |
| Borealis Tooling | right name, another website: nothing saved |
| Copperline Works | Apify refuses the start (404): $0 |
| Duneworks | plan only; LeadOcean choices show their warning |

`POST /__sim` injects faults, e.g. `[{"match":"/rest/v1/tasks","status":500,"count":3}]`. `/__log`,
`/__calls`, `/__leads` and `/__ledger` show what happened.

This proves wiring, persistence and wording. It says nothing about live provider data, hosted
configuration, sign-in with a real password, or Supabase Realtime.

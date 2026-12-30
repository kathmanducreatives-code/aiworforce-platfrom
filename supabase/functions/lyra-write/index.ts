// LYRA WRITES ONE DRAFT. The narrow door onto run-agent: see _shared/lyraWriteGate.ts for what it refuses.
//
// The writing itself (evidence, Company Brain, checks, saving, the cost record) is run-agent's own code, called
// in this process. Nothing is reimplemented here, and run-agent's other work cannot be reached from here.

import "./importOnly.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { handleRunAgent } from "../run-agent/index.ts";
import { withBuildStamp } from "../_shared/buildStamp.ts";
import { serveLyraWrite } from "../_shared/lyraWriteGate.ts";

Deno.serve(withBuildStamp((req) => serveLyraWrite(req, {
  env: (k) => Deno.env.get(k),
  admin: () => createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } }) as never,
  userId: async (authorization) => {
    const c = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: authorization } } });
    return (await c.auth.getUser(authorization.replace(/^Bearer /, ""))).data?.user?.id ?? null;
  },
  run: (r) => handleRunAgent(r),
})));

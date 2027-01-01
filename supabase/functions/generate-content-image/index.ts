// GENERATE A CONTENT IMAGE — the one server-side path. What it checks and in which order: _shared/contentImageGate.ts.
//
// The provider, its key and its model are resolved here and never named by the browser.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { loadCompanyBrainContext, type LoaderDb } from "../_shared/companyBrainContextLoader.ts";
import { serveContentImage } from "../_shared/contentImageGate.ts";
import { resolveImageProvider } from "../_shared/imageProvider.ts";

Deno.serve((req) => serveContentImage(req, {
  env: (k) => Deno.env.get(k),
  admin: () => createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } }) as never,
  userId: async (authorization) => {
    const c = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: authorization } } });
    return (await c.auth.getUser(authorization.replace(/^Bearer /, ""))).data?.user?.id ?? null;
  },
  provider: resolveImageProvider,
  brain: async (db, workspaceId) => {
    const r = await loadCompanyBrainContext(db as unknown as LoaderDb, workspaceId, { skipMembershipCheck: true });
    if (!r.ok || r.context.warnings.includes("brain_unavailable")) throw new Error("brain_unavailable");
    return r.context.effective_profile;
  },
}));

// CHECK OR APPROVE A DRAFT — see _shared/contentApproval.ts for the rules.
//
// POST { action: "check" | "approve", workspace_id, content_item_id, version_id?, acknowledged?, note? }
// POST { action: "assess_post", workspace_id, post }: is a pasted post worth answering? Nothing is stored.
//
// A person's session is required: an approval always has a name on it, so the service key is not accepted.
// Any member may check. Only an owner, admin or editor may approve. No model or provider is called.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { assessSuppliedPost, reviewContent, REVIEW_TEXT } from "../_shared/contentApproval.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405);
  const url = Deno.env.get("SUPABASE_URL"), service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"), anon = Deno.env.get("SUPABASE_ANON_KEY");
  if (!url || !service || !anon) return json({ ok: false, error: "server_misconfigured" }, 500);

  const authz = req.headers.get("Authorization") ?? "";
  const bearer = authz.startsWith("Bearer ") ? authz.slice(7).trim() : "";
  if (!bearer) return json({ ok: false, error: "Unauthorized" }, 401);
  const { data: userData } = await createClient(url, anon, { global: { headers: { Authorization: authz } } }).auth.getUser(bearer);
  const userId = userData?.user?.id;
  if (!userId) return json({ ok: false, error: "Unauthorized" }, 401);

  let b: Record<string, unknown>;
  try { b = await req.json(); } catch { return json({ ok: false, error: "invalid_json" }, 400); }
  const workspaceId = String(b?.workspace_id ?? ""), itemId = String(b?.content_item_id ?? "");
  const action = b?.action;
  if (!UUID.test(workspaceId) || (action !== "assess_post" && (!UUID.test(itemId) || (action !== "check" && action !== "approve")))) {
    return json({ ok: false, error: "missing_required_fields" }, 400);
  }

  const admin = createClient(url, service, { auth: { persistSession: false } });
  const { data: member, error: memberError } = await admin.from("workspace_members").select("role")
    .eq("workspace_id", workspaceId).eq("user_id", userId).maybeSingle();
  if (memberError) return json({ ok: false, error: "unavailable", detail: REVIEW_TEXT.unavailable }, 503);
  if (!member) return json({ ok: false, error: "not_found", detail: REVIEW_TEXT.not_found }, 404);

  try {
    if (action === "assess_post") { const a = await assessSuppliedPost(admin as never, workspaceId, b.post); return json(a.body, a.status); }
    const r = await reviewContent(admin as never, { id: userId, role: (member as { role?: unknown }).role }, {
      action, workspaceId, itemId,
      versionId: typeof b.version_id === "string" ? b.version_id : null,
      acknowledged: Array.isArray(b.acknowledged) ? b.acknowledged.filter((x): x is string => typeof x === "string").slice(0, 100) : [],
      note: typeof b.note === "string" ? b.note.slice(0, 1000) : null,
    });
    return json(r.body, r.status);
  } catch (e) {
    console.error("[content-review] failed", String(e));
    return json({ ok: false, error: "unavailable", detail: REVIEW_TEXT.unavailable }, 503);
  }
});

// THE AGENTORY ROOM LIGHT. The one background of the app (Obsidian Platinum, 2026-12-13; Midnight
// Emerald, 2026-12-19): a jet-black base with static, deterministic stars, a broad emerald key light, a teal fill and a silver reflection (Spatial Emerald ×
// Titanium Glass, 2026-12-18), drifting on 68–90s loops. MainLayout mounts it ONCE and picks the variant from the route
// (`backdropFor`); pages never mount their own, so there is never a second layer, and because it stays
// mounted the movement never resets when you change pages.
//
// The variants differ only in how strong the light is (styles/agentory-ambient.css):
//   dashboard       the strongest — the agents' room
//   leads, signals  a little calmer
//   content, app    calm: tables, editors, settings and chat stay neutral
// The motion lives in CSS, is transform-only (GPU-composited, no repaint) and stops under
// prefers-reduced-motion.

export type BackdropVariant = "leads" | "signals" | "content" | "dashboard" | "app";

/** The backdrop for a route. Pure, so the shell and the tests agree on it. */
export function backdropFor(pathname: string): BackdropVariant {
  const p = pathname.toLowerCase();
  if (p === "/dashboard" || p.startsWith("/dashboard/")) return "dashboard";
  if (p === "/leads" || p.startsWith("/leads/")) return "leads";
  if (p === "/signals" || p.startsWith("/signals/")) return "signals";
  if (p === "/content" || p.startsWith("/content/")) return "content";
  return "app";
}

export function AmbientBackdrop({ variant }: { variant: BackdropVariant }) {
  return (
    <div className="ag-ambient" data-variant={variant} aria-hidden>
      <div className="ag-ambient__stars" />
      <div className="ag-ambient__grain" />
      <div className="ag-ambient__pool ag-ambient__pool--a" />
      <div className="ag-ambient__pool ag-ambient__pool--b" />
    </div>
  );
}

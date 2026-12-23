// Shared visual tokens for the Lead Library workspace. The surfaces are the
// app-wide design system (index.css, "AGENTORY DESIGN SYSTEM"); one teal accent.

export const surfaceBase =
  "ag-glass";
export const surfaceRaised =
  "ag-raised";
export const surfaceHover = "hover:bg-white/[0.03]";
export const borderSubtle = "border-white/[0.06]";
export const borderActive = "border-primary/40";

export const accentTeal = "text-primary";
export const statusSuccess = "text-emerald-400";
export const statusWarning = "text-amber-300";
export const statusDanger = "text-rose-300";

// Legacy compat (still consumed by GlassPanel / MetricStrip callers).
export const glassSurface = surfaceBase + " relative shadow-[0_20px_60px_-30px_rgba(0,0,0,0.9)]";
export const glassSurfaceRaised = surfaceRaised + " relative shadow-[0_30px_80px_-30px_rgba(0,0,0,0.95)]";
export const glassActive =
  "border-primary/40 bg-[linear-gradient(180deg,rgba(255,255,255,0.04),rgba(255,255,255,0.01))]";
export const edgeHighlight =
  "before:pointer-events-none before:absolute before:inset-0 before:rounded-[inherit] " +
  "before:bg-[linear-gradient(140deg,rgba(255,255,255,0.05),transparent_40%)] before:opacity-60";
export const emeraldGlow =
  "";

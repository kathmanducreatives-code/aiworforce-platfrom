// ONE SIDEBAR RULE FOR THE WHOLE APP.
//
// The sidebar is the same width on every page: moving from the Dashboard to
// Signals to the Lead Library never opens or closes it. Its width is ONE
// preference for the person, not a property of the route.
//
// Until they choose, the screen decides: wide screens (>= 1440px) open it,
// smaller ones keep it compact so tables and editors get the width. Once they
// toggle it, that choice holds everywhere and is remembered on this device.
//
// PURE apart from the injected storage. Deno-testable.

/** At or above this viewport width the sidebar opens by default. */
export const SIDEBAR_OPEN_MIN_WIDTH = 1440;

/** The default before anyone has touched the toggle. */
export function defaultCollapsed(viewportWidth: number): boolean {
  return !(viewportWidth >= SIDEBAR_OPEN_MIN_WIDTH);
}

export interface SidebarPrefs { collapsed?: boolean }

export const SIDEBAR_PREFS_KEY = "agentory.sidebar.v2";

export interface PrefsStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** Tolerant: storage blocked, missing or corrupt reads as "no preference". */
export function readPrefs(store: PrefsStore | null | undefined): SidebarPrefs {
  try {
    const raw = store?.getItem(SIDEBAR_PREFS_KEY);
    const v = raw ? JSON.parse(raw) : {};
    return typeof v?.collapsed === "boolean" ? { collapsed: v.collapsed } : {};
  } catch {
    return {};
  }
}

export function writePrefs(store: PrefsStore | null | undefined, prefs: SidebarPrefs): void {
  try { store?.setItem(SIDEBAR_PREFS_KEY, JSON.stringify(prefs)); } catch { /* storage blocked: the session still works */ }
}

/** Collapsed or not — the same answer on every route. */
export function collapsedFor(prefs: SidebarPrefs, viewportWidth: number): boolean {
  return prefs.collapsed ?? defaultCollapsed(viewportWidth);
}

/** Record a manual toggle: it applies to every page. */
export function withToggle(prefs: SidebarPrefs, collapsed: boolean): SidebarPrefs {
  return { ...prefs, collapsed };
}

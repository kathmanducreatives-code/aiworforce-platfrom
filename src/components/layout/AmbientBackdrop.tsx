import { useEffect, useRef } from "react";

/**
 * The app's one light (styles/agentory-ambient.css). MainLayout mounts it once, above the routes, so it is the same
 * room on every page and never restarts when you move between them. Pages and components never mount or paint
 * their own: glass surfaces only let this one through.
 *
 * The movement is CSS, transform-only, and off under prefers-reduced-motion. The one thing done here is to
 * hold it while the tab is hidden.
 */
export function AmbientBackdrop({ rail }: { /** The desktop sidebar's state: smoke stands behind its glass and nowhere else. */ rail?: "open" | "collapsed" }) {
  const room = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const sync = () => room.current?.toggleAttribute("data-paused", document.hidden);
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => document.removeEventListener("visibilitychange", sync);
  }, []);
  return (
    <div ref={room} className="ag-ambient" aria-hidden>
      <div className="ag-ambient__light ag-ambient__light--a" />
      <div className="ag-ambient__light ag-ambient__light--b" />
      <div className="ag-ambient__stars" />
      <div className="ag-ambient__smoke" data-rail={rail} />
      <div className="ag-ambient__grain" />
    </div>
  );
}

import { useEffect, useState } from "react";

/**
 * The app's base fill, outside and before the shell.
 *
 * Inside the app shell this layer is hidden (styles/agentory-ambient.css: `body:has(.ag-ambient) .ag-legacy-bg`):
 * there the shell's AmbientBackdrop is the one background. It used to sit above it, opaque, so the
 * ambient light never showed and these stars and grid did. Public pages keep it.
 */
const AuthenticatedBackground = () => {
  const [isLight, setIsLight] = useState(false);

  useEffect(() => {
    const check = () => {
      const theme = document.documentElement.getAttribute("data-theme");
      setIsLight(theme === "light");
    };
    check();
    const observer = new MutationObserver(check);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => observer.disconnect();
  }, []);

  // Light theme: solid, no atmosphere. Atmosphere is a dark-mode language.
  if (isLight) {
    return (
      <div
        className="ag-legacy-bg fixed inset-0 pointer-events-none z-0"
        style={{ background: '#FAFAFA' }}
      />
    );
  }

  // Plain jet black: no stars, no grid, no live blurs (Obsidian Platinum v2). This is what shows
  // before the shell mounts (route loading) and on pages outside it.
  return (
    <div
      className="ag-legacy-bg fixed inset-0 pointer-events-none z-0"
      style={{ background: '#050506' }}
    />
  );
};

export default AuthenticatedBackground;

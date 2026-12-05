/**
 * The dashboard's one shared light: diffused illumination, a flowing asymmetric emerald ribbon, its trailing
 * strand and a mint highlight (styles in premium-dashboard.css, ribbon art in src/assets/dashboard/).
 * Decorative only; transform-only motion, still under reduced motion.
 */
export default function DashboardAurora() {
  return <div className="pd__aura" aria-hidden><div className="pd__aura-view"><i /><i /><i /><i /></div></div>;
}

import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { Menu, X } from "lucide-react";

const Header = () => {
  const { user, signOut } = useAuth();
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 60);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const navItems = [
    // #day-timeline is the section literally headed "How Agentory works" —
    // one job followed through the team. #hero-to-expert-sequence is where the
    // four employees are introduced. /features lists what works, beta and planned.
    { label: 'How it works', href: '/#day-timeline' },
    { label: 'AI employees', href: '/#hero-to-expert-sequence' },
    { label: 'What works today', href: '/features' },
    { label: 'Pricing', href: '/#pricing' },
  ];

  return (
    <header className={`nav-glass fixed top-0 left-0 right-0 z-50 py-3.5 transition-all duration-300 ${scrolled ? 'is-scrolled' : ''}`}>
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-3 focus:z-10 focus:rounded-lg focus:bg-white focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-black">Skip to content</a>
      <div className="max-w-7xl mx-auto px-6 flex items-center justify-between">
        {/* Logo */}
        <Link to="/" className="flex items-center gap-2.5 group">
          <div className="w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_12px_rgba(16,185,129,0.5)] group-hover:scale-125 transition-transform animate-pulse" />
          <span className="font-display font-bold text-lg text-white tracking-tight">Agentory</span>
        </Link>

        {/* Desktop Nav */}
        <nav aria-label="Main" className="hidden md:flex items-center gap-7">
          {navItems.map((item) => (
            <a key={item.label} href={item.href}
              className="nav-link text-[13.5px] text-neutral-400 hover:text-white font-medium transition-colors duration-200 relative py-1">
              {item.label}
            </a>
          ))}
        </nav>

        {/* Right */}
        <div className="hidden md:flex items-center gap-4">
          {user ? (
            <>
              <Link to="/dashboard" className="text-sm text-neutral-400 hover:text-white font-medium transition-colors">Dashboard</Link>
              <button onClick={signOut} className="text-sm text-neutral-400 hover:text-white font-medium transition-colors">Sign Out</button>
            </>
          ) : (
            <>
              <Link to="/auth" className="text-[13.5px] text-neutral-400 hover:text-white font-medium transition-colors">Sign in</Link>
              <Link to="/get-demo" className="liquid-fill-btn h-[36px] px-5 bg-emerald-500/[0.04] border border-emerald-500/25 text-emerald-300 text-sm font-medium rounded-full transition-all duration-300 hover:bg-emerald-500/[0.08] hover:border-emerald-500/40 hover:shadow-[0_0_20px_rgba(16,185,129,0.15)] flex items-center justify-center">
                Ask for a demo
              </Link>
            </>
          )}
        </div>

        {/* Mobile */}
        <button
          className="md:hidden p-2 text-neutral-400 hover:text-white rounded-lg transition-colors"
          onClick={() => setIsMenuOpen(!isMenuOpen)}
          aria-label={isMenuOpen ? "Close menu" : "Open menu"}
          aria-expanded={isMenuOpen}
        >
          {isMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
      </div>

      {isMenuOpen && (
        <nav aria-label="Main" className="md:hidden mx-4 mt-2 glass-elevated rounded-2xl p-4 border border-white/[0.04]">
          {navItems.map((item) => (
            <a key={item.label} href={item.href} onClick={() => setIsMenuOpen(false)} className="block py-3 text-sm text-neutral-400 hover:text-white font-medium border-b border-white/[0.03] last:border-0">{item.label}</a>
          ))}
          <div className="mt-4 flex gap-3 items-center">
            <Link to="/auth" className="text-sm text-neutral-400 hover:text-white font-medium">Sign in</Link>
            <Link to="/get-demo" className="bg-emerald-500/[0.08] border border-emerald-500/20 text-emerald-300 text-sm font-medium px-4 py-2 rounded-full">Ask for a demo</Link>
          </div>
        </nav>
      )}
      <style>{`
        .nav-glass {
          background: rgba(5,6,7,0.42);
          backdrop-filter: blur(10px) saturate(140%);
          -webkit-backdrop-filter: blur(10px) saturate(140%);
          border-bottom: 1px solid transparent;
        }
        .nav-glass.is-scrolled {
          background: rgba(5,6,7,0.82);
          backdrop-filter: blur(18px) saturate(160%);
          -webkit-backdrop-filter: blur(18px) saturate(160%);
          border-bottom-color: rgba(255,255,255,0.07);
        }
        /* A hairline of green at the very edge, only once lifted off the top. */
        .nav-glass.is-scrolled::after {
          content: ''; position: absolute; left: 0; right: 0; bottom: -1px; height: 1px;
          background: linear-gradient(90deg, transparent, rgba(52,211,153,0.22), transparent);
        }
        /* A dot rather than an underline — quieter, and it reads as a state. */
        .nav-link::after {
          content: ''; position: absolute; left: 50%; bottom: -5px;
          width: 3px; height: 3px; border-radius: 9999px; background: #34d399;
          transform: translateX(-50%) scale(0); opacity: 0;
          transition: transform 200ms cubic-bezier(0.22,1,0.36,1), opacity 200ms ease;
        }
        .nav-link:hover::after { transform: translateX(-50%) scale(1); opacity: 1; }
        @media (prefers-reduced-motion: reduce) { .nav-link::after { transition: none; } }
      `}</style>
    </header>
  );
};

export default Header;

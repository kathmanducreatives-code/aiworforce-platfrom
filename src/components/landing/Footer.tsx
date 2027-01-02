import { CONTACT_EMAIL, PORTFOLIO_DEMO_URL } from '@/lib/contact';

// Only links that lead somewhere. Add the privacy notice and the terms here when they are published.
const COLUMNS = [
  { title: 'Product', links: [
    { label: 'How it works', href: '/#how-it-works' },
    { label: 'AI employees', href: '/#hero-to-expert-sequence' },
    { label: 'Under the hood', href: '/#ecosystem' },
  ] },
  { title: 'Learn more', links: [
    { label: 'What works today', href: '/features' },
    { label: 'Pricing', href: '/pricing' },
    { label: 'Portfolio demo (invented data)', href: PORTFOLIO_DEMO_URL },
  ] },
  { title: 'Contact', links: [
    { label: 'Ask for a demo', href: '/get-demo' },
    { label: CONTACT_EMAIL, href: `mailto:${CONTACT_EMAIL}` },
  ] },
];

const Footer = () => (
  <footer className="relative border-t border-white/[0.04] bg-[#020202] px-4 py-16">
    <div className="max-w-6xl mx-auto grid grid-cols-1 sm:grid-cols-3 gap-10 mb-12">
      {COLUMNS.map((c) => (
        <div key={c.title}>
          <h2 className="text-xs font-semibold uppercase tracking-wider text-white/60 mb-4">{c.title}</h2>
          <div className="space-y-3">
            {c.links.map((l) => (
              <a key={l.label} href={l.href} className="block text-sm text-white/65 hover:text-white transition-colors">{l.label}</a>
            ))}
          </div>
        </div>
      ))}
    </div>
    <div className="max-w-6xl mx-auto border-t border-white/[0.04] pt-6 flex flex-col sm:flex-row items-center justify-between gap-4">
      <div className="flex items-center gap-2">
        <div className="w-2 h-2 rounded-full bg-emerald-500 shadow-[0_0_8px_rgba(5,150,105,0.5)]" />
        <span className="text-xs text-white/60">© {new Date().getFullYear()} Agentory</span>
      </div>
      <p className="text-xs text-white/60">In early access</p>
    </div>
  </footer>
);

export default Footer;

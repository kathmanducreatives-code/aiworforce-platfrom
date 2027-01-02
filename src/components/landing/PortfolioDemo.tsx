import { PORTFOLIO_DEMO_URL } from '@/lib/contact';

/** The demo shows more than early access does, so the link never appears without this text. */
const PortfolioDemo = ({ className = '' }: { className?: string }) => (
  <div className={`rounded-2xl border border-white/[0.12] bg-white/[0.02] p-6 text-left ${className}`}>
    <h2 className="font-semibold text-white">Look around a demo first</h2>
    <p className="text-sm leading-relaxed text-white/65 mt-2">
      The portfolio demo uses invented companies and prepared answers. Nothing in it is live. It also shows planned
      parts that early access does not include, such as finding new companies, named buyers, scheduled scans and email
      sequences.
    </p>
    <a
      href={PORTFOLIO_DEMO_URL}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-block mt-4 rounded-lg border border-white/20 px-3 py-2 text-sm font-medium text-white hover:bg-white/[0.06]"
    >
      Open the portfolio demo<span className="sr-only"> (opens in a new tab)</span>
    </a>
    <p className="text-sm text-white/60 mt-3">No account needed. Press “Open the demo” on its first page.</p>
  </div>
);

export default PortfolioDemo;

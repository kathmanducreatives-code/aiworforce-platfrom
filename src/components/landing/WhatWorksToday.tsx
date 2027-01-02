import { Link } from 'react-router-dom';
import { AREAS, STATUS, STATUSES } from './capabilities';
import PortfolioDemo from './PortfolioDemo';
import { StatusChip } from './StatusChip';

/** The same list as /features, sorted by how far each part is. */
const WhatWorksToday = () => (
  <section id="what-works" className="relative px-4 py-28 md:py-36">
    <div className="max-w-6xl mx-auto">
      <div className="text-center mb-14">
        <p className="font-mono text-xs uppercase tracking-[0.15em] mb-4 text-emerald-400 font-semibold">◆ WHERE WE ARE</p>
        <h2 className="font-display font-black text-[clamp(1.5rem,3.5vw,3rem)] leading-[1.1] tracking-[-0.03em] text-white">
          What works, and what does not yet.
        </h2>
      </div>
      <div className="grid md:grid-cols-3 gap-5">
        {STATUSES.map((status) => (
          <div key={status} className="rounded-2xl border border-white/[0.08] bg-white/[0.02] p-6">
            <h3><StatusChip status={status} /></h3>
            <p className="text-sm text-white/60 mt-3 mb-5">{STATUS[status].meaning}</p>
            <ul className="space-y-3">
              {AREAS.flatMap((area) => (area.items[status] ?? []).map((text) => (
                <li key={text} className="text-sm leading-snug text-white/80">
                  {text}
                  {area.employee && <span className="text-white/55"> · {area.title}</span>}
                </li>
              )))}
            </ul>
          </div>
        ))}
      </div>
      <p className="text-center mt-10">
        <Link to="/features" className="text-sm font-semibold text-emerald-400 hover:underline">See it for each AI employee</Link>
      </p>
      <PortfolioDemo className="max-w-2xl mx-auto mt-12" />
    </div>
  </section>
);

export default WhatWorksToday;

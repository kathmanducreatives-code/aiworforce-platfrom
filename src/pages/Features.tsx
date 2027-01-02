import { Link } from 'react-router-dom';
import Header from '@/components/Header';
import Footer from '@/components/landing/Footer';
import { EMPLOYEE_BY_ID } from '@/components/landing/employees';
import { EmployeeAvatar } from '@/components/landing/EmployeePortrait';
import { AREAS, STATUS, STATUSES } from '@/components/landing/capabilities';
import { StatusChip } from '@/components/landing/StatusChip';
import { usePublicPage } from '@/hooks/usePublicPage';

const Features = () => {
  usePublicPage(
    'What Agentory does today — works, beta and planned',
    'What each Agentory AI employee can do today, what is in beta, and what is planned: signals, company checks, priorities and content drafts.',
    '/features',
  );
  return (
    <div className="min-h-screen bg-deep-space font-display text-white">
      <Header />
      <main id="main" className="relative z-10 max-w-5xl mx-auto px-6 pt-32 pb-24">
        <p className="font-mono text-xs uppercase tracking-[0.15em] text-emerald-400 font-semibold mb-4">Early access</p>
        <h1 className="font-black text-4xl md:text-5xl leading-[1.05] tracking-[-0.03em] mb-6">What Agentory does today</h1>
        <p className="text-white/70 text-lg leading-relaxed max-w-2xl mb-8">
          Four AI employees work from one description of your company. Here is how far each part is.
        </p>
        <dl className="grid sm:grid-cols-3 gap-5 mb-14">
          {STATUSES.map((status) => (
            <div key={status}>
              <dt><StatusChip status={status} /></dt>
              <dd className="text-sm text-white/65 mt-2">{STATUS[status].meaning}</dd>
            </div>
          ))}
        </dl>
        <div className="grid md:grid-cols-2 gap-5">
          {AREAS.map((area) => {
            const employee = area.employee && EMPLOYEE_BY_ID[area.employee];
            return (
              <section key={area.title} className="rounded-2xl border border-white/[0.08] bg-white/[0.02] p-6 flex flex-col">
                <div className="flex items-center gap-3 mb-5 min-h-11">
                  {employee && <EmployeeAvatar employee={employee} size={44} />}
                  <div>
                    <h2 className="font-bold text-lg" style={employee ? { color: employee.accent } : undefined}>{area.title}</h2>
                    <p className="text-sm text-white/60">{area.subtitle}</p>
                  </div>
                </div>
                <div className="space-y-5 mb-5">
                  {STATUSES.filter((status) => area.items[status]).map((status) => (
                    <div key={status}>
                      <StatusChip status={status} />
                      <ul className="list-disc pl-5 mt-2.5 space-y-1.5 text-[15px] text-white/80 marker:text-white/40">
                        {area.items[status]!.map((text) => <li key={text}>{text}</li>)}
                      </ul>
                    </div>
                  ))}
                </div>
                <p className="text-sm text-white/65 mt-auto pt-4 border-t border-white/[0.08]">{area.limit}</p>
              </section>
            );
          })}
        </div>
        <Link to="/get-demo" className="inline-flex mt-14 rounded-full bg-emerald-700 hover:bg-emerald-800 px-7 py-3 font-semibold transition-colors">Ask for a demo</Link>
      </main>
      <Footer />
    </div>
  );
};

export default Features;

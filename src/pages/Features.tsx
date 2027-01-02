import { Link } from 'react-router-dom';
import Header from '@/components/Header';
import Footer from '@/components/landing/Footer';
import { WORKFORCE, type EmployeeId } from '@/components/landing/employees';
import { EmployeeAvatar } from '@/components/landing/EmployeePortrait';

/** What each employee does in early access, and where it stops. Keep both lines true to the product. */
const WORK: Partial<Record<EmployeeId, { does: string[]; not: string }>> = {
  lisa: {
    does: ['Finds plant openings, expansions and leadership changes in business news', 'Shows the source and the date of every signal', 'Marks a story that only one source reports'],
    not: 'Lisa looks when you start a scan. It does not watch the market around the clock.',
  },
  atlas: {
    does: ['Checks a company you name, or one from a signal', 'Reads its company profile and its own website', 'Answers qualified, rejected, or not enough proof, with reasons'],
    not: 'Atlas shows the most a paid check can cost, and waits for your yes.',
  },
  orion: {
    does: ['Puts checked companies in order', 'Shows the evidence behind each suggestion', 'Says what is still unknown'],
    not: 'Orion suggests. You decide.',
  },
  lyra: {
    does: ['Drafts posts, and replies to a post you paste', 'Uses your company context and the sources you choose', 'Flags figures and quotes that have no source'],
    not: 'Lyra writes a first draft. You finish it and post it yourself.',
  },
};

const NOT_YET = ['Sending emails or messages for you', 'Posting to LinkedIn', 'Finding personal contact details', 'Creating images', 'Watching funding, hiring or price changes', 'Companies outside the United States'];

const Features = () => (
  <div className="min-h-screen bg-deep-space font-display text-white">
    <Header />
    <main className="relative z-10 max-w-5xl mx-auto px-6 pt-32 pb-24">
      <p className="font-mono text-xs uppercase tracking-[0.15em] text-emerald-400 font-semibold mb-4">Early access</p>
      <h1 className="font-black text-4xl md:text-5xl leading-[1.05] tracking-[-0.03em] mb-6">What Agentory does today</h1>
      <p className="text-white/60 text-lg leading-relaxed max-w-2xl mb-14">
        Four AI employees work from one description of your company. We set it up with you and check the results together.
      </p>
      <div className="grid md:grid-cols-2 gap-5">
        {WORKFORCE.map((e) => {
          const w = WORK[e.id];
          return w && (
            <section key={e.id} className="rounded-2xl border border-white/[0.08] bg-white/[0.02] p-6">
              <div className="flex items-center gap-3 mb-4">
                <EmployeeAvatar employee={e} size={44} />
                <div><h2 className="font-bold text-lg" style={{ color: e.accent }}>{e.name}</h2><p className="text-sm text-white/45">{e.function}</p></div>
              </div>
              <ul className="list-disc pl-5 space-y-2 text-[15px] text-white/75 marker:text-white/30">{w.does.map((d) => <li key={d}>{d}</li>)}</ul>
              <p className="text-sm text-white/50 mt-4 pt-4 border-t border-white/[0.06]">{w.not}</p>
            </section>
          );
        })}
      </div>
      <section className="mt-16">
        <h2 className="font-bold text-2xl mb-3">What it does not do yet</h2>
        <ul className="list-disc pl-5 grid sm:grid-cols-2 gap-x-10 gap-y-2 text-white/65 marker:text-white/30">{NOT_YET.map((n) => <li key={n}>{n}</li>)}</ul>
      </section>
      <Link to="/get-demo" className="inline-flex mt-14 rounded-full bg-emerald-600 hover:bg-emerald-500 px-7 py-3 font-semibold transition-colors">Ask for a demo</Link>
    </main>
    <Footer />
  </div>
);

export default Features;

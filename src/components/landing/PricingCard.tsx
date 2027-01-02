import { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { Check, ArrowRight } from 'lucide-react';
import { PRICING_PLANS } from '@/lib/pricing/plans';

/**
 * Hidden from the landing page for now. Deliberately a display filter rather
 * than a change to `plans.ts`, which billing, the credit drawer and the ledger
 * all read — deleting the tiers there would break anyone already on them.
 */
const HIDDEN_ON_LANDING = ['free_trial', 'growth', 'scale'];

gsap.registerPlugin(ScrollTrigger);

/** What is on offer now. The prices beside it are proposals, and nobody can buy them. */
const EARLY_ACCESS = [
  'Free while we test it with you',
  'One person per company',
  'We set up your account together',
  'You see the price of each paid company check first',
  'Draft content that you finish and post yourself',
];

/** `heading` is h1 on the page that is only about pricing. */
const PricingCard = ({ heading: Heading = 'h2' }: { heading?: 'h1' | 'h2' }) => {
  const PlanHeading = Heading === 'h1' ? 'h2' : 'h3';
  const sectionRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const ctx = gsap.context(() => {
      gsap.fromTo(
        cardRef.current,
        { opacity: 0, y: 40 },
        {
          opacity: 1, y: 0, duration: 0.8, ease: 'power3.out',
          scrollTrigger: { trigger: sectionRef.current, start: 'top 70%', toggleActions: 'play none none none' },
        },
      );
    }, sectionRef);
    return () => ctx.revert();
  }, []);

  return (
    <section
      ref={sectionRef}
      id="pricing"
      className="relative px-4 py-28 md:py-36"
      style={{ borderBottom: '1px solid rgba(255,255,255,0.05)' }}
    >
      <div className="text-center mb-14 max-w-[820px] mx-auto">
        <p className="font-mono text-xs uppercase tracking-[0.15em] mb-4 text-emerald-400 font-semibold">◆ PRICING</p>
        <Heading className="font-display font-black text-[clamp(1.5rem,3.5vw,3rem)] leading-[1.1] tracking-[-0.03em] text-white">
          Free in early access.<br />Proposed prices after that.
        </Heading>
        <p className="mt-5 text-[15px] text-white/65 leading-relaxed">
          Nothing is on sale. The monthly prices below are a proposal, not an offer, and they can change before we sell
          anything. Early access does not become a paid plan by itself. Credits are used when your AI employees do paid work, such as checking a company.
        </p>
      </div>

      <div ref={cardRef} className="max-w-[1020px] mx-auto opacity-0">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 items-stretch">
          <div
            className="rounded-2xl p-6 flex flex-col h-full"
            style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(0,255,148,0.35)', boxShadow: '0 0 40px rgba(0,255,148,0.08)' }}
          >
            <PlanHeading className="font-display font-bold text-white text-[17px]">Early access</PlanHeading>
            <p className="font-mono font-black text-white text-4xl mt-3">Free</p>
            <ul className="space-y-2 mt-5 mb-6">
              {EARLY_ACCESS.map((f) => (
                <li key={f} className="flex items-start gap-2">
                  <Check className="w-3.5 h-3.5 text-emerald-400 mt-1 shrink-0" />
                  <span className="text-[13.5px] text-white/65 leading-snug">{f}</span>
                </li>
              ))}
            </ul>
            <Link
              to="/get-demo"
              className="mt-auto w-full inline-flex items-center justify-center gap-1.5 font-semibold py-2.5 rounded-lg transition-all text-[13.5px] bg-emerald-700 hover:bg-emerald-800 text-white"
            >
              Ask for a demo <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
          {PRICING_PLANS.filter((plan) => !HIDDEN_ON_LANDING.includes(plan.id)).map((plan) => (
            <div
              key={plan.id}
              className="rounded-2xl p-6 flex flex-col h-full"
              style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.06)' }}
            >
              <div className="flex items-center justify-between gap-3">
                <PlanHeading className="font-display font-bold text-white text-[17px]">{plan.name}</PlanHeading>
                <span className="text-[11px] text-white/70 border border-white/25 rounded-full px-2.5 py-0.5">Proposed</span>
              </div>
              <p className="tabular-nums mt-3">
                <span className="font-mono font-black text-white/70 text-4xl">€{plan.priceMonthly}</span>
                <span className="text-xs text-white/60">/month</span>
              </p>
              <p className="text-[13.5px] text-white/65 mt-5 leading-snug">{plan.description}</p>
              <p className="mt-3 text-[13.5px] text-white/65 tabular-nums">
                {plan.credits.toLocaleString()} credits a month · {plan.seats} {plan.seats > 1 ? 'people' : 'person'}
              </p>
              <p className="mt-auto pt-6 text-[13px] text-white/60">Proposed price. Not on sale.</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
};

export default PricingCard;

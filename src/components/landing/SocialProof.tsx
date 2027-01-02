import { useEffect, useRef } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { Check } from 'lucide-react';
import { EMPLOYEE_BY_ID, type EmployeeId } from './employees';
import { EmployeeAvatar } from './EmployeePortrait';

gsap.registerPlugin(ScrollTrigger);

// NOT TESTIMONIALS. These cards previously carried anonymous quotes with
// specific financial claims that nothing sourced. The section, cards, chips and
// animation are unchanged; the content is now a description of the work
// Agentory actually does, which needs no attribution to be true.
const useCases = [
    { body: "Find plant openings, expansions and leadership changes in the news, with the source and the date.", name: "Signals", who: ["lisa"] as EmployeeId[] },
    { body: "Check a company against your rules, and say which one to look at first, with the reasons.", name: "Company checks", who: ["atlas", "orion"] as EmployeeId[] },
    { body: "Draft posts and replies from your company context and the sources you choose, for you to finish and post.", name: "Content drafts", who: ["lyra"] as EmployeeId[] },
];

const stages = ['Signals', 'Company checks', 'Priorities', 'Post drafts', 'Replies'];

const SocialProof = () => {
    const sectionRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const ctx = gsap.context(() => {
            const cards = sectionRef.current?.querySelectorAll('.test-card');
            if (cards) {
                cards.forEach((card, i) => {
                    gsap.fromTo(card, { opacity: 0, y: 30 }, {
                        opacity: 1, y: 0, duration: 0.6, delay: i * 0.15, ease: 'power3.out',
                        scrollTrigger: { trigger: sectionRef.current, start: 'top 65%', toggleActions: 'play none none none' },
                    });
                });
            }
        }, sectionRef);
        return () => ctx.revert();
    }, []);

    return (
        <section ref={sectionRef} className="relative px-4 py-28 md:py-36">
            <div className="max-w-5xl mx-auto">
                <div className="text-center mb-14">
                    <p className="font-mono text-xs uppercase tracking-[0.15em] mb-4 text-emerald-400 font-semibold">◆ WHAT AGENTORY DOES</p>
                    <h2 className="font-display font-black text-[clamp(1.5rem,3.5vw,3rem)] leading-[1.1] tracking-[-0.03em] text-white">
                        Work you can hand over.
                    </h2>
                </div>
                <div className="flex flex-wrap justify-center gap-4 mb-14">
                    {stages.map((s) => (
                        <span key={s} className="text-xs font-medium text-white/30 bg-white/[0.03] border border-white/[0.06] px-3 py-1.5 rounded-full">{s}</span>
                    ))}
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    {useCases.map((t, i) => (
                        <div key={i} className="test-card glass rounded-2xl p-6 opacity-0 border-l-2 border-l-emerald-500/30 hover:border-l-emerald-500/60 transition-all duration-300">
                            <Check className="w-5 h-5 text-emerald-500/50 mb-4" />
                            <p className="text-sm text-white/50 leading-relaxed mb-5">{t.body}</p>
                            <div className="flex items-center justify-between">
                                <div>
                                    <p className="text-sm font-semibold text-white/60">{t.name}</p>
                                </div>
                                {/* Who handles this, rather than an invented metric. */}
                                <span className="flex items-center -space-x-2">
                                    {t.who.map((id) => {
                                        const employee = EMPLOYEE_BY_ID[id];
                                        return employee ? <EmployeeAvatar key={id} employee={employee} size={24} /> : null;
                                    })}
                                </span>
                            </div>
                        </div>
                    ))}
                </div>
                <p className="text-center text-xs text-white/20 mt-8">
                    What Agentory does in early access.
                </p>
            </div>
        </section>
    );
};

export default SocialProof;
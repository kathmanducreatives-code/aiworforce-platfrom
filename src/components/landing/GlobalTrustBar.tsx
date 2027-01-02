import { Lock, ShieldCheck, CircleDollarSign, Hand } from "lucide-react";

/** Only what is true of the product today. */
const FACTS = [
  { icon: CircleDollarSign, label: "You approve each paid company search" },
  { icon: Hand, label: "Nothing is sent or posted for you" },
  { icon: Lock, label: "Encrypted at rest" },
  { icon: ShieldCheck, label: "Encrypted in transit" },
];

const GlobalTrustBar = () => (
  <section className="relative z-10 w-full border-y border-white/[0.04] bg-white/[0.02]">
    <div className="max-w-7xl mx-auto px-6 py-4 flex flex-wrap items-center justify-center gap-3">
      {FACTS.map((f) => (
        <div key={f.label} className="flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-white/[0.06] bg-white/[0.03] text-xs text-white/50 font-medium">
          <f.icon className="w-3 h-3" />
          {f.label}
        </div>
      ))}
    </div>
  </section>
);

export default GlobalTrustBar;

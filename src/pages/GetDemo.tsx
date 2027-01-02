import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import Header from '@/components/Header';
import Footer from '@/components/landing/Footer';
import { CONTACT_EMAIL } from '@/lib/contact';

/** What the visitor typed, as an email they send themselves. Nothing is stored or sent from this page. */
const mailto = (f: Record<string, FormDataEntryValue>) => `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(`Early access: ${f.company}`)}&body=${encodeURIComponent(
  `Name: ${f.name}\nCompany: ${f.company}\nWebsite: ${f.website}\n\nWho we sell to:\n${f.market}\n`)}`;

const STEPS = [
  ['You write to us', 'Tell us what you sell and to whom.'],
  ['We show you Agentory', 'On examples we have checked. We say what works today and what does not.'],
  ['We decide together', 'If it fits, we set up your account with you. If it does not, we say so.'],
];

const GetDemo = () => {
  const [opened, setOpened] = useState(false);
  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    window.location.href = mailto(Object.fromEntries(new FormData(e.currentTarget)));
    setOpened(true);
  };
  return (
    <div className="min-h-screen bg-deep-space font-display text-white">
      <Header />
      <main className="relative z-10 max-w-5xl mx-auto px-6 pt-32 pb-24 grid lg:grid-cols-2 gap-14">
        <div>
          <p className="font-mono text-xs uppercase tracking-[0.15em] text-emerald-400 font-semibold mb-4">Early access</p>
          <h1 className="font-black text-4xl md:text-5xl leading-[1.05] tracking-[-0.03em] mb-6">Ask for a demo</h1>
          <p className="text-white/60 text-lg leading-relaxed mb-10">
            Agentory is in early access with a small number of companies. Today it fits best if you sell to other
            businesses in the United States.
          </p>
          <ol className="space-y-6">
            {STEPS.map(([title, text], i) => (
              <li key={title} className="flex gap-4">
                <span className="w-7 h-7 shrink-0 rounded-full bg-emerald-600 text-sm font-bold flex items-center justify-center">{i + 1}</span>
                <div><p className="font-semibold">{title}</p><p className="text-sm text-white/50 mt-1">{text}</p></div>
              </li>
            ))}
          </ol>
        </div>
        <form onSubmit={submit} className="rounded-2xl border border-white/[0.08] bg-white/[0.02] p-6 md:p-8 space-y-5 h-fit">
          <div className="space-y-2"><Label htmlFor="name">Your name</Label><Input id="name" name="name" autoComplete="name" required /></div>
          <div className="space-y-2"><Label htmlFor="company">Company</Label><Input id="company" name="company" autoComplete="organization" required /></div>
          <div className="space-y-2"><Label htmlFor="website">Website</Label><Input id="website" name="website" autoComplete="url" /></div>
          <div className="space-y-2"><Label htmlFor="market">Who do you sell to?</Label><Textarea id="market" name="market" rows={4} required placeholder="For example: manufacturers with 50 to 500 people in the United States" /></div>
          <Button type="submit" className="w-full bg-emerald-600 hover:bg-emerald-500 text-white">Write the email</Button>
          <p className="text-sm text-white/50" role="status">
            {opened ? 'Your mail app should now show the message. It reaches us when you press send there. If nothing opened, write to ' : 'This opens your own mail app. This page stores nothing. You can also write to '}
            <a href={`mailto:${CONTACT_EMAIL}`} className="text-emerald-400 hover:underline">{CONTACT_EMAIL}</a>.
          </p>
        </form>
      </main>
      <Footer />
    </div>
  );
};

export default GetDemo;

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import Header from '@/components/Header';
import Footer from '@/components/landing/Footer';
import PortfolioDemo from '@/components/landing/PortfolioDemo';
import { CONTACT_EMAIL } from '@/lib/contact';
import { demoRequest, mailto, webMail } from '@/lib/demoRequest';
import { usePublicPage } from '@/hooks/usePublicPage';

const STEPS = [
  ['You write to us', 'Tell us what you sell and to whom.'],
  ['We show you Agentory', 'On examples we ran earlier and checked. We say what works today and what does not.'],
  ['We decide together', 'If it fits, we set up your account with you. If it does not, we say so.'],
];

const QUESTIONS = [
  ['What does it cost?', 'Nothing in early access. The pricing page shows what we propose for later. Early access does not become a paid plan by itself.'],
  ['Is it right for us today?', 'It fits best if you sell to manufacturers and similar businesses in the United States, and a new plant or a new leader is a reason for you to call. It does not fit yet if you need Europe, consumer markets, contact details, or messages sent for you.'],
  ['What will I see in the demo?', 'A signal with its source, a company that fits, one that does not, one we could not decide on, and a draft. We tell you which results were saved earlier.'],
  ['What do you need from me?', 'For the demo, only what you write here. Please leave out anything confidential. If you join, we first agree with you what you share and which services process it.'],
];

const GetDemo = () => {
  const [request, setRequest] = useState<ReturnType<typeof demoRequest> | null>(null);
  const [copied, setCopied] = useState(false);
  usePublicPage(
    'Ask for a demo — Agentory early access',
    'Ask for a demo of Agentory. Early access is free and open to a small number of companies that sell to other businesses in the United States.',
    '/get-demo',
  );

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const next = demoRequest(Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>);
    setRequest(next);
    setCopied(false);
    window.location.href = mailto(next);
  };
  const copy = async () => {
    if (!request) return;
    try {
      await navigator.clipboard.writeText(`To: ${CONTACT_EMAIL}\nSubject: ${request.subject}\n\n${request.body}`);
      setCopied(true);
    } catch { /* The message stays on the page, so it can be selected by hand. */ }
  };
  const link = 'rounded-lg border border-white/20 px-3 py-2 text-sm font-medium text-white hover:bg-white/[0.06]';

  return (
    <div className="min-h-screen bg-deep-space font-display text-white">
      <Header />
      <main id="main" className="relative z-10 max-w-5xl mx-auto px-6 pt-32 pb-24">
        <div className="grid lg:grid-cols-2 gap-14">
          <div>
            <p className="font-mono text-xs uppercase tracking-[0.15em] text-emerald-400 font-semibold mb-4">Free early access</p>
            <h1 className="font-black text-4xl md:text-5xl leading-[1.05] tracking-[-0.03em] mb-6">Ask for a demo</h1>
            <p className="text-white/70 text-lg leading-relaxed mb-10">
              We open early access to a small number of companies at a time. It fits best today if you sell to other
              businesses in the United States.
            </p>
            <ol className="space-y-6">
              {STEPS.map(([title, text], i) => (
                <li key={title} className="flex gap-4">
                  <span aria-hidden="true" className="w-7 h-7 shrink-0 rounded-full bg-emerald-700 text-sm font-bold flex items-center justify-center">{i + 1}</span>
                  <div><p className="font-semibold">{title}</p><p className="text-sm text-white/65 mt-1">{text}</p></div>
                </li>
              ))}
            </ol>
          </div>

          <div>
            <div className="rounded-2xl border border-white/[0.12] bg-white/[0.02] p-6 md:p-8">
              <form onSubmit={submit} className="space-y-5">
                <div className="space-y-2"><Label htmlFor="name">Your name</Label><Input id="name" name="name" autoComplete="name" maxLength={100} required /></div>
                <div className="space-y-2"><Label htmlFor="company">Company</Label><Input id="company" name="company" autoComplete="organization" maxLength={100} required /></div>
                <div className="space-y-2"><Label htmlFor="website">Website (optional)</Label><Input id="website" name="website" autoComplete="url" inputMode="url" maxLength={200} /></div>
                <div className="space-y-2"><Label htmlFor="market">Who do you sell to?</Label><Textarea id="market" name="market" rows={4} maxLength={800} required placeholder="For example: manufacturers with 50 to 500 people in the United States" /></div>
                <Button type="submit" className="w-full bg-emerald-700 hover:bg-emerald-800 text-white">Write the email</Button>
                <p className="text-sm text-white/65">
                  This opens an email to us, for you to send. This page stores nothing, and it cannot confirm that your email
                  arrived. You can also write to{' '}
                  <a href={`mailto:${CONTACT_EMAIL}`} className="text-emerald-400 underline">{CONTACT_EMAIL}</a>.
                </p>
              </form>

              <div role="status">
                {request && (
                  <div className="mt-6 border-t border-white/[0.12] pt-6">
                    <h2 className="font-semibold">One step left: send it</h2>
                    <p className="text-sm text-white/65 mt-1">
                      Your mail app should show this message. It reaches us when you press send there. If nothing opened, use one of
                      these. We cannot see from here whether it arrived. If your mail app returns an error, it did not reach us.
                    </p>
                    <div className="flex flex-wrap gap-2 mt-4">
                      <a className={link} href={webMail.gmail(request)} target="_blank" rel="noopener noreferrer">Open in Gmail</a>
                      <a className={link} href={webMail.outlook(request)} target="_blank" rel="noopener noreferrer">Open in Outlook</a>
                      <button type="button" className={link} onClick={copy}>{copied ? 'Copied' : 'Copy the message'}</button>
                    </div>
                    <pre className="mt-4 whitespace-pre-wrap break-words rounded-lg bg-black/40 p-4 font-sans text-sm text-white/75">{`To: ${CONTACT_EMAIL}\n${request.body}`}</pre>
                  </div>
                )}
              </div>
            </div>
            <PortfolioDemo className="mt-6" />
          </div>
        </div>

        <section className="mt-20">
          <h2 className="font-bold text-2xl mb-8">Before you ask</h2>
          <dl className="grid md:grid-cols-2 gap-x-14 gap-y-8">
            {QUESTIONS.map(([question, answer]) => (
              <div key={question}><dt className="font-semibold">{question}</dt><dd className="text-sm leading-relaxed text-white/65 mt-2">{answer}</dd></div>
            ))}
          </dl>
        </section>
      </main>
      <Footer />
    </div>
  );
};

export default GetDemo;

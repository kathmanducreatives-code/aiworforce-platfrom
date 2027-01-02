import Header from "@/components/Header";
import Footer from "@/components/landing/Footer";
import { DigitalBlueprintBg } from "@/components/shared/DigitalBlueprintBg";
import { useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { useEffect, useRef } from "react";
import { usePublicPage } from "@/hooks/usePublicPage";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import HeroHook from "@/components/landing/HeroHook";
import { TransformationSection } from "@/components/landing/TransformationSection";
import ProductScreening from "@/components/landing/ProductScreening";
import TimeMath from "@/components/landing/TimeMath";
import WhatWorksToday from "@/components/landing/WhatWorksToday";
import PricingCard from "@/components/landing/PricingCard";
import MarqueeBanner from "@/components/landing/MarqueeBanner";
import { ExpertJourney } from "@/components/landing/ExpertJourney";
import MeetTheTeamSection from "@/components/landing/MeetTheTeamSection";
import GlobalTrustBar from "@/components/landing/GlobalTrustBar";
import EcosystemSection from "@/components/landing/EcosystemSection";
import DayTimelineSection from "@/components/landing/DayTimelineSection";

gsap.registerPlugin(ScrollTrigger);
ScrollTrigger.config({ limitCallbacks: true });

const Landing = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { hash } = useLocation();
  const mainRef = useRef<HTMLElement>(null);
  usePublicPage(
    'Agentory — AI employees for companies that sell to businesses',
    'AI employees that read business news, check companies against your rules, suggest who to look at first, and draft your content. Free in early access.',
    '/',
  );

  useEffect(() => {
    if (user) {
      navigate('/dashboard');
    }
    return () => { };
  }, [user, navigate]);

  // Pinned sections measure where they start once. On a phone the page gets
  // shorter right after that, which drew them over the sections below. Measure
  // again whenever the height of the page changes.
  useEffect(() => {
    const el = mainRef.current;
    if (!el) return;
    let height = el.offsetHeight;
    let timer: ReturnType<typeof setTimeout>;
    const observer = new ResizeObserver(() => {
      if (el.offsetHeight === height) return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        ScrollTrigger.refresh();
        height = el.offsetHeight;
      }, 150);
    });
    observer.observe(el);
    return () => { clearTimeout(timer); observer.disconnect(); };
  }, []);

  // A link from another page, such as /#pricing. The browser looks for the
  // target before this page exists, so find it again once it does.
  useEffect(() => {
    if (!hash) return;
    const t = setTimeout(() => document.getElementById(hash.slice(1))?.scrollIntoView(), 600);
    return () => clearTimeout(t);
  }, [hash]);

  return (
    <div className="min-h-screen relative bg-deep-space font-display text-white">
      <DigitalBlueprintBg />

      {/* 1. Sticky Nav */}
      <Header />

      <main id="main" ref={mainRef} className="relative z-10 w-full">
        {/* 2. Hero */}
        <HeroHook />
        {/* 3. Global Trust Bar */}
        <GlobalTrustBar />
        {/* 4. The Problem (Transformation) */}
        <TransformationSection />
        {/* 5. Your AI Team — portraits + powered by */}
        {/* 6. They work together — war room simulation (#how-it-works) */}
        <MeetTheTeamSection />
        {/*
          7. Under the hood — the tool orbit.
          MOVED from position 4. Leading with the tools read as an integration
          marketplace; the same orbit means "you never manage any of this" only
          once the reader already knows there are AI employees using it.
        */}
        <EcosystemSection />
        {/*
          8-9. One job followed through, then the four employees. Every section
          on this page shows only what early access offers; /features lists it.
        */}
        <ProductScreening />
        <ExpertJourney />
        {/* 11. A Monday with your AI team */}
        <DayTimelineSection />
        {/* 12. What this replaces */}
        <TimeMath />
        {/* 13. What works, what is in beta, what is planned */}
        <WhatWorksToday />
        {/* 15. Pricing */}
        <PricingCard />
        {/* 16. FAQ (#faq) */}
        {/* 17. Global */}
        {/* 18. Marquee */}
        <MarqueeBanner />
        {/* 19. Final CTA */}
      </main>

      {/* 20. Footer */}
      <Footer />
    </div>
  );
};

export default Landing;

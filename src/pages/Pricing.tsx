import Header from '@/components/Header';
import Footer from '@/components/landing/Footer';
import PricingCard from '@/components/landing/PricingCard';
import { usePublicPage } from '@/hooks/usePublicPage';

/** The same prices as the home page, from the same list. */
const Pricing = () => {
  usePublicPage(
    'Agentory pricing — free in early access',
    'Agentory is free in early access. See the monthly prices we propose for later. Nothing is on sale yet.',
    '/pricing',
  );
  return (
    <div className="min-h-screen bg-deep-space font-display text-white">
      <Header />
      <main id="main" className="relative z-10 pt-10"><PricingCard heading="h1" /></main>
      <Footer />
    </div>
  );
};

export default Pricing;

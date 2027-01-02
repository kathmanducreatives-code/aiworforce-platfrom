import Header from '@/components/Header';
import Footer from '@/components/landing/Footer';
import PricingCard from '@/components/landing/PricingCard';

/** The same prices as the home page, from the same list. */
const Pricing = () => (
  <div className="min-h-screen bg-deep-space font-display text-white">
    <Header />
    <main className="relative z-10 pt-10"><PricingCard /></main>
    <Footer />
  </div>
);

export default Pricing;

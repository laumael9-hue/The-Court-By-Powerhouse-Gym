import { Header } from "@/components/landing/Header";
import { Hero } from "@/components/landing/Hero";
import { Rates } from "@/components/landing/Rates";
import { Hours } from "@/components/landing/Hours";
import { HowItWorks } from "@/components/landing/HowItWorks";
import { OwnerMessage } from "@/components/landing/OwnerMessage";
import { Location } from "@/components/landing/Location";
import { Footer } from "@/components/landing/Footer";
import { BookNowButton } from "@/components/landing/BookNowButton";
import { StickyBookBar } from "@/components/motion/StickyBookBar";

export default function Home() {
  return (
    <>
      <div className="relative">
        <Header />
        <main>
          <Hero />
          <Rates />
          <Hours />
          <HowItWorks />
          <OwnerMessage />
          <Location />
          <section className="mx-auto max-w-6xl px-4 pb-16 text-center">
            <BookNowButton className="w-full sm:w-auto" />
          </section>
        </main>
      </div>
      <Footer />
      <StickyBookBar />
    </>
  );
}

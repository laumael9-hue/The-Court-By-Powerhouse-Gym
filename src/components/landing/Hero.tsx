import { venue } from "@/config/venue";
import { formatHour, formatPeso } from "@/lib/pricing";
import { BookNowButton } from "./BookNowButton";
import { SpeedLines } from "./SpeedLines";
import { HeroBackground } from "./HeroBackground";
import { HeroHeadline } from "./HeroHeadline";
import { Reveal } from "@/components/motion/Reveal";

export function Hero() {
  return (
    <section className="relative isolate flex min-h-[88svh] items-end overflow-hidden">
      {/* Aerial court photo, darkened so text stays readable */}
      <HeroBackground />
      <div className="absolute inset-0 -z-10 bg-gradient-to-b from-court-bg/70 via-court-bg/55 to-court-bg" />

      <div className="mx-auto w-full max-w-6xl px-4 pb-12 pt-28">
        <p className="inline-flex items-center gap-2 rounded-full border border-court-teal/50 bg-court-bg/60 px-3 py-1 text-sm text-court-teal backdrop-blur">
          <span className="size-2 rounded-full bg-court-teal" /> Lit for night play · {venue.city}
        </p>
        <HeroHeadline />
        <SpeedLines className="mt-3 h-4 w-48 sm:w-72" />
        <Reveal delay={0.6}>
        <p className="mt-4 max-w-md text-lg text-white/85">
          Book the court in under a minute. Pick a slot, pay by QR, done. Open {formatHour(venue.openHour)} to{" "}
          {formatHour(venue.closeHour)}, from {formatPeso(venue.dayRate)}/hr ({formatPeso(venue.memberRate)} for gym members).
        </p>
        <div className="mt-8 flex flex-col gap-3 sm:flex-row">
          <BookNowButton className="w-full sm:w-auto" />
        </div>
        </Reveal>
      </div>
    </section>
  );
}

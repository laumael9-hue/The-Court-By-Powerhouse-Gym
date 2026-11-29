import Image from "next/image";
import { venue } from "@/config/venue";
import { formatHour, formatPeso } from "@/lib/pricing";
import { BookNowButton } from "./BookNowButton";
import { SpeedLines } from "./SpeedLines";

export function Hero() {
  return (
    <section className="relative isolate flex min-h-[88svh] items-end overflow-hidden">
      {/* Aerial court photo, darkened so text stays readable */}
      <Image
        src="/brand/court-aerial.jpg"
        alt="Aerial view of the outdoor pickleball court with teal kitchen lines"
        fill
        preload
        sizes="100vw"
        className="-z-20 object-cover object-center"
      />
      <div className="absolute inset-0 -z-10 bg-gradient-to-b from-court-bg/70 via-court-bg/55 to-court-bg" />

      <div className="mx-auto w-full max-w-6xl px-4 pb-12 pt-28">
        <p className="inline-flex items-center gap-2 rounded-full border border-court-teal/50 bg-court-bg/60 px-3 py-1 text-sm text-court-teal backdrop-blur">
          <span className="size-2 rounded-full bg-court-teal" /> Lit for night play · {venue.city}
        </p>
        <h1 className="font-headline mt-4 text-6xl sm:text-8xl">
          Play under <span className="text-court-red">the lights</span>
        </h1>
        <SpeedLines className="mt-3 h-4 w-48 sm:w-72" />
        <p className="mt-4 max-w-md text-lg text-white/85">
          Book the court in under a minute. Pick a slot, pay by QR, done. Open {formatHour(venue.openHour)} to{" "}
          {formatHour(venue.closeHour)}, from {formatPeso(venue.dayRate)}/hr ({formatPeso(venue.memberRate)} for gym members).
        </p>
        <div className="mt-8 flex flex-col gap-3 sm:flex-row">
          <BookNowButton className="w-full sm:w-auto" />
        </div>
      </div>
    </section>
  );
}

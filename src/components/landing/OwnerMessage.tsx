import { SpeedLines } from "./SpeedLines";
import { Reveal } from "@/components/motion/Reveal";

// The line aimed at the venue owner: why this site exists.
export function OwnerMessage() {
  return (
    <section className="mx-auto max-w-6xl px-4 py-16 text-center">
      <Reveal>
      <p className="font-headline text-4xl sm:text-6xl">
        No more &lsquo;available pa ba?&rsquo; messages at <span className="text-court-red">11 PM.</span>
      </p>
      </Reveal>
      <SpeedLines className="mx-auto mt-4 h-4 w-56" />
      <p className="mx-auto mt-4 max-w-lg text-court-gray">
        Players see open slots and book themselves. The owner just checks payments.
      </p>
    </section>
  );
}

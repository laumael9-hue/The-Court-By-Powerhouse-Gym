import { venue } from "@/config/venue";
import { formatHour } from "@/lib/pricing";
import { SectionHeading } from "./SectionHeading";
import { Reveal } from "@/components/motion/Reveal";

export function Hours() {
  return (
    <section id="hours" className="mx-auto max-w-6xl px-4 py-14">
      <SectionHeading eyebrow="Hours" title="Open daily, late" />
      <Reveal className="flex items-center justify-between gap-4 rounded-2xl border border-court-line bg-court-card p-6">
        <span className="text-lg">Monday to Sunday</span>
        <span className="font-headline text-3xl text-court-teal">
          {formatHour(venue.openHour)} to {formatHour(venue.closeHour)}
        </span>
      </Reveal>
    </section>
  );
}

import { MapPin } from "lucide-react";
import { Button } from "@/components/ui/button";
import { venue } from "@/config/venue";
import { SectionHeading } from "./SectionHeading";
import { Reveal } from "@/components/motion/Reveal";

export function Location() {
  return (
    <section id="location" className="mx-auto max-w-6xl px-4 py-14">
      <SectionHeading eyebrow="Location" title="Find the court" />
      <Reveal className="flex flex-col gap-4 rounded-2xl border border-court-line bg-court-card p-6 sm:flex-row sm:items-center sm:justify-between">
        <p className="flex items-start gap-3 text-lg">
          <MapPin className="mt-1 size-5 shrink-0 text-court-red" aria-hidden="true" />
          <span>{venue.address}</span>
        </p>
        <Button asChild variant="outline">
          <a href={venue.mapsUrl} target="_blank" rel="noopener noreferrer">Open in Google Maps</a>
        </Button>
      </Reveal>
    </section>
  );
}

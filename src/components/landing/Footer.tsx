import { venue } from "@/config/venue";

export function Footer() {
  return (
    <footer className="border-t border-court-line">
      <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-10 text-court-gray sm:flex-row sm:justify-between">
        <div>
          <p className="font-headline text-2xl text-white">{venue.name}</p>
          <p className="mt-1">{venue.city}</p>
        </div>
        <div className="flex flex-col gap-1 sm:items-end">
          <a className="inline-flex min-h-11 items-center hover:text-white" href={venue.facebookUrl} target="_blank" rel="noopener noreferrer">Facebook</a>
          <a className="inline-flex min-h-11 items-center hover:text-white" href={`tel:${venue.phone.replace(/\s/g, "")}`}>{venue.phone}</a>
        </div>
      </div>
      <p className="px-4 pb-24 text-center text-sm text-court-gray/80 sm:pb-8">
        Portfolio demo built by an independent developer. Not affiliated with or endorsed by Powerhouse Gym.
      </p>
    </footer>
  );
}

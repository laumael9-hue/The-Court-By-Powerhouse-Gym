import { venue } from "@/config/venue";
import { formatHour, formatPeso } from "@/lib/pricing";
import { SectionHeading } from "./SectionHeading";

export function Rates() {
  const rates = [
    { label: "Day", from: venue.openHour, to: venue.nightStartHour, price: venue.dayRate, accent: "text-white" },
    { label: "Night", from: venue.nightStartHour, to: venue.closeHour, price: venue.nightRate, accent: "text-court-red" },
  ];
  return (
    <section id="rates" className="mx-auto max-w-6xl px-4 py-14">
      <SectionHeading eyebrow="Rates" title="Simple hourly pricing" />
      <div className="grid gap-4 sm:grid-cols-3">
        {rates.map((r) => (
          <div key={r.label} className="rounded-2xl border border-court-line bg-court-card p-6">
            <p className="text-court-gray">{r.label} · {formatHour(r.from)} to {formatHour(r.to)}</p>
            <p className={`font-headline mt-2 text-6xl ${r.accent}`}>
              {formatPeso(r.price)}<span className="text-2xl text-court-gray">/hr</span>
            </p>
          </div>
        ))}
        {/* Member rate: flat price any time, for Powerhouse Gym members */}
        <div className="rounded-2xl border border-court-teal/50 bg-court-card p-6">
          <p className="text-court-teal">Gym members · any time</p>
          <p className="font-headline mt-2 text-6xl text-court-teal">
            {formatPeso(venue.memberRate)}<span className="text-2xl text-court-gray">/hr</span>
          </p>
        </div>
      </div>
      <p className="mt-4 text-court-gray">1 hour minimum. Book back-to-back hours for longer games.</p>
    </section>
  );
}

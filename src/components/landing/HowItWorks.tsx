import { SectionHeading } from "./SectionHeading";

const steps = [
  { n: "01", title: "Pick a slot", body: "Choose a date and an open hour. Your slot is held for 15 minutes." },
  { n: "02", title: "Pay by QR", body: "Scan GCash, Maya or bank QR, then upload your receipt." },
  { n: "03", title: "Get confirmed", body: "The court checks your payment and you get an email. See you on court." },
];

export function HowItWorks() {
  return (
    <section id="how" className="court-lines border-y border-court-line">
      <div className="mx-auto max-w-6xl px-4 py-14">
        <SectionHeading eyebrow="How it works" title="Three steps to the court" />
        <ol className="grid gap-4 sm:grid-cols-3">
          {steps.map((s) => (
            <li key={s.n} className="rounded-2xl border border-court-line bg-court-card/90 p-6">
              <span className="font-headline text-4xl text-court-red">{s.n}</span>
              <h3 className="font-headline mt-2 text-2xl">{s.title}</h3>
              <p className="mt-2 text-court-gray">{s.body}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

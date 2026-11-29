import { SpeedLines } from "./SpeedLines";

export function SectionHeading({ eyebrow, title }: { eyebrow: string; title: string }) {
  return (
    <div className="mb-6">
      <p className="text-sm font-semibold uppercase tracking-[0.2em] text-court-teal">{eyebrow}</p>
      <h2 className="font-headline mt-1 text-4xl sm:text-5xl">{title}</h2>
      <SpeedLines className="mt-2 h-3 w-28" />
    </div>
  );
}

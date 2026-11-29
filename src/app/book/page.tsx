import type { Metadata } from "next";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { PickleballIcon } from "@/components/landing/PickleballIcon";

export const metadata: Metadata = { title: "Booking opens soon | The Court" };

// Placeholder until Milestone 2 adds the real booking flow.
export default function BookPage() {
  return (
    <main className="court-lines flex min-h-[80dvh] flex-col items-center justify-center px-4 text-center">
      <PickleballIcon className="size-14 text-court-red" spinning />
      <h1 className="font-headline mt-6 text-5xl sm:text-7xl">Booking opens soon</h1>
      <p className="mt-4 max-w-md text-lg text-court-gray">
        Online booking is being built right now. Check back shortly to pick your slot.
      </p>
      <Button asChild variant="outline" className="mt-8">
        <Link href="/">Back to home</Link>
      </Button>
    </main>
  );
}

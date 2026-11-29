import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { BookingFlow } from "@/components/booking/BookingFlow";
import { PickleballIcon } from "@/components/landing/PickleballIcon";

export const metadata: Metadata = { title: "Book the court | The Court" };

export default function BookPage() {
  return (
    <main className="mx-auto max-w-3xl px-4 pb-8 pt-6">
      <Link href="/" className="inline-flex min-h-11 items-center text-court-gray hover:text-white">← The Court</Link>
      <h1 className="font-headline mt-2 text-5xl sm:text-6xl">Book the court</h1>
      <p className="mt-2 text-court-gray">Times are in Philippine time.</p>
      <div className="mt-8">
        {/* BookingFlow renders only in the browser; this spinner is the prerendered placeholder */}
        <Suspense fallback={<div className="flex justify-center py-24"><PickleballIcon className="size-12 text-court-red" spinning /></div>}>
          <BookingFlow />
        </Suspense>
      </div>
    </main>
  );
}

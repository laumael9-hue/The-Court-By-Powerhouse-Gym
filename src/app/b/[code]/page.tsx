import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { BookingStatus } from "@/components/booking/BookingStatus";
import { PickleballIcon } from "@/components/landing/PickleballIcon";

export const metadata: Metadata = { title: "Your booking | The Court" };

// The page reads the code and private token from the URL in the browser,
// so it sits inside Suspense (Next.js renders it on the client).
export default function BookingPage() {
  return (
    <main className="mx-auto max-w-2xl px-4 pb-12 pt-6">
      <Link href="/" className="inline-flex min-h-11 items-center text-court-gray hover:text-white">← The Court</Link>
      <div className="mt-4">
        <Suspense fallback={<div className="flex justify-center py-24"><PickleballIcon className="size-12 text-court-red" spinning /></div>}>
          <BookingStatus />
        </Suspense>
      </div>
    </main>
  );
}

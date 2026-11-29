import Image from "next/image";
import Link from "next/link";
import { venue } from "@/config/venue";
import { BookNowButton } from "./BookNowButton";

export function Header() {
  return (
    <header className="absolute inset-x-0 z-20">
      <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3">
        <Link href="/" className="flex items-center gap-2" aria-label={`${venue.name} home`}>
          <Image src="/brand/the-court-logo-512.png" alt="" width={56} height={56} className="size-14" preload />
          <span className="font-headline hidden text-xl sm:block">The Court</span>
        </Link>
        <BookNowButton size="sm" />
      </div>
    </header>
  );
}

import Link from "next/link";
import { Button } from "@/components/ui/button";
import { PickleballIcon } from "./PickleballIcon";

export function BookNowButton({ size = "lg", className }: { size?: "sm" | "default" | "lg"; className?: string }) {
  return (
    <Button asChild size={size} className={`group ${className ?? ""}`}>
      <Link href="/book">
        {/* Ball spins on hover/tap, like a topspin shot */}
        <PickleballIcon className="size-5 text-white transition-transform duration-500 group-hover:rotate-[360deg] group-active:rotate-[360deg] motion-reduce:transition-none" />
        <span className="font-headline text-xl not-italic tracking-wide sm:italic">Book now</span>
      </Link>
    </Button>
  );
}

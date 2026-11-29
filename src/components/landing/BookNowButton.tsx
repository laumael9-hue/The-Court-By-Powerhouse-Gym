import Link from "next/link";
import { Button } from "@/components/ui/button";
import { PickleballIcon } from "./PickleballIcon";

export function BookNowButton({ size = "lg", className }: { size?: "sm" | "default" | "lg"; className?: string }) {
  return (
    <Button asChild size={size} className={className}>
      <Link href="/book">
        <PickleballIcon className="size-5 text-white" />
        <span className="font-headline text-xl not-italic tracking-wide sm:italic">Book now</span>
      </Link>
    </Button>
  );
}

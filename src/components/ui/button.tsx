// shadcn/ui Button, added by hand (the shadcn CLI host is blocked in this environment)
// and restyled with The Court's brand colors.
import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-court-teal focus-visible:ring-offset-2 focus-visible:ring-offset-court-bg disabled:pointer-events-none disabled:opacity-50",
  {
    variants: {
      variant: {
        default: "bg-court-red text-white hover:bg-[#d90009] shadow-[0_8px_24px_-8px_rgb(253_1_10/0.7)]",
        outline: "border border-court-gray/40 text-white hover:border-white hover:bg-white/5",
        ghost: "text-court-gray hover:text-white hover:bg-white/5",
      },
      size: {
        default: "h-12 px-6 text-base", // 48px tall: comfortable thumb target
        sm: "h-11 px-4 text-sm",
        lg: "h-14 px-8 text-lg",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  /** Render the child (e.g. a Link) with button styles instead of a <button>. */
  asChild?: boolean;
}

export function Button({ className, variant, size, asChild = false, ...props }: ButtonProps) {
  const Comp = asChild ? Slot : "button";
  return <Comp className={cn(buttonVariants({ variant, size, className }))} {...props} />;
}

export { buttonVariants };

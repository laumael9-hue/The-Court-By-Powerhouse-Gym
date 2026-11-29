"use client";
import { MotionConfig } from "motion/react";

// reducedMotion="user": if the phone/OS is set to "reduce motion",
// Motion skips movement animations automatically.
export function MotionProvider({ children }: { children: React.ReactNode }) {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
}

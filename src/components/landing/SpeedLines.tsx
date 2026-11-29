"use client";
import { motion } from "motion/react";

// Red speed-line swoosh, echoing the swoosh around the ball in the logo.
// The lines "draw" themselves from left to right when they scroll into view.
export function SpeedLines({ className = "" }: { className?: string }) {
  const draw = {
    initial: { pathLength: 0 },
    whileInView: { pathLength: 1 },
    viewport: { once: true, amount: 0.8 },
  };
  return (
    <svg viewBox="0 0 200 24" aria-hidden="true" className={className} preserveAspectRatio="none">
      <motion.path {...draw} transition={{ duration: 0.8, ease: "easeOut" }}
        d="M0 18 Q100 -6 200 6" stroke="#fd010a" strokeWidth="4" fill="none" strokeLinecap="round" />
      <motion.path {...draw} transition={{ duration: 0.8, ease: "easeOut", delay: 0.15 }}
        d="M30 22 Q110 6 180 12" stroke="#fd010a" strokeOpacity="0.45" strokeWidth="2" fill="none" strokeLinecap="round" />
    </svg>
  );
}

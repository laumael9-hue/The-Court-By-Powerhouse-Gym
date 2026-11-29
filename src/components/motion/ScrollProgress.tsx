"use client";
import { motion, useScroll, useSpring } from "motion/react";

// Thin red bar across the top that fills as you scroll down the page.
export function ScrollProgress() {
  const { scrollYProgress } = useScroll(); // 0 at top, 1 at bottom
  const scaleX = useSpring(scrollYProgress, { stiffness: 200, damping: 30 }); // smooths jitter
  return (
    <motion.div
      aria-hidden="true"
      style={{ scaleX }}
      className="fixed inset-x-0 top-0 z-50 h-1 origin-left bg-court-red"
    />
  );
}

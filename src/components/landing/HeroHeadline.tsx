"use client";
import { motion } from "motion/react";

const words = [
  { text: "Play", red: false },
  { text: "under", red: false },
  { text: "the", red: true },
  { text: "lights", red: true },
];

// Headline words slide in one after another when the page loads.
export function HeroHeadline() {
  return (
    <h1 className="font-headline mt-4 text-6xl sm:text-8xl">
      {words.map((w, i) => (
        <motion.span
          key={w.text}
          className={`inline-block pr-[0.2em] ${w.red ? "text-court-red" : ""}`}
          initial={{ opacity: 0, x: -40, skewX: -12 }}
          animate={{ opacity: 1, x: 0, skewX: 0 }}
          transition={{ duration: 0.5, delay: 0.15 + i * 0.12, ease: [0.22, 1, 0.36, 1] }}
        >
          {w.text}
        </motion.span>
      ))}
    </h1>
  );
}

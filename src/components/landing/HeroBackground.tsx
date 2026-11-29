"use client";
import { useRef } from "react";
import Image from "next/image";
import { motion, useScroll, useTransform } from "motion/react";

// Court photo with parallax: as you scroll, the photo moves slower than the page
// and zooms in slightly, which gives the hero depth.
export function HeroBackground() {
  const ref = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start start", "end start"] });
  const y = useTransform(scrollYProgress, [0, 1], ["0%", "25%"]);
  const scale = useTransform(scrollYProgress, [0, 1], [1.05, 1.2]);

  return (
    <div ref={ref} className="absolute inset-0 -z-20 overflow-hidden">
      <motion.div style={{ y, scale }} className="absolute inset-0">
        <Image
          src="/brand/court-aerial.jpg"
          alt="Aerial view of the outdoor pickleball court with teal kitchen lines"
          fill
          preload
          sizes="100vw"
          className="object-cover object-center"
        />
      </motion.div>
    </div>
  );
}

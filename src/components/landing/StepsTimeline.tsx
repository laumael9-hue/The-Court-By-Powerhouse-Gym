"use client";
import { useRef } from "react";
import { motion, useScroll, useSpring, useTransform } from "motion/react";
import { PickleballIcon } from "./PickleballIcon";
import { Reveal } from "@/components/motion/Reveal";

type Step = { n: string; title: string; body: string };

// Vertical timeline: a red line fills in and a ball rolls down it as you scroll through the steps.
export function StepsTimeline({ steps }: { steps: Step[] }) {
  const ref = useRef<HTMLOListElement>(null);
  // 0 when the list's top hits 80% down the screen, 1 when its bottom reaches the middle
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start 0.8", "end 0.5"] });
  const progress = useSpring(scrollYProgress, { stiffness: 120, damping: 25 });
  const ballTop = useTransform(progress, [0, 1], ["0%", "100%"]);
  const ballSpin = useTransform(progress, [0, 1], [0, 720]); // rolls as it travels

  return (
    <ol ref={ref} className="relative ml-4 space-y-6 border-l-0 pl-10 sm:ml-6">
      {/* gray track + red fill */}
      <span aria-hidden="true" className="absolute left-0 top-0 h-full w-0.5 bg-court-line" />
      <motion.span
        aria-hidden="true"
        style={{ scaleY: progress }}
        className="absolute left-0 top-0 h-full w-0.5 origin-top bg-court-red"
      />
      <motion.span
        aria-hidden="true"
        style={{ top: ballTop, rotate: ballSpin }}
        className="absolute -left-[11px] -mt-3 block"
      >
        <PickleballIcon className="size-6 text-court-red drop-shadow-[0_0_8px_rgb(253_1_10/0.6)]" />
      </motion.span>

      {steps.map((s, i) => (
        <Reveal as="li" key={s.n} delay={i * 0.05} className="rounded-2xl border border-court-line bg-court-card/90 p-6">
          <span className="font-headline text-4xl text-court-red">{s.n}</span>
          <h3 className="font-headline mt-2 text-2xl">{s.title}</h3>
          <p className="mt-2 text-court-gray">{s.body}</p>
        </Reveal>
      ))}
    </ol>
  );
}

"use client";
import { useEffect, useRef } from "react";
import { animate, useInView, useReducedMotion } from "motion/react";

// Shows a peso price that counts up from 0 when it scrolls into view.
// The server renders the real number, so it still reads correctly without JavaScript.
export function CountUp({ value, prefix = "₱" }: { value: number; prefix?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true, amount: 0.6 });
  const reduce = useReducedMotion();

  // Before it's visible, reset to 0 so the count-up has somewhere to start.
  useEffect(() => {
    if (!reduce && ref.current) ref.current.textContent = `${prefix}0`;
  }, [prefix, reduce]);

  useEffect(() => {
    if (!inView || reduce) return;
    const controls = animate(0, value, {
      duration: 1.1,
      ease: "easeOut",
      onUpdate: (v) => {
        if (ref.current) ref.current.textContent = `${prefix}${Math.round(v)}`;
      },
    });
    return () => controls.stop();
  }, [inView, reduce, value, prefix]);

  return <span ref={ref}>{`${prefix}${value}`}</span>;
}

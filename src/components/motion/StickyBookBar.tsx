"use client";
import { useState } from "react";
import { AnimatePresence, motion, useMotionValueEvent, useScroll } from "motion/react";
import { BookNowButton } from "@/components/landing/BookNowButton";

// Phones only: a "Book now" bar slides up once you've scrolled past the hero,
// so the main action is always one thumb-tap away.
export function StickyBookBar() {
  const { scrollY } = useScroll();
  const [show, setShow] = useState(false);

  useMotionValueEvent(scrollY, "change", (y) => {
    const pastHero = y > window.innerHeight * 0.8;
    const nearBottom = y + window.innerHeight > document.body.scrollHeight - 200; // hide over the footer
    setShow(pastHero && !nearBottom);
  });

  return (
    <AnimatePresence>
      {show && (
        <motion.div
          initial={{ y: 100 }}
          animate={{ y: 0 }}
          exit={{ y: 100 }}
          transition={{ type: "spring", stiffness: 320, damping: 30 }}
          className="fixed inset-x-0 bottom-0 z-40 border-t border-court-line bg-court-bg/90 p-3 backdrop-blur sm:hidden"
        >
          <BookNowButton size="default" className="w-full" />
        </motion.div>
      )}
    </AnimatePresence>
  );
}

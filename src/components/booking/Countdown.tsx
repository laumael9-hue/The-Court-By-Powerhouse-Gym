"use client";
import { useEffect, useState } from "react";

/** "14:59" until `until`; calls onDone once when it reaches zero. */
export function Countdown({ until, onDone }: { until: string; onDone?: () => void }) {
  const end = new Date(until).getTime();
  const [left, setLeft] = useState(() => Math.max(0, end - Date.now()));
  useEffect(() => {
    const id = setInterval(() => {
      const ms = Math.max(0, end - Date.now());
      setLeft(ms);
      if (ms === 0) { clearInterval(id); onDone?.(); }
    }, 1000);
    return () => clearInterval(id);
  }, [end, onDone]);
  const m = Math.floor(left / 60000);
  const s = Math.floor((left % 60000) / 1000);
  return <span className="tabular-nums">{m}:{String(s).padStart(2, "0")}</span>;
}

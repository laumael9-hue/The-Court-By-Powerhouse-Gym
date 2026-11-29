// Red speed-line swoosh, echoing the swoosh around the ball in the logo.
export function SpeedLines({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 200 24" aria-hidden="true" className={className} preserveAspectRatio="none">
      <path d="M0 18 Q100 -6 200 6" stroke="#fd010a" strokeWidth="4" fill="none" strokeLinecap="round" />
      <path d="M30 22 Q110 6 180 12" stroke="#fd010a" strokeOpacity="0.45" strokeWidth="2" fill="none" strokeLinecap="round" />
    </svg>
  );
}

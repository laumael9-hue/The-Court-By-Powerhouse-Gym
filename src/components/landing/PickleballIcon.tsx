// Red pickleball (ball with holes), used on "Book now" and for loading states.
export function PickleballIcon({ className = "size-5", spinning = false }: { className?: string; spinning?: boolean }) {
  // Hole positions on a 24x24 ball
  const holes = [
    [12, 6], [7, 9], [17, 9], [12, 12], [7, 15], [17, 15], [12, 18],
  ];
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={`${className} ${spinning ? "animate-spin-slow" : ""}`}>
      <circle cx="12" cy="12" r="11" fill="currentColor" />
      {holes.map(([cx, cy]) => (
        <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r="1.6" fill="#0b0b0c" />
      ))}
    </svg>
  );
}

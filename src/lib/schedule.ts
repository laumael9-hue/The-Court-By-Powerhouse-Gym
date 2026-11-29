// Slot and price logic for the booking page. Pure functions, unit-tested.
// The database (create_booking) is the real judge of availability and price;
// these only decide what to SHOW. Keep the rules in sync with create_booking.
//
// "Business day": a venue open 6 AM to 2 AM runs Monday's schedule until
// 2 AM Tuesday. Minutes are counted from midnight of the business day, so a
// 1 AM slot is minute 1500 (25 x 60).

export type VenueClock = { timezone: string; open_hour: number; close_hour: number; slot_minutes: number };

export type PriceRule = {
  court_id: string | null;
  days_of_week: number[];
  start_hour: number;
  end_hour: number;
  price_per_slot: number;
  member_price_per_slot: number | null;
  created_at: string;
};

export type Slot = {
  start: string;   // ISO time in UTC, exactly what create_booking expects
  end: string;
  minute: number;  // minutes since midnight of the business day
  label: string;   // "7:00 PM" on the venue's clock
};

/** How far a time zone is ahead of UTC at a given moment, in minutes (Manila: 480). */
export function utcOffsetMinutes(timeZone: string, at: Date): number {
  const name = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longOffset" })
    .formatToParts(at).find((p) => p.type === "timeZoneName")?.value ?? "GMT";
  const m = name.match(/GMT([+-])(\d{2}):(\d{2})/);
  if (!m) return 0; // "GMT" alone means UTC
  const minutes = Number(m[2]) * 60 + Number(m[3]);
  return m[1] === "-" ? -minutes : minutes;
}

/** "7:00 PM" in the venue's time zone. */
export function formatTime(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit", hour12: true }).format(new Date(iso));
}

/** UTC instant for "date at N minutes past midnight" on the venue's wall clock. */
function venueTimeToUtc(date: string, minute: number, timeZone: string): Date {
  const [y, mo, d] = date.split("-").map(Number);
  const asIfUtc = Date.UTC(y, mo - 1, d, 0, minute);          // treat the wall-clock time as UTC...
  const offset = utcOffsetMinutes(timeZone, new Date(asIfUtc)); // ...then shift by the zone's offset
  return new Date(asIfUtc - offset * 60_000);
}

/** Every bookable slot of one business day, in order. */
export function businessDaySlots(date: string, v: VenueClock): Slot[] {
  const slots: Slot[] = [];
  for (let minute = v.open_hour * 60; minute + v.slot_minutes <= v.close_hour * 60; minute += v.slot_minutes) {
    const start = venueTimeToUtc(date, minute, v.timezone);
    const end = new Date(start.getTime() + v.slot_minutes * 60_000);
    slots.push({ start: start.toISOString(), end: end.toISOString(), minute, label: formatTime(start.toISOString(), v.timezone) });
  }
  return slots;
}

/** YYYY-MM-DD of a moment on the venue's wall clock. */
function venueDate(at: Date, timeZone: string): { date: string; minute: number } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(at).map((p) => [p.type, p.value]),
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, minute: Number(parts.hour) * 60 + Number(parts.minute) };
}

/** Add days to a YYYY-MM-DD date. */
function addDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** Which business day is "today" right now (1:30 AM Tuesday is still Monday at a 2 AM venue). */
export function businessDate(now: Date, v: VenueClock): string {
  const { date, minute } = venueDate(now, v.timezone);
  const afterMidnightClose = Math.max(0, v.close_hour - 24) * 60; // e.g. 120 for a 2 AM close
  return minute < afterMidnightClose ? addDays(date, -1) : date;
}

/** n consecutive dates starting at `start`. */
export function nextDates(start: string, n: number): string[] {
  return Array.from({ length: n }, (_, i) => addDays(start, i));
}

/** Price of one slot for display. Mirrors create_booking: court rule first, then newest. Null = no price. */
export function priceFor(date: string, minute: number, v: VenueClock, rules: PriceRule[], courtId: string, isMember: boolean): number | null {
  const [y, m, d] = date.split("-").map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();        // business day's weekday (0 = Sunday)
  const match = rules
    .filter((r) => (r.court_id === courtId || r.court_id === null)
      && r.days_of_week.includes(dow)
      && r.start_hour * 60 <= minute
      && minute + v.slot_minutes <= r.end_hour * 60)
    .sort((a, b) => Number(a.court_id === null) - Number(b.court_id === null) || b.created_at.localeCompare(a.created_at))[0];
  if (!match) return null;
  return isMember && match.member_price_per_slot != null ? Number(match.member_price_per_slot) : Number(match.price_per_slot);
}

/**
 * Tap-to-select for back-to-back hours (max 4 by default):
 * - tap next to the selection: extend it
 * - tap an end of the selection: shrink it
 * - tap anything else: start a new selection there
 */
export function toggleSelection(selected: string[], start: string, slotMinutes: number, max = 4): string[] {
  const sorted = [...selected].sort();
  const step = slotMinutes * 60_000;
  const t = new Date(start).getTime();
  const first = sorted.length ? new Date(sorted[0]).getTime() : NaN;
  const last = sorted.length ? new Date(sorted[sorted.length - 1]).getTime() : NaN;

  if (sorted.includes(start)) {
    if (t === first) return sorted.slice(1);
    if (t === last) return sorted.slice(0, -1);
    return [start];
  }
  if (sorted.length && sorted.length < max && (t === last + step || t === first - step)) {
    return [...sorted, start].sort();
  }
  if (sorted.length >= max && (t === last + step || t === first - step)) return sorted; // already at the max
  return [start];
}

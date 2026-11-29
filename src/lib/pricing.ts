import { venue } from "@/config/venue";

/**
 * Regular (non-member) price in pesos for a 1-hour slot starting at `hour`, Manila time.
 * Accepts 0-23 or past-midnight hours (24 = 12 MN, 25 = 1 AM).
 * Night rate runs from nightStartHour until closing, including the hours after midnight.
 */
export function getHourlyRate(hour: number): number {
  const h = hour % 24;
  const isNight = h >= venue.nightStartHour || h < venue.openHour; // after midnight counts as night
  return isNight ? venue.nightRate : venue.dayRate;
}

/**
 * Turns a 0-24 hour into a label players recognise.
 * Uses the Filipino convention: 12:00 NN for noon, 12:00 MN for midnight.
 */
export function formatHour(hour: number): string {
  const h = hour % 24;
  if (h === 0) return "12:00 MN";
  if (h === 12) return "12:00 NN";
  const suffix = h < 12 ? "AM" : "PM";
  const display = h % 12; // 13 -> 1, 18 -> 6
  return `${display}:00 ${suffix}`;
}

/** "₱400" style label. */
export function formatPeso(amount: number): string {
  return `₱${amount.toLocaleString("en-PH")}`;
}

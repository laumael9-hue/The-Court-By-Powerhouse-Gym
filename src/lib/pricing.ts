import { venue } from "@/config/venue";

/** Price in pesos for a 1-hour slot that starts at `hour` (0-23, Manila time). */
export function getHourlyRate(hour: number): number {
  return hour >= venue.nightStartHour ? venue.nightRate : venue.dayRate;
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

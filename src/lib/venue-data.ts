// Loads this website's venue (NEXT_PUBLIC_VENUE_SLUG) with its courts and prices.
import { supabase, VENUE_SLUG } from "@/lib/supabase";
import type { PriceRule, VenueClock } from "@/lib/schedule";

export type Venue = VenueClock & { id: string; slug: string; name: string; hold_minutes: number; payment_qr_path: string | null };
export type Court = { id: string; name: string };
export type VenueBundle = { venue: Venue; courts: Court[]; rules: PriceRule[] };

export async function loadVenueBundle(): Promise<VenueBundle> {
  const { data: venue, error } = await supabase
    .from("venues")
    .select("id, slug, name, timezone, open_hour, close_hour, slot_minutes, hold_minutes, payment_qr_path")
    .eq("slug", VENUE_SLUG)
    .single();
  if (error || !venue) throw new Error("This venue isn't taking bookings right now.");
  const [courts, rules] = await Promise.all([
    supabase.from("courts").select("id, name").eq("venue_id", venue.id).eq("is_active", true).order("sort_order"),
    supabase.from("price_rules").select("court_id, days_of_week, start_hour, end_hour, price_per_slot, member_price_per_slot, created_at").eq("venue_id", venue.id),
  ]);
  if (courts.error || rules.error) throw new Error("Couldn't load the schedule. Please refresh.");
  return { venue: venue as Venue, courts: courts.data as Court[], rules: rules.data as PriceRule[] };
}

/** Taken slot start times for one business day, per court. */
export async function loadTaken(date: string): Promise<Map<string, Set<string>>> {
  const { data, error } = await supabase.rpc("get_availability", { p_venue_slug: VENUE_SLUG, p_date: date });
  if (error) throw new Error("Couldn't load availability. Please refresh.");
  const byCourt = new Map<string, Set<string>>();
  for (const row of (data ?? []) as { court_id: string; starts_at: string }[]) {
    if (!byCourt.has(row.court_id)) byCourt.set(row.court_id, new Set());
    byCourt.get(row.court_id)!.add(new Date(row.starts_at).toISOString()); // same format as businessDaySlots
  }
  return byCourt;
}

export function peso(amount: number): string {
  return `₱${Number(amount).toLocaleString("en-PH", { maximumFractionDigits: 2 })}`;
}

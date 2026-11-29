// create-booking Edge Function: wires the handler to the real Supabase project.
import { createClient } from "npm:@supabase/supabase-js@2";
import { type BookingBackend, createBookingHandler, type NewBooking } from "./handler.ts";

// Secret key (server only): new key system first, legacy service_role as fallback.
function secretKey(): string {
  const keys = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (keys) {
    const parsed = JSON.parse(keys) as Record<string, string>;
    if (parsed["default"]) return parsed["default"];
  }
  const legacy = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (legacy) return legacy;
  throw new Error("No Supabase secret key in the function environment");
}

const admin = createClient(Deno.env.get("SUPABASE_URL")!, secretKey(), {
  auth: { persistSession: false, autoRefreshToken: false },
});

const backend: BookingBackend = {
  async createBooking(a) {
    const { data, error } = await admin.rpc("create_booking", {
      p_venue_slug: a.venueSlug,
      p_court_id: a.courtId,
      p_slot_starts: a.slotStarts,
      p_customer_name: a.name,
      p_customer_phone: a.phone,
      p_customer_email: a.email,
      p_is_member: a.isMember,
      p_member_id: a.memberId,
    });
    if (error) {
      if (!error.code?.startsWith("CB")) console.error("create-booking: database error", error.code, error.message);
      return { ok: false, code: error.code };
    }
    const row = (Array.isArray(data) ? data[0] : data) as NewBooking;
    return { ok: true, booking: { ...row, amount: Number(row.amount) } };
  },
};

Deno.serve(createBookingHandler({ backend, turnstileSecret: Deno.env.get("TURNSTILE_SECRET_KEY") }));

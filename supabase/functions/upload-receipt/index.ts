// upload-receipt Edge Function: wires the handler to the real Supabase project.
// The customer's browser sends a multipart form; see handler.ts for the flow.
import { createClient } from "npm:@supabase/supabase-js@2";
import { type Backend, type BookingRow, createHandler } from "./handler.ts";
import { type AlertDetails, buildAlertEmail, sendEmail } from "./notify.ts";

// Secret key: prefer the new key system, fall back to the legacy service_role key.
// It bypasses RLS, so it lives only here on the server, never in the browser.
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

const backend: Backend = {
  async getBooking(id) {
    const { data, error } = await admin
      .from("bookings")
      .select("id, venue_id, status, hold_expires_at, access_token_hash")
      .eq("id", id)
      .maybeSingle();
    if (error) throw error;
    return data as BookingRow | null;
  },
  async uploadReceipt(path, bytes, contentType) {
    const { error } = await admin.storage.from("receipts").upload(path, bytes, { contentType, upsert: false });
    if (error) console.error("upload-receipt: storage upload failed", error.message);
    return { ok: !error };
  },
  async removeReceipt(path) {
    const { error } = await admin.storage.from("receipts").remove([path]);
    if (error) throw error;
  },
  async submitReceipt({ bookingId, token, reference, path }) {
    const { data, error } = await admin.rpc("submit_receipt", {
      p_booking_id: bookingId,
      p_access_token: token,
      p_reference_no: reference,
      p_receipt_path: path,
    });
    if (error) return { ok: false, code: error.code };
    const row = Array.isArray(data) ? data[0] : data;
    return { ok: true, status: row.status, submittedAt: row.submitted_at };
  },
};

// Step 6: gather what the owner needs to know and email it.
// Without a domain of our own, Resend's test sender can only deliver to the Resend account's email.
const SITE_URL = Deno.env.get("SITE_URL") ?? "https://the-court-booking.vercel.app";
const NOTIFY_FROM = Deno.env.get("NOTIFY_FROM") ?? "Court Bookings <onboarding@resend.dev>";

async function loadAlertDetails(bookingId: string): Promise<AlertDetails | null> {
  const { data: b, error } = await admin
    .from("bookings")
    .select("code, venue_id, court_id, customer_name, customer_phone, amount, reference_no, is_member, member_id")
    .eq("id", bookingId)
    .single();
  if (error) throw error;
  const [venue, court, slots] = await Promise.all([
    admin.from("venues").select("name, timezone, alert_email").eq("id", b.venue_id).single(),
    admin.from("courts").select("name").eq("id", b.court_id).single(),
    admin.from("booking_slots").select("starts_at, ends_at").eq("booking_id", bookingId).order("starts_at"),
  ]);
  for (const r of [venue, court, slots]) if (r.error) throw r.error;
  if (!venue.data!.alert_email) return null; // venue hasn't set an alert address: nothing to send
  return {
    bookingCode: b.code, venueName: venue.data!.name, venueTimezone: venue.data!.timezone,
    alertEmail: venue.data!.alert_email, courtName: court.data!.name, customerName: b.customer_name,
    customerPhone: b.customer_phone, amount: Number(b.amount), referenceNo: b.reference_no,
    isMember: b.is_member, memberId: b.member_id, slots: slots.data ?? [],
  };
}

async function notifyOwner(bookingId: string): Promise<void> {
  const apiKey = Deno.env.get("RESEND_API_KEY");
  if (!apiKey) throw new Error("RESEND_API_KEY is not set");
  const details = await loadAlertDetails(bookingId);
  if (!details) return;
  const sent = await sendEmail(apiKey, NOTIFY_FROM, details.alertEmail, buildAlertEmail(details, SITE_URL));
  if (!sent) throw new Error(`Resend did not accept the email for ${details.bookingCode}`);
}

Deno.serve(createHandler({ backend, turnstileSecret: Deno.env.get("TURNSTILE_SECRET_KEY"), notifyOwner }));

// upload-receipt Edge Function: wires the handler to the real Supabase project.
// The customer's browser sends a multipart form; see handler.ts for the flow.
import { createClient } from "npm:@supabase/supabase-js@2";
import { type Backend, type BookingRow, createHandler } from "./handler.ts";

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

Deno.serve(createHandler({ backend, turnstileSecret: Deno.env.get("TURNSTILE_SECRET_KEY") }));

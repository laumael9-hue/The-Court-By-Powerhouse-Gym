// Browser-safe Supabase setup. Only PUBLIC values are used here:
// the publishable key gives "visitor" access, limited by Row Level Security.
import { createClient } from "@supabase/supabase-js";

function required(name: string, value: string | undefined): string {
  if (!value) throw new Error(`Missing ${name}. Copy .env.example to .env.local and fill it in.`);
  return value;
}

// Next.js only inlines NEXT_PUBLIC_* values when they're written out in full like this.
export const SUPABASE_URL = required("NEXT_PUBLIC_SUPABASE_URL", process.env.NEXT_PUBLIC_SUPABASE_URL);
export const SUPABASE_KEY = required("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);
export const VENUE_SLUG = required("NEXT_PUBLIC_VENUE_SLUG", process.env.NEXT_PUBLIC_VENUE_SLUG);
export const TURNSTILE_SITE_KEY = required("NEXT_PUBLIC_TURNSTILE_SITE_KEY", process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY);

export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false }, // customers never log in
});

/** Call one of our Edge Functions. Returns the JSON body and whether it succeeded. */
export async function callFunction<T>(name: string, body: BodyInit, json = true): Promise<{ ok: boolean; data: T }> {
  const res = await fetch(`${SUPABASE_URL}/functions/v1/${name}`, {
    method: "POST",
    headers: json ? { "Content-Type": "application/json", apikey: SUPABASE_KEY } : { apikey: SUPABASE_KEY },
    body,
  });
  const data = (await res.json().catch(() => ({ message: "Something went wrong. Please try again." }))) as T;
  return { ok: res.ok, data };
}

/** Public URL of a file in the venue-assets bucket (logos, payment QR codes). */
export function assetUrl(path: string): string {
  return `${SUPABASE_URL}/storage/v1/object/public/venue-assets/${path}`;
}

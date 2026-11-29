// create-booking: the only way a browser can hold slots.
// 1. Turnstile proves a human filled in the form (bots can't skip it: the
//    database function itself is server-only since step 8).
// 2. The database works out the price and does every other check.
import { errorFor, isUuid, verifyTurnstile } from "../_shared/lib.ts";

export type NewBooking = {
  booking_id: string;
  code: string;
  amount: number;
  hold_expires_at: string;
  access_token: string;
};

export type CreateArgs = {
  venueSlug: string;
  courtId: string;
  slotStarts: string[];
  name: string;
  phone: string;
  email: string | null;
  isMember: boolean;
  memberId: string | null;
};

export interface BookingBackend {
  createBooking(args: CreateArgs): Promise<{ ok: true; booking: NewBooking } | { ok: false; code?: string }>;
}

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}
function fail(code: string): Response {
  const e = errorFor(code);
  return json(e.status, { error: e.code, message: e.message });
}

const isText = (v: unknown, max: number) => typeof v === "string" && v.trim().length > 0 && v.length <= max;

/** Turn the JSON body into CreateArgs, or null if anything is the wrong shape. Unknown fields (like a price) are dropped. */
export function parseBody(body: unknown): (CreateArgs & { turnstileToken: string }) | null {
  if (typeof body !== "object" || body === null) return null;
  const b = body as Record<string, unknown>;
  const slots = b.slot_starts;
  if (!isText(b.venue_slug, 60) || !isText(b.court_id, 40) || !isUuid(String(b.court_id))) return null;
  if (!Array.isArray(slots) || slots.length < 1 || slots.length > 4 || !slots.every((s) => isText(s, 40))) return null;
  if (!isText(b.customer_name, 100) || !isText(b.customer_phone, 20)) return null;
  if (b.customer_email != null && typeof b.customer_email !== "string") return null;
  if (b.is_member != null && typeof b.is_member !== "boolean") return null;
  if (b.member_id != null && typeof b.member_id !== "string") return null;
  return {
    venueSlug: String(b.venue_slug),
    courtId: String(b.court_id),
    slotStarts: slots as string[],
    name: String(b.customer_name).trim(),
    phone: String(b.customer_phone),
    email: typeof b.customer_email === "string" && b.customer_email.trim() ? b.customer_email.trim() : null,
    isMember: b.is_member === true,
    memberId: typeof b.member_id === "string" && b.member_id.trim() ? b.member_id.trim() : null,
    turnstileToken: typeof b.turnstile_token === "string" ? b.turnstile_token : "",
  };
}

export function createBookingHandler(deps: {
  backend: BookingBackend;
  turnstileSecret: string | undefined;
  fetchFn?: typeof fetch;
}) {
  return async function handle(req: Request): Promise<Response> {
    if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
    if (req.method !== "POST") return json(405, { error: "METHOD", message: "Use POST." });

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return fail("BAD_REQUEST");
    }
    const parsed = parseBody(body);
    if (!parsed) return fail("BAD_REQUEST");

    // Bot check first; no secret configured = bookings off, never silently open.
    if (!deps.turnstileSecret) return fail("BOT_CHECK_NOT_CONFIGURED");
    const ip = req.headers.get("cf-connecting-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null;
    if (!(await verifyTurnstile(deps.turnstileSecret, parsed.turnstileToken, ip, deps.fetchFn))) return fail("BOT_CHECK_FAILED");

    const { turnstileToken: _ignored, ...args } = parsed;
    const result = await deps.backend.createBooking(args);
    if (!result.ok) return fail(result.code ?? "INTERNAL");
    return json(200, result.booking);
  };
}

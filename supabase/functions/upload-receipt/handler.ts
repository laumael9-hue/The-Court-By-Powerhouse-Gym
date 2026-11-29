// The upload-receipt request flow. Storage and database access come in
// through `Backend`, so tests can swap in fakes (see handler.test.ts).
import {
  detectImage, errorFor, isUuid, isValidReference, MAX_RECEIPT_BYTES, sha256Hex, verifyTurnstile,
} from "../_shared/lib.ts";

export type BookingRow = {
  id: string;
  venue_id: string;
  status: string;
  hold_expires_at: string;
  access_token_hash: string;
};

/** Everything the handler needs from Supabase. index.ts wires the real one. */
export interface Backend {
  getBooking(id: string): Promise<BookingRow | null>;
  uploadReceipt(path: string, bytes: Uint8Array, contentType: string): Promise<{ ok: boolean }>;
  removeReceipt(path: string): Promise<void>;
  submitReceipt(args: { bookingId: string; token: string; reference: string; path: string }):
    Promise<{ ok: true; status: string; submittedAt: string } | { ok: false; code?: string }>;
}

export type Deps = {
  backend: Backend;
  turnstileSecret: string | undefined;
  fetchFn?: typeof fetch;
  now?: () => Date;
  newId?: () => string;
  log?: (msg: string, extra?: unknown) => void;
  /** Step 6: email the venue owner after a receipt is saved. Failures are logged, never shown to the customer. */
  notifyOwner?: (bookingId: string) => Promise<void>;
};

// The site calls this from the browser, so it must answer CORS checks.
// No cookies are used (the booking token is the credential), so "*" is safe here.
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

export function createHandler(deps: Deps) {
  const now = deps.now ?? (() => new Date());
  const newId = deps.newId ?? (() => crypto.randomUUID());
  const log = deps.log ?? ((msg: string, extra?: unknown) => console.error(msg, extra ?? ""));

  return async function handle(req: Request): Promise<Response> {
    if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
    if (req.method !== "POST") return json(405, { error: "METHOD", message: "Use POST." });

    // 1. Read the form: booking_id, access_token, reference_no, turnstile_token, file
    let form: FormData;
    try {
      form = await req.formData();
    } catch {
      return fail("BAD_REQUEST");
    }
    const bookingId = String(form.get("booking_id") ?? "");
    const token = String(form.get("access_token") ?? "");
    const reference = String(form.get("reference_no") ?? "").trim();
    const turnstileToken = String(form.get("turnstile_token") ?? "");
    const file = form.get("file");
    if (!isUuid(bookingId) || !/^[0-9a-f]{64}$/.test(token) || !(file instanceof File)) return fail("BAD_REQUEST");
    if (!isValidReference(reference)) return fail("CB010");

    // 2. Bot check (Cloudflare Turnstile). No secret configured = uploads off, never silently open.
    if (!deps.turnstileSecret) return fail("BOT_CHECK_NOT_CONFIGURED");
    const ip = req.headers.get("cf-connecting-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null;
    if (!(await verifyTurnstile(deps.turnstileSecret, turnstileToken, ip, deps.fetchFn))) return fail("BOT_CHECK_FAILED");

    // 3. File checks: size first (cheap), then the real image type from its bytes.
    if (file.size > MAX_RECEIPT_BYTES) return fail("FILE_TOO_LARGE");
    const bytes = new Uint8Array(await file.arrayBuffer());
    const kind = detectImage(bytes);
    if (!kind) return fail("FILE_TYPE");

    // 4. Check the booking BEFORE storing anything, so bad requests leave no files behind.
    const booking = await deps.backend.getBooking(bookingId);
    if (!booking || booking.access_token_hash !== (await sha256Hex(token))) return fail("CB006");
    if (booking.status !== "held" || new Date(booking.hold_expires_at) <= now()) return fail("CB007");

    // 5. Upload into the booking's own folder, with a random file name.
    const path = `${booking.venue_id}/${booking.id}/${newId()}.${kind.ext}`;
    const upload = await deps.backend.uploadReceipt(path, bytes, kind.contentType);
    if (!upload.ok) return fail("UPLOAD_FAILED");

    // 6. Attach it to the booking. If that fails, delete the file so no orphan is left.
    const result = await deps.backend.submitReceipt({ bookingId, token, reference, path });
    if (!result.ok) {
      try {
        await deps.backend.removeReceipt(path);
      } catch (err) {
        log("upload-receipt: could not delete orphaned receipt", { path, err });
      }
      return fail(result.code ?? "INTERNAL");
    }

    // 7. Tell the owner. The booking is already saved, so an email problem must not fail the request.
    if (deps.notifyOwner) {
      try {
        await deps.notifyOwner(bookingId);
      } catch (err) {
        log("upload-receipt: owner alert failed", { bookingId, err: String(err) });
      }
    }

    return json(200, { status: result.status, submitted_at: result.submittedAt });
  };
}

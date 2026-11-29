// Pure helpers shared by the Edge Functions (upload-receipt, create-booking).
// No network or database access here, so everything can be unit-tested with `deno test`.

/** Largest receipt we accept: 5 MB (the receipts bucket enforces the same limit). */
export const MAX_RECEIPT_BYTES = 5 * 1024 * 1024;

export type ImageKind = { ext: "jpg" | "png" | "webp"; contentType: string };

/**
 * Identify an image by its first bytes ("magic numbers"), not by its file name
 * or the type the browser claims. A PDF renamed to receipt.jpg is rejected.
 */
export function detectImage(bytes: Uint8Array): ImageKind | null {
  const starts = (sig: number[], offset = 0) => sig.every((b, i) => bytes[offset + i] === b);
  if (starts([0xff, 0xd8, 0xff])) return { ext: "jpg", contentType: "image/jpeg" };
  if (starts([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { ext: "png", contentType: "image/png" };
  // WebP: "RIFF" + 4 size bytes + "WEBP"
  if (starts([0x52, 0x49, 0x46, 0x46]) && starts([0x57, 0x45, 0x42, 0x50], 8)) {
    return { ext: "webp", contentType: "image/webp" };
  }
  return null;
}

/** True for a standard UUID like 3f2b...-.... (booking ids are UUIDs). */
export function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

/** Same rule as submit_receipt in the database: 4-50 letters/numbers/spaces/dashes. */
export function isValidReference(reference: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9 -]{3,49}$/.test(reference.trim());
}

/** SHA-256 of a text as 64 hex characters. Matches the database's stored token hash. */
export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Ask Cloudflare whether the Turnstile token proves a human filled in the form.
 * Any failure (bad token, network error, odd reply) counts as "not verified".
 */
export async function verifyTurnstile(
  secret: string,
  token: string,
  remoteIp: string | null,
  fetchFn: typeof fetch = fetch,
): Promise<boolean> {
  if (!token) return false;
  const body = new FormData();
  body.append("secret", secret);
  body.append("response", token);
  if (remoteIp) body.append("remoteip", remoteIp);
  try {
    const res = await fetchFn("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body });
    if (!res.ok) return false;
    const data = await res.json();
    return data?.success === true;
  } catch {
    return false; // network trouble: fail closed
  }
}

export type ApiError = { status: number; code: string; message: string };

/** Friendly message + HTTP status for each error code the customer might hit. */
const ERRORS: Record<string, Omit<ApiError, "code">> = {
  BAD_REQUEST:              { status: 400, message: "Something is missing. Please fill in every field and attach your receipt." },
  FILE_TOO_LARGE:           { status: 413, message: "That image is over 5 MB. Please send a smaller screenshot." },
  FILE_TYPE:                { status: 415, message: "Please upload a JPG, PNG or WebP screenshot of your receipt." },
  BOT_CHECK_FAILED:         { status: 403, message: "We couldn't confirm you're human. Please refresh the page and try again." },
  BOT_CHECK_NOT_CONFIGURED: { status: 503, message: "Uploads are switched off right now. Please contact the venue." },
  UPLOAD_FAILED:            { status: 502, message: "We couldn't save your receipt. Please try again." },
  CB006:                    { status: 404, message: "We couldn't find that booking. Please use the link from your booking." },
  CB007:                    { status: 409, message: "This booking is no longer waiting for payment. If your hold ran out, please book again." },
  CB008:                    { status: 409, message: "That reference number was already used. Please check your receipt." },
  CB009:                    { status: 400, message: "We couldn't save your receipt. Please try again." },
  CB010:                    { status: 400, message: "Please enter the reference number exactly as shown on your receipt." },
  // create-booking
  CB001:                    { status: 409, message: "Sorry, that time was just taken. Please pick another slot." },
  CB002:                    { status: 400, message: "That time can't be booked. Please pick 1 to 4 back-to-back hours within opening hours." },
  CB003:                    { status: 404, message: "That court isn't available for booking." },
  CB004:                    { status: 429, message: "This mobile number already has 2 bookings waiting for payment. Please pay or release one first." },
  CB005:                    { status: 400, message: "No price is set for that time yet. Please contact the venue." },
  "22023":                  { status: 400, message: "Please enter a valid PH mobile number, like 0917 123 4567." },
  "23514":                  { status: 400, message: "Please check your name and email." },
};

export function errorFor(code: string | undefined): ApiError {
  const known = code ? ERRORS[code] : undefined;
  if (known) return { code: code!, ...known };
  return { code: "INTERNAL", status: 500, message: "Something went wrong on our side. Please try again." };
}

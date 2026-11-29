// Run: npm run test:edge   (deno test supabase/functions)
import { assertEquals } from "jsr:@std/assert@1";
import { detectImage, errorFor, isUuid, isValidReference, sha256Hex, verifyTurnstile } from "./lib.ts";

const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50]);
const PDF = new TextEncoder().encode("%PDF-1.7 fake");
const GIF = new TextEncoder().encode("GIF89a....");

Deno.test("detectImage: recognises JPG, PNG and WebP by their bytes", () => {
  assertEquals(detectImage(JPG)?.contentType, "image/jpeg");
  assertEquals(detectImage(PNG)?.ext, "png");
  assertEquals(detectImage(WEBP)?.ext, "webp");
});

Deno.test("detectImage: rejects PDFs, GIFs and empty files, whatever their name", () => {
  assertEquals(detectImage(PDF), null);
  assertEquals(detectImage(GIF), null);
  assertEquals(detectImage(new Uint8Array()), null);
  // "RIFF" without "WEBP" (e.g. a WAV file) is not an image
  assertEquals(detectImage(new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x41, 0x56, 0x45])), null);
});

Deno.test("isUuid", () => {
  assertEquals(isUuid("3f2b1c4d-1111-4222-8333-444455556666"), true);
  assertEquals(isUuid("not-a-uuid"), false);
  assertEquals(isUuid("3f2b1c4d-1111-4222-8333-444455556666; drop table"), false);
});

Deno.test("isValidReference matches the database rule", () => {
  assertEquals(isValidReference("GC 1234 5678"), true);
  assertEquals(isValidReference("  MY-0099887766  "), true); // trimmed
  assertEquals(isValidReference("ab"), false);
  assertEquals(isValidReference("<script>"), false);
  assertEquals(isValidReference("x".repeat(51)), false);
});

Deno.test("sha256Hex matches the standard test vector (same as Postgres sha256)", async () => {
  assertEquals(await sha256Hex("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
});

Deno.test("verifyTurnstile: true only when Cloudflare says success", async () => {
  const reply = (body: unknown, status = 200) => () => Promise.resolve(new Response(JSON.stringify(body), { status }));
  assertEquals(await verifyTurnstile("s", "tok", null, reply({ success: true })), true);
  assertEquals(await verifyTurnstile("s", "tok", null, reply({ success: false })), false);
  assertEquals(await verifyTurnstile("s", "tok", null, reply({ success: true }, 500)), false);
  assertEquals(await verifyTurnstile("s", "", null, reply({ success: true })), false, "empty token never passes");
  const broken = () => Promise.reject(new Error("network down"));
  assertEquals(await verifyTurnstile("s", "tok", null, broken), false, "network error fails closed");
});

Deno.test("errorFor: known codes get friendly messages, unknown ones a safe 500", () => {
  assertEquals(errorFor("CB008").status, 409);
  assertEquals(errorFor("FILE_TOO_LARGE").status, 413);
  assertEquals(errorFor("42P01").code, "INTERNAL"); // raw database errors are never shown
  assertEquals(errorFor(undefined).status, 500);
});

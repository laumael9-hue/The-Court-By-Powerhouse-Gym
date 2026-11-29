// create-booking flow with a fake backend and fake Turnstile. Run: npm run test:edge
import { assertEquals } from "jsr:@std/assert@1";
import { type BookingBackend, createBookingHandler } from "./handler.ts";

const COURT = "3f2b1c4d-1111-4222-8333-444455556666";
const turnstileOk = (() => Promise.resolve(new Response(JSON.stringify({ success: true })))) as typeof fetch;
const turnstileNo = (() => Promise.resolve(new Response(JSON.stringify({ success: false })))) as typeof fetch;

function fakeBackend(result: Awaited<ReturnType<BookingBackend["createBooking"]>> = {
  ok: true,
  booking: { booking_id: "b-1", code: "TC-7K2Q", amount: 350, hold_expires_at: "2030-01-07T11:30:00Z", access_token: "t".repeat(64) },
}) {
  const calls: unknown[] = [];
  const backend: BookingBackend = { createBooking: async (args) => { calls.push(args); return result; } };
  return { backend, calls };
}

function req(body: unknown, method = "POST"): Request {
  return new Request("http://local/create-booking", {
    method, headers: { "Content-Type": "application/json" }, body: method === "POST" ? JSON.stringify(body) : undefined,
  });
}

const VALID = {
  venue_slug: "the-court", court_id: COURT, slot_starts: ["2030-01-07T19:00:00+08:00"],
  customer_name: "Juan", customer_phone: "09171234567", customer_email: "juan@example.com",
  is_member: false, member_id: null, turnstile_token: "tt",
};

Deno.test("valid request: Turnstile passes, booking is created with exactly the customer's fields", async () => {
  const { backend, calls } = fakeBackend();
  const res = await createBookingHandler({ backend, turnstileSecret: "s", fetchFn: turnstileOk })(req(VALID));
  assertEquals(res.status, 200);
  assertEquals((await res.json()).code, "TC-7K2Q");
  assertEquals(calls, [{
    venueSlug: "the-court", courtId: COURT, slotStarts: ["2030-01-07T19:00:00+08:00"], name: "Juan",
    phone: "09171234567", email: "juan@example.com", isMember: false, memberId: null,
  }]);
});

Deno.test("a price sent by the browser is ignored (never passed to the database)", async () => {
  const { backend, calls } = fakeBackend();
  await createBookingHandler({ backend, turnstileSecret: "s", fetchFn: turnstileOk })(req({ ...VALID, amount: 1 }));
  assertEquals(JSON.stringify(calls).includes("amount"), false);
});

Deno.test("Turnstile fails: 403 and no booking", async () => {
  const { backend, calls } = fakeBackend();
  const res = await createBookingHandler({ backend, turnstileSecret: "s", fetchFn: turnstileNo })(req(VALID));
  assertEquals(res.status, 403);
  assertEquals(calls.length, 0);
});

Deno.test("no Turnstile secret configured: bookings are off (fail closed)", async () => {
  const { backend, calls } = fakeBackend();
  const res = await createBookingHandler({ backend, turnstileSecret: undefined, fetchFn: turnstileOk })(req(VALID));
  assertEquals(res.status, 503);
  assertEquals(calls.length, 0);
});

Deno.test("malformed requests: 400 before anything else", async () => {
  const { backend, calls } = fakeBackend();
  const h = createBookingHandler({ backend, turnstileSecret: "s", fetchFn: turnstileOk });
  for (const bad of [
    { ...VALID, court_id: "nope" },
    { ...VALID, slot_starts: "2030-01-07" },
    { ...VALID, slot_starts: [] },
    { ...VALID, customer_name: "" },
    { ...VALID, is_member: "yes" },
  ]) assertEquals((await h(req(bad))).status, 400, JSON.stringify(bad));
  const notJson = new Request("http://local", { method: "POST", body: "{oops" });
  assertEquals((await h(notJson)).status, 400);
  assertEquals(calls.length, 0);
});

Deno.test("database errors become friendly messages", async () => {
  for (const [code, status] of [["CB001", 409], ["CB004", 429], ["22023", 400], ["XX000", 500]] as const) {
    const { backend } = fakeBackend({ ok: false, code });
    const res = await createBookingHandler({ backend, turnstileSecret: "s", fetchFn: turnstileOk })(req(VALID));
    assertEquals(res.status, status, code);
    const body = await res.json();
    assertEquals(typeof body.message, "string");
    assertEquals(body.message.includes("XX000"), false, "raw database codes are never shown");
  }
});

Deno.test("CORS preflight and wrong method", async () => {
  const h = createBookingHandler({ backend: fakeBackend().backend, turnstileSecret: "s", fetchFn: turnstileOk });
  assertEquals((await h(new Request("http://local", { method: "OPTIONS" }))).headers.get("Access-Control-Allow-Origin"), "*");
  assertEquals((await h(req(null, "GET"))).status, 405);
});

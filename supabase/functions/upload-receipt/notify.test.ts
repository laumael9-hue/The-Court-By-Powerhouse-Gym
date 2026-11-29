// Tests for the "new receipt" owner alert. Run: npm run test:edge
import { assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { type AlertDetails, buildAlertEmail, escapeHtml, formatSlotTimes, sendEmail } from "./notify.ts";

const DETAILS: AlertDetails = {
  bookingCode: "TC-7K2Q",
  venueName: "The Court",
  venueTimezone: "Asia/Manila",
  alertEmail: "owner@example.com",
  courtName: "Court 1",
  customerName: "Juan Dela Cruz",
  customerPhone: "+639171234567",
  amount: 650,
  referenceNo: "GC 1234 5678",
  isMember: false,
  memberId: null,
  slots: [
    { starts_at: "2030-01-07T09:00:00Z", ends_at: "2030-01-07T10:00:00Z" },  // 5-6 PM Manila
    { starts_at: "2030-01-07T10:00:00Z", ends_at: "2030-01-07T11:00:00Z" },  // 6-7 PM Manila
  ],
};

Deno.test("escapeHtml neutralises tags and quotes", () => {
  assertEquals(escapeHtml(`<a href="x">Hi</a> & 'bye'`), "&lt;a href=&quot;x&quot;&gt;Hi&lt;/a&gt; &amp; &#39;bye&#39;");
});

Deno.test("formatSlotTimes: Manila time, back-to-back slots shown as one range", () => {
  assertEquals(formatSlotTimes(DETAILS.slots, "Asia/Manila"), "Mon, Jan 7, 2030 · 5:00 PM to 7:00 PM");
});

Deno.test("formatSlotTimes: a slot crossing midnight", () => {
  const late = [{ starts_at: "2030-01-07T16:00:00Z", ends_at: "2030-01-07T17:00:00Z" }]; // 12-1 AM Manila, Jan 8
  assertEquals(formatSlotTimes(late, "Asia/Manila"), "Tue, Jan 8, 2030 · 12:00 AM to 1:00 AM");
});

Deno.test("alert email: subject and key facts", () => {
  const email = buildAlertEmail(DETAILS, "https://the-court-booking.vercel.app");
  assertEquals(email.subject, "New receipt to check: TC-7K2Q (₱650)");
  for (const fact of ["Juan Dela Cruz", "+639171234567", "Court 1", "GC 1234 5678", "₱650", "5:00 PM to 7:00 PM"]) {
    assertStringIncludes(email.text, fact);
    assertStringIncludes(email.html, fact);
  }
  assertStringIncludes(email.html, "https://the-court-booking.vercel.app/admin");
});

Deno.test("alert email: member bookings say so and show the member ID", () => {
  const email = buildAlertEmail({ ...DETAILS, isMember: true, memberId: "PH-12345", amount: 250 }, "https://x.test");
  assertStringIncludes(email.text, "Gym member: PH-12345 (check before approving)");
});

Deno.test("alert email: customer-typed text cannot inject HTML", () => {
  const email = buildAlertEmail({ ...DETAILS, customerName: `<img src=x onerror=alert(1)>Evil` }, "https://x.test");
  assertEquals(email.html.includes("<img"), false);
  assertStringIncludes(email.html, "&lt;img src=x onerror=alert(1)&gt;Evil");
});

Deno.test("sendEmail: posts to Resend with the key and returns true on success", async () => {
  let seen: { url: string; auth: string | null; body: Record<string, unknown> } | null = null;
  const fakeFetch = (async (url: string, init: RequestInit) => {
    seen = { url, auth: new Headers(init.headers).get("Authorization"), body: JSON.parse(String(init.body)) };
    return new Response(JSON.stringify({ id: "email_123" }), { status: 200 });
  }) as typeof fetch;
  const ok = await sendEmail("re_test_key", "Bookings <onboarding@resend.dev>", "owner@example.com",
    { subject: "S", html: "<p>H</p>", text: "T" }, fakeFetch);
  assertEquals(ok, true);
  assertEquals(seen!.url, "https://api.resend.com/emails");
  assertEquals(seen!.auth, "Bearer re_test_key");
  assertEquals(seen!.body.to, ["owner@example.com"]);
});

Deno.test("sendEmail: Resend error or network failure returns false (never throws)", async () => {
  const errorReply = (() => Promise.resolve(new Response("{}", { status: 403 }))) as typeof fetch;
  const broken = (() => Promise.reject(new Error("down"))) as typeof fetch;
  const content = { subject: "S", html: "H", text: "T" };
  assertEquals(await sendEmail("k", "f", "t@x.test", content, errorReply), false);
  assertEquals(await sendEmail("k", "f", "t@x.test", content, broken), false);
});

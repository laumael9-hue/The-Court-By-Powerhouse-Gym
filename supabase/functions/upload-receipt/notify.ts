// "New receipt to check" email for the venue owner, sent through Resend.
// Building the email is pure (testable); sending never throws.

export type Slot = { starts_at: string; ends_at: string };

export type AlertDetails = {
  bookingCode: string;
  venueName: string;
  venueTimezone: string;
  alertEmail: string;
  courtName: string;
  customerName: string;
  customerPhone: string;
  amount: number;
  referenceNo: string;
  isMember: boolean;
  memberId: string | null;
  slots: Slot[];
};

export type EmailContent = { subject: string; html: string; text: string };

/** Make customer-typed text safe to put inside HTML (no tags, no attribute tricks). */
export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function peso(amount: number): string {
  return `₱${Number(amount).toLocaleString("en-PH", { maximumFractionDigits: 2 })}`;
}

/**
 * "Mon, Jan 7, 2030 · 5:00 PM to 7:00 PM" in the venue's time zone.
 * Bookings are always back-to-back slots, so we show first start to last end.
 */
export function formatSlotTimes(slots: Slot[], timeZone: string): string {
  if (slots.length === 0) return "";
  const sorted = [...slots].sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  const start = new Date(sorted[0].starts_at);
  const end = new Date(sorted[sorted.length - 1].ends_at);
  const day = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", month: "short", day: "numeric", year: "numeric" });
  const time = new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit", hour12: true });
  return `${day.format(start)} · ${time.format(start)} to ${time.format(end)}`;
}

export function buildAlertEmail(d: AlertDetails, siteUrl: string): EmailContent {
  const when = formatSlotTimes(d.slots, d.venueTimezone);
  const member = d.isMember ? `Gym member: ${d.memberId ?? "(no ID)"} (check before approving)` : "Not a member";
  const dashboard = `${siteUrl.replace(/\/$/, "")}/admin`;

  // Plain-text version (some email apps show this, and it's what we test against)
  const rows: [string, string][] = [
    ["Booking", d.bookingCode],
    ["Customer", d.customerName],
    ["Mobile", d.customerPhone],
    ["Court", d.courtName],
    ["When", when],
    ["Amount", peso(d.amount)],
    ["Reference no.", d.referenceNo],
    ["Membership", member],
  ];
  const text = [
    `A new payment receipt is waiting at ${d.venueName}.`,
    "",
    ...rows.map(([k, v]) => `${k}: ${v}`),
    "",
    `Review it here: ${dashboard}`,
  ].join("\n");

  // HTML version. EVERY value goes through escapeHtml, because names etc. are typed by customers.
  const html = `<div style="font-family:Arial,sans-serif;font-size:16px;color:#111">
  <p>A new payment receipt is waiting at <strong>${escapeHtml(d.venueName)}</strong>.</p>
  <table cellpadding="6" style="border-collapse:collapse">
    ${rows.map(([k, v]) => `<tr><td style="color:#666">${escapeHtml(k)}</td><td><strong>${escapeHtml(v)}</strong></td></tr>`).join("\n    ")}
  </table>
  <p><a href="${escapeHtml(dashboard)}" style="background:#fd010a;color:#fff;padding:12px 20px;border-radius:999px;text-decoration:none;display:inline-block">Review receipt</a></p>
</div>`;

  return { subject: `New receipt to check: ${d.bookingCode} (${peso(d.amount)})`, html, text };
}

/** Send through Resend's API. Returns false on any failure instead of throwing. */
export async function sendEmail(
  apiKey: string,
  from: string,
  to: string,
  content: EmailContent,
  fetchFn: typeof fetch = fetch,
): Promise<boolean> {
  try {
    const res = await fetchFn("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [to], subject: content.subject, html: content.html, text: content.text }),
      signal: AbortSignal.timeout(8000), // don't keep the customer waiting on a slow email service
    });
    return res.ok;
  } catch {
    return false;
  }
}

"use client";
// /b/{code}?t={token}: the customer's private booking page.
// held              -> pay by QR, upload receipt (or release the slot)
// awaiting_approval -> "receipt received", refreshes on its own
// approved / rejected / cancelled / expired -> the outcome, with the reason
import { use, useCallback, useEffect, useState } from "react";
import { browser } from "react-dom";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { PickleballIcon } from "@/components/landing/PickleballIcon";
import { Countdown } from "@/components/booking/Countdown";
import { Turnstile } from "@/components/booking/Turnstile";
import { assetUrl, callFunction, supabase } from "@/lib/supabase";
import { compressReceipt } from "@/lib/image";
import { formatTime } from "@/lib/schedule";
import { peso } from "@/lib/venue-data";

type Status = {
  booking_id: string; code: string; status: string; amount: number; hold_expires_at: string;
  reject_reason: string | null; cancel_reason: string | null; venue_name: string; court_name: string;
  slots: { starts_at: string; ends_at: string }[]; payment_qr_path: string | null;
};

const TZ = "Asia/Manila"; // all venues are in the Philippines for now

function whenText(s: Status) {
  if (!s.slots.length) return "";
  const start = s.slots[0].starts_at;
  const end = s.slots[s.slots.length - 1].ends_at;
  const day = new Date(start).toLocaleDateString("en-US", { timeZone: TZ, weekday: "long", month: "long", day: "numeric" });
  return `${day} · ${formatTime(start, TZ)} to ${formatTime(end, TZ)}`;
}

export function BookingStatus() {
  // Browser only: the private token is in the URL, and the countdown uses the current time.
  use(browser("Booking pages read a private link and a live countdown."));
  const { code } = useParams<{ code: string }>();
  const token = useSearchParams().get("t") ?? "";
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const load = useCallback(() => setReloadKey((k) => k + 1), []);

  useEffect(() => {
    let cancelled = false;
    supabase.rpc("get_booking_status_by_code", { p_code: code, p_access_token: token }).then(({ data, error }) => {
      if (cancelled) return;
      if (error || !data?.length) setError("We couldn't find that booking. Please use the exact link you got when you booked.");
      else setStatus(data[0] as Status);
    });
    return () => { cancelled = true; };
  }, [code, token, reloadKey]);

  // While the court is checking the receipt, refresh every 30 seconds
  useEffect(() => {
    if (status?.status !== "awaiting_approval") return;
    const id = setInterval(load, 30_000);
    return () => clearInterval(id);
  }, [status?.status, load]);

  if (error) return <Card tone="red"><p role="alert">{error}</p><BookAgain /></Card>;
  if (!status) return <div className="flex justify-center py-24"><PickleballIcon className="size-12 text-court-red" spinning /></div>;

  return (
    <div className="space-y-6">
      <header>
        <p className="text-sm uppercase tracking-[0.2em] text-court-teal">Booking {status.code}</p>
        <h1 className="font-headline mt-1 text-4xl sm:text-5xl">{status.court_name}</h1>
        <p className="mt-2 text-lg">{whenText(status)}</p>
        <p className="text-court-gray">{status.venue_name} · {peso(status.amount)}</p>
      </header>

      {status.status === "held" && <PaymentPanel status={status} token={token} onChange={load} />}
      {status.status === "awaiting_approval" && (
        <Card tone="teal">
          <h2 className="font-headline text-3xl text-court-teal">Receipt received</h2>
          <p className="mt-2">The court is checking your payment. This page updates on its own; you can also come back to this link anytime.</p>
        </Card>
      )}
      {status.status === "approved" && (
        <Card tone="teal">
          <h2 className="font-headline text-3xl text-court-teal">Confirmed. See you on court!</h2>
          <p className="mt-2">Show this page or your booking code <strong>{status.code}</strong> when you arrive.</p>
        </Card>
      )}
      {status.status === "rejected" && (
        <Card tone="red">
          <h2 className="font-headline text-3xl">Payment not accepted</h2>
          <p className="mt-2">Reason from the court: <strong>{status.reject_reason}</strong></p>
          <p className="mt-2 text-court-gray">The slot has been released. Please contact the venue if you think this is a mistake.</p>
          <BookAgain />
        </Card>
      )}
      {status.status === "cancelled" && (
        <Card tone="red">
          <h2 className="font-headline text-3xl">Booking cancelled</h2>
          <p className="mt-2">Reason from the court: <strong>{status.cancel_reason}</strong></p>
          <BookAgain />
        </Card>
      )}
      {status.status === "expired" && (
        <Card tone="red">
          <h2 className="font-headline text-3xl">This hold has ended</h2>
          <p className="mt-2">No receipt came in before the time ran out, or the slot was released. The slot is open again.</p>
          <BookAgain />
        </Card>
      )}

      <SaveLink />
    </div>
  );
}

function PaymentPanel({ status, token, onChange }: { status: Status; token: string; onChange: () => void }) {
  const [reference, setReference] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [turnstile, setTurnstile] = useState<string | null>(null);
  const [turnstileKey, setTurnstileKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function upload(e: React.FormEvent) {
    e.preventDefault();
    if (!file || !reference.trim() || !turnstile) return;
    setBusy(true);
    setMessage(null);
    try {
      const form = new FormData();
      form.append("booking_id", status.booking_id);
      form.append("access_token", token);
      form.append("reference_no", reference);
      form.append("turnstile_token", turnstile);
      form.append("file", await compressReceipt(file));
      const { ok, data } = await callFunction<{ message?: string }>("upload-receipt", form, false);
      if (ok) { onChange(); return; }
      setMessage(data.message ?? "Upload failed. Please try again.");
    } catch (err) {
      setMessage((err as Error).message);
    }
    setTurnstile(null);
    setTurnstileKey((k) => k + 1);
    setBusy(false);
  }

  async function release() {
    if (!confirm("Release this slot so someone else can book it?")) return;
    setBusy(true);
    await supabase.rpc("release_hold", { p_booking_id: status.booking_id, p_access_token: token });
    onChange();
  }

  return (
    <form onSubmit={upload} className="space-y-5">
      <Card tone="red">
        <p className="text-court-gray">Pay within <strong className="font-headline text-3xl text-white"><Countdown until={status.hold_expires_at} onDone={onChange} /></strong></p>
        <p className="mt-1 text-sm text-court-gray">After that the slot is released for others.</p>
      </Card>

      <section className="rounded-2xl border border-court-line bg-court-card p-5">
        <h2 className="font-headline text-2xl">1. Scan and pay exactly {peso(status.amount)}</h2>
        {status.payment_qr_path ? (
          // eslint-disable-next-line @next/next/no-img-element -- QR comes from Supabase Storage, sized by the venue
          <img src={assetUrl(status.payment_qr_path)} alt="Venue payment QR code (GCash / Maya)" className="mx-auto mt-4 w-64 max-w-full rounded-xl bg-white p-2" />
        ) : (
          <div className="mt-4 rounded-xl border border-dashed border-court-gray/50 p-6 text-center text-court-gray">
            The venue&apos;s GCash / Maya QR code will appear here.<br />(Portfolio demo: no real QR yet.)
          </div>
        )}
      </section>

      <section className="space-y-4 rounded-2xl border border-court-line bg-court-card p-5">
        <h2 className="font-headline text-2xl">2. Send your receipt</h2>
        <label className="block">
          <span className="text-court-gray">Reference number (from your GCash / Maya receipt)</span>
          <input value={reference} onChange={(e) => setReference(e.target.value)} required placeholder="e.g. 1234 567 890123"
            className="mt-1 block h-12 w-full rounded-xl border border-court-line bg-court-bg px-4 text-base text-white focus:border-court-teal focus:outline-none" />
        </label>
        <label className="block">
          <span className="text-court-gray">Screenshot of your receipt</span>
          <input type="file" accept="image/*" required onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            className="mt-1 block w-full rounded-xl border border-court-line bg-court-bg p-3 text-base file:mr-3 file:rounded-full file:border-0 file:bg-court-red file:px-4 file:py-2 file:font-semibold file:text-white" />
        </label>
        <Turnstile key={turnstileKey} onToken={setTurnstile} />
        {message && <p role="alert" className="rounded-xl border border-court-red/60 bg-court-bg p-3">{message}</p>}
        <Button type="submit" size="lg" className="w-full" disabled={busy || !file || !reference.trim() || !turnstile}>
          <span className="font-headline text-xl">{busy ? "Sending…" : "Send receipt"}</span>
        </Button>
      </section>

      <button type="button" onClick={release} disabled={busy}
        className="mx-auto block min-h-11 px-4 text-court-gray underline underline-offset-4 hover:text-white">
        I changed my mind, release my slot
      </button>
    </form>
  );
}

function SaveLink() {
  const [copied, setCopied] = useState(false);
  return (
    <section className="rounded-2xl border border-court-line bg-court-card p-5">
      <h2 className="font-semibold">Keep this page&apos;s link</h2>
      <p className="mt-1 text-court-gray">It&apos;s your private booking pass. Anyone with the link can see this booking, so don&apos;t share it.</p>
      <Button type="button" variant="outline" className="mt-3"
        onClick={async () => { await navigator.clipboard.writeText(window.location.href); setCopied(true); }}>
        {copied ? "Link copied" : "Copy link"}
      </Button>
    </section>
  );
}

function BookAgain() {
  return (
    <Button asChild className="mt-4">
      <Link href="/book"><span className="font-headline text-xl">Book again</span></Link>
    </Button>
  );
}

function Card({ tone, children }: { tone: "red" | "teal"; children: React.ReactNode }) {
  return (
    <div className={`rounded-2xl border bg-court-card p-5 ${tone === "teal" ? "border-court-teal/60" : "border-court-red/50"}`}>
      {children}
    </div>
  );
}

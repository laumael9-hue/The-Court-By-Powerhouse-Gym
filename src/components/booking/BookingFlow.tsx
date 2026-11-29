"use client";
// /book: pick a date, tap back-to-back hours, fill in details, hold the slot.
// Availability and the price preview come from the database; the create-booking
// Edge Function makes the real booking (and recalculates the real price).
import { use, useEffect, useMemo, useState } from "react";
import { browser } from "react-dom";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { PickleballIcon } from "@/components/landing/PickleballIcon";
import { Turnstile } from "@/components/booking/Turnstile";
import { callFunction, VENUE_SLUG } from "@/lib/supabase";
import { loadTaken, loadVenueBundle, peso, type VenueBundle } from "@/lib/venue-data";
import { businessDate, businessDaySlots, formatTime, nextDates, priceFor, toggleSelection } from "@/lib/schedule";

type NewBooking = { code: string; access_token: string };
type ApiError = { error?: string; message?: string };

const DAYS_AHEAD = 14;

function dayLabel(date: string) {
  const d = new Date(`${date}T12:00:00Z`);
  return {
    weekday: d.toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" }),
    day: d.toLocaleDateString("en-US", { day: "numeric", timeZone: "UTC" }),
    month: d.toLocaleDateString("en-US", { month: "short", timeZone: "UTC" }),
  };
}

export function BookingFlow() {
  // Render only in the browser: the schedule depends on the current time.
  use(browser("The booking schedule depends on the current time."));
  const router = useRouter();
  const [bundle, setBundle] = useState<VenueBundle | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [date, setDate] = useState<string | null>(null);
  const [courtId, setCourtId] = useState<string | null>(null);
  // Taken slots for one date. Loading = this is for a different date than the one shown.
  const [takenFor, setTakenFor] = useState<{ date: string; map: Map<string, Set<string>> } | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [selected, setSelected] = useState<string[]>([]);
  const [now, setNow] = useState(() => new Date());

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [isMember, setIsMember] = useState(false);
  const [memberId, setMemberId] = useState("");
  const [token, setToken] = useState<string | null>(null);
  const [turnstileKey, setTurnstileKey] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // Load venue, courts and prices once
  useEffect(() => {
    loadVenueBundle()
      .then((b) => {
        setBundle(b);
        setDate(businessDate(new Date(), b.venue));
        setCourtId(b.courts[0]?.id ?? null);
      })
      .catch((e: Error) => setLoadError(e.message));
  }, []);

  // Keep "now" fresh so slots that start soon become unbookable
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(id);
  }, []);

  // Load taken slots whenever the date changes (or after a "slot taken" error)
  useEffect(() => {
    if (!date) return;
    let cancelled = false;
    loadTaken(date)
      .then((map) => { if (!cancelled) setTakenFor({ date, map }); })
      .catch((e: Error) => { if (!cancelled) setLoadError(e.message); });
    return () => { cancelled = true; };
  }, [date, reloadKey]);
  const taken = takenFor?.date === date ? takenFor.map : null;

  function pickDate(d: string) {
    setDate(d);
    setSelected([]); // a new day starts a new selection
  }

  const venue = bundle?.venue;
  const dates = useMemo(() => (venue ? nextDates(businessDate(now, venue), DAYS_AHEAD) : []), [venue, now]);
  const slots = useMemo(() => (venue && date ? businessDaySlots(date, venue) : []), [venue, date]);
  const takenHere = (courtId && taken?.get(courtId)) || new Set<string>();

  const priceOf = (minute: number) =>
    venue && date && courtId ? priceFor(date, minute, venue, bundle!.rules, courtId, isMember) : null;
  const selectedSlots = slots.filter((s) => selected.includes(s.start));
  const total = selectedSlots.reduce((sum, s) => sum + (priceOf(s.minute) ?? 0), 0);

  const canSubmit = selected.length > 0 && name.trim() && phone.trim() && token && (!isMember || memberId.trim()) && !submitting;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSubmit || !courtId || !date) return;
    setSubmitting(true);
    setSubmitError(null);
    const { ok, data } = await callFunction<NewBooking & ApiError>("create-booking", JSON.stringify({
      venue_slug: VENUE_SLUG,
      court_id: courtId,
      slot_starts: [...selected].sort(),
      customer_name: name,
      customer_phone: phone,
      customer_email: email || null,
      is_member: isMember,
      member_id: isMember ? memberId : null,
      turnstile_token: token,
    }));
    if (ok) {
      // Keep the private link on this device too, in case they close the tab
      try { localStorage.setItem("court:lastBooking", JSON.stringify({ code: data.code, t: data.access_token })); } catch {}
      router.push(`/b/${data.code}?t=${data.access_token}`);
      return;
    }
    setSubmitError(data.message ?? "Something went wrong. Please try again.");
    if (data.error === "CB001") { setSelected([]); setReloadKey((k) => k + 1); }
    setToken(null);
    setTurnstileKey((k) => k + 1); // Turnstile tokens are single-use: get a fresh one
    setSubmitting(false);
  }

  if (loadError) {
    return <p role="alert" className="rounded-2xl border border-court-red/50 bg-court-card p-6">{loadError}</p>;
  }
  if (!bundle || !venue || !date) {
    return (
      <div className="flex justify-center py-24" aria-label="Loading schedule">
        <PickleballIcon className="size-12 text-court-red" spinning />
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-8">
      {/* 1. Date */}
      <section aria-labelledby="pick-date">
        <h2 id="pick-date" className="font-headline text-2xl">1. Pick a date</h2>
        <div className="mt-3 flex gap-2 overflow-x-auto pb-2 [scrollbar-width:none]">
          {dates.map((d) => {
            const l = dayLabel(d);
            const active = d === date;
            return (
              <button key={d} type="button" onClick={() => pickDate(d)} aria-pressed={active}
                className={`flex min-h-16 min-w-16 shrink-0 flex-col items-center justify-center rounded-2xl border px-3 py-2 transition-colors ${active ? "border-court-red bg-court-red text-white" : "border-court-line bg-court-card text-court-gray hover:border-court-gray"}`}>
                <span className="text-xs uppercase">{l.weekday}</span>
                <span className="font-headline text-2xl text-white">{l.day}</span>
                <span className="text-xs">{l.month}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Court picker only when the venue has more than one */}
      {bundle.courts.length > 1 && (
        <section aria-labelledby="pick-court">
          <h2 id="pick-court" className="font-headline text-2xl">Court</h2>
          <div className="mt-3 flex flex-wrap gap-2">
            {bundle.courts.map((c) => (
              <button key={c.id} type="button" onClick={() => { setCourtId(c.id); setSelected([]); }} aria-pressed={c.id === courtId}
                className={`min-h-11 rounded-full border px-4 ${c.id === courtId ? "border-court-red bg-court-red" : "border-court-line bg-court-card"}`}>
                {c.name}
              </button>
            ))}
          </div>
        </section>
      )}

      {/* 2. Time */}
      <section aria-labelledby="pick-time">
        <h2 id="pick-time" className="font-headline text-2xl">2. Pick your hours</h2>
        <p className="mt-1 text-court-gray">Tap a start time, then the next ones for longer games (up to 4 hours).</p>
        {!taken ? (
          <div className="flex justify-center py-10"><PickleballIcon className="size-8 text-court-red" spinning /></div>
        ) : (
          <ul className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {slots.map((s) => {
              const price = priceOf(s.minute);
              const isTaken = takenHere.has(s.start);
              const isPast = new Date(s.start) <= now;
              const isSelected = selected.includes(s.start);
              const disabled = isTaken || isPast || price == null;
              return (
                <li key={s.start}>
                  <button type="button" disabled={disabled} aria-pressed={isSelected}
                    onClick={() => setSelected((sel) => toggleSelection(sel, s.start, venue.slot_minutes))}
                    className={`flex min-h-14 w-full flex-col items-start justify-center rounded-xl border px-3 py-2 text-left transition-colors
                      ${isSelected ? "border-court-red bg-court-red text-white"
                        : disabled ? "cursor-not-allowed border-court-line bg-court-bg text-court-gray/50 line-through"
                        : "border-court-teal/60 bg-court-card hover:border-court-teal"}`}>
                    <span className="font-semibold">{s.label}</span>
                    <span className={`text-sm ${isSelected ? "text-white/90" : disabled ? "" : "text-court-teal"}`}>
                      {isTaken ? "Taken" : isPast ? "Passed" : price == null ? "Closed" : peso(price)}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* 3. Details */}
      <section aria-labelledby="your-details" className="space-y-4">
        <h2 id="your-details" className="font-headline text-2xl">3. Your details</h2>
        <Field label="Full name" value={name} onChange={setName} autoComplete="name" required />
        <Field label="Mobile number" value={phone} onChange={setPhone} type="tel" inputMode="tel" autoComplete="tel" placeholder="0917 123 4567" required />
        <Field label="Email (optional)" value={email} onChange={setEmail} type="email" autoComplete="email" />
        <label className="flex min-h-11 items-center gap-3">
          <input type="checkbox" checked={isMember} onChange={(e) => setIsMember(e.target.checked)} className="size-5 accent-court-red" />
          <span>I&apos;m a Powerhouse Gym member</span>
        </label>
        {isMember && (
          <Field label="Membership ID (the court checks this before confirming)" value={memberId} onChange={setMemberId} required />
        )}
      </section>

      {/* Summary + submit */}
      <section className="sticky bottom-0 -mx-4 space-y-3 border-t border-court-line bg-court-bg/95 px-4 py-4 backdrop-blur">
        {selectedSlots.length > 0 ? (
          <p className="text-lg">
            <span className="text-court-gray">{formatTime(selectedSlots[0].start, venue.timezone)} to {formatTime(selectedSlots[selectedSlots.length - 1].end, venue.timezone)} · </span>
            <strong className="font-headline text-2xl">{peso(total)}</strong>
          </p>
        ) : (
          <p className="text-court-gray">Pick at least one hour above.</p>
        )}
        <Turnstile key={turnstileKey} onToken={setToken} />
        {submitError && <p role="alert" className="rounded-xl border border-court-red/60 bg-court-card p-3">{submitError}</p>}
        <Button type="submit" size="lg" className="group w-full" disabled={!canSubmit}>
          <PickleballIcon className={`size-5 text-white ${submitting ? "animate-spin-slow" : ""}`} />
          <span className="font-headline text-xl">{submitting ? "Holding your slot…" : "Hold my slot"}</span>
        </Button>
        <p className="text-center text-sm text-court-gray">
          Your slot is held for {venue.hold_minutes} minutes while you pay by GCash or Maya.
        </p>
      </section>
    </form>
  );
}

function Field(props: {
  label: string; value: string; onChange: (v: string) => void; type?: string; required?: boolean;
  autoComplete?: string; inputMode?: "tel"; placeholder?: string;
}) {
  return (
    <label className="block">
      <span className="text-court-gray">{props.label}</span>
      <input
        type={props.type ?? "text"} value={props.value} onChange={(e) => props.onChange(e.target.value)}
        required={props.required} autoComplete={props.autoComplete} inputMode={props.inputMode} placeholder={props.placeholder}
        className="mt-1 block h-12 w-full rounded-xl border border-court-line bg-court-card px-4 text-base text-white placeholder:text-court-gray/50 focus:border-court-teal focus:outline-none"
      />
    </label>
  );
}

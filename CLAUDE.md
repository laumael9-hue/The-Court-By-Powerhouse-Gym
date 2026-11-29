@AGENTS.md

# Master Prompt: The Court by Powerhouse Gym, Booking Site (v1)

## 1. Engineering rules

- Build one milestone at a time (section 10). Share the plan before starting each one.
- **Test before calling anything done.** If something fails, report the error plainly.
- **Ask before anything destructive or hard to undo:** deleting data, changing the production database, deploying publicly.
- Keep code readable: small files, clear names, comments on anything non-obvious.
- If there's a simpler, cheaper or safer approach than what's written here, flag it before building.
- Commit after each working step with a clear message.

## 2. The project

A booking website for **The Court by Powerhouse Gym**, a single outdoor pickleball court in Cebu, Philippines, lit for night play.

- Players book an hourly slot, pay by scanning the venue's QR code (GCash, Maya, bank), and upload proof of payment.
- The owner checks payments in a dashboard and confirms or rejects each booking.
- An **AI receipt checker** reads each payment screenshot and flags problems, so the owner only double-checks what's flagged.

**Goal:** replace booking by Messenger with a fast, self-serve booking flow, and cut the owner's manual payment checking. It's built as a portfolio project with a case study at the end.

**Permission rule:** this uses a real business's name, logo and photos. Until the owner approves:
- Show a small banner on every page: "Portfolio demo. Not the official Powerhouse Gym booking site."
- Add `noindex` so search engines don't list it.
- Don't use the group/tournament photo (it shows real people, including a child). Use the court photo only.

## 3. Unknowns (use placeholders)

All venue facts live in ONE config file (`src/config/venue.ts`). Unconfirmed ones are marked `// PLACEHOLDER`.

**Confirmed by owner (2026-11-29):**
- Rates: ₱300/hr day, ₱350/hr night. Night runs until closing, including 12 AM to 2 AM.
- Gym members: ₱250/hr, any time.
- Closes 2:00 AM.

**Still placeholders:**
- Address and Google Maps link
- Opening time (placeholder: 6:00 AM)
- Night rate start (placeholder: 6 PM)
- Facebook page link and contact number

## 4. Tech stack

| Tool | Job |
|---|---|
| **Next.js** (App Router, TypeScript) | The website and server code |
| **Tailwind CSS + shadcn/ui** | Styling and ready-made components |
| **Supabase** | Postgres database, owner login (Auth), file storage (Storage), scheduled jobs (pg_cron) |
| **Resend** | Email notifications |
| **Claude API** (vision + structured output) | AI receipt checker. Check docs.claude.com for the current model name; don't guess it |
| **Vercel** | Hosting, deploys from GitHub |
| **GitHub** | Code storage, one commit per finished step |
| **Vitest** | Tests |

Use the latest stable versions. Secrets go in `.env.local` only, and `.env*` stays in `.gitignore`. Never commit keys.

**Not in this version:** online payment gateways (no PayMongo), player accounts, multiple venues, ratings, clubs, a mobile app.

## 5. Brand and design: sleek, sporty, mobile first

**Assets** are in `public/brand/`: `the-court-logo-1024.png`, `the-court-logo-512.png`, `favicon-192.png`, `favicon-32.png`, plus the court photo (aerial view).

**Colors** (sampled from the real logo and court):
- Background: near-black `#0B0B0C`, card surfaces `#16171A`
- Brand red: `#FD010A` (main buttons, key highlights)
- Court teal: `#01C8E5` (use sparingly: "available" slots, small accents)
- Court gray: `#ABB5B9` (secondary text, borders)
- White `#FFFFFF` for headings

**Type:** headlines in **Barlow Condensed**, ExtraBold Italic, uppercase. Body text in **Inter**. Both via `next/font`.

**Details:** thin court-line graphics as background accents, red speed-line swooshes, a red pickleball icon for loading states and the "Book now" button. Big touch targets. Good contrast, body at least 16px.

**Owner-facing message on the landing page:** "No more 'available pa ba?' messages at 11 PM."

## 6. How booking works

Players book as **guests** (name, mobile number, email). No account needed. They get a private status link.

**Gym member rate:** a player can tick "I'm a Powerhouse Gym member" and must type their membership ID. They pay the member rate. The owner sees the member ID next to the booking and checks it when confirming. If it's not valid, the owner rejects with a reason. No member list is stored in this version.

**Booking statuses:**
- `held`: slot reserved for 15 minutes while the player pays (owner can change the hold time)
- `pending_verification`: proof uploaded, waiting for the owner
- `confirmed`: owner approved
- `rejected`: owner rejected (reason shown to the player)
- `expired`: hold ran out with no proof
- `cancelled`: cancelled by owner

**Player flow:**
1. Pick a date and an open slot (1 hour minimum, can book back-to-back hours)
2. Enter name, mobile, email → slot becomes `held` for 15 minutes, with a visible countdown
3. See the venue's QR codes and the exact amount to pay
4. Pay in their own app, then upload the screenshot and type the reference number
5. Status becomes `pending_verification`. They get an email: "Proof received"
6. Owner confirms → `confirmed` + email. Owner rejects → `rejected` + email with the reason

**Time zone:** everything in `Asia/Manila`. Store timestamps as `timestamptz`.

## 7. Database (Supabase Postgres)

Tables:
- `venue_settings`: hourly rates, night rate start time, opening hours, hold minutes, slot length
- `payment_methods`: label, account name, account number (last 4 shown only), `qr_image_path`, `is_active`, sort order
- `bookings`: id, `start_at`, `end_at`, customer name/mobile/email, amount, status, `hold_expires_at`, `reference_number`, `proof_image_path`, `ai_check` (jsonb), `reject_reason`, `access_token`, timestamps
- `blocked_slots`: start, end, reason

**Rules that must never break:**
- **No double bookings.** Postgres exclusion constraint on the time range using `btree_gist`, applied only to `held`, `pending_verification` and `confirmed`. Blocked slots must also prevent booking.
- **Reference numbers are unique** across all non-rejected bookings.
- **Expired holds release the slot.** pg_cron marks overdue `held` bookings `expired` every minute, and the booking action also expires stale holds before checking availability.

**Security:**
- Row Level Security on every table.
- Guests never read `bookings` directly; guest actions go through server code that checks `access_token`.
- Only the logged-in owner sees the dashboard and all bookings.
- Storage: `qr-codes` bucket public; `payment-proofs` bucket **private**, viewed via short-lived signed links.
- Uploads: jpg, png, webp only, max 5 MB.

## 8. Owner dashboard (`/admin`, login required)

- **Today:** timeline of the day's bookings and blocked slots
- **To verify:** `pending_verification` bookings with screenshot, reference number, AI badge (green/yellow/red + reasons), Confirm / Reject (reject requires a reason)
- **Calendar:** see and block slots on any date
- **Settings:** rates, hours, hold minutes, upload/replace/reorder/hide QR codes

## 9. AI receipt checker

1. Server sends the image to the Claude API.
2. Claude returns structured JSON only: `payment_app`, `amount`, `reference_number`, `paid_at`, `recipient_name`, `recipient_number_last4`, `confidence` (0 to 1), `is_payment_receipt`.
3. Our code (not the AI) compares: amount, reference number, payment time after booking creation, recipient matches an active payment method, reference not already used.
4. Save to `bookings.ai_check` with verdict green / yellow / red plus plain-English reasons.

**Rules:** AI never confirms or rejects. API failure → "Not checked", booking still works. Prompt and comparison logic in their own files. Tests for comparison logic; fixture screenshots in `tests/fixtures/receipts/`. Spending limit on the API key.

## 10. Milestones

1. **Design + landing page live on Vercel.**
2. **Database + schedule + booking with 15-minute holds.** Test proves no double booking; expired hold frees the slot.
3. **QR payment + proof upload + owner Confirm/Reject.**
4. **Owner dashboard + emails.**
5. **AI receipt checker.**
6. **Case study.**

## 11. Definition of done

- Live on Vercel, works well on mobile
- No double bookings possible (proven by a test)
- Full player and owner flows work end to end
- AI checker works and fails safely
- No secrets in the repo; RLS on every table
- README + case study ready

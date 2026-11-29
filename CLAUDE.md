@AGENTS.md

# Master Prompt: Court Booking System (Standard tier) v2.1

Items marked **[Added]** close gaps found in review of v1. Items marked **[v2.1]** are decisions made on 2026-11-29 after v2 was written. Check both first.

## 0. Decisions log [v2.1]

- **Frontend stays Next.js** (App Router, TypeScript) on Vercel, not Vite. The landing page is already live. Next.js follows the same security rule v2 set for Vite: the browser and the Next.js server only ever use the public anon key. Secrets live in Supabase Edge Function secrets.
- **Double-booking guard:** exclusion constraint on `tstzrange(starts_at, ends_at)` per `court_id` where `is_active` (`btree_gist`). Chosen over the partial unique index because it also catches overlapping slots of different lengths.
- **Member rate:** a price rule can carry an optional `member_price_per_slot`. Customers tick "member" and type a membership ID; staff check it when approving. No member list is stored.
- **AI receipt checker:** out of scope for Standard, but it is the **next tier built right after Standard** (portfolio priority: AI Engineer job hunt).
- **Supabase:** org "Cebu Demo Court Bookings" (free plan), project `cebu-court-bookings`, ref `oifugcvzuneiwqnojwza`, region Singapore (ap-southeast-1), Postgres 17. One project serves all venues. Step 1 schema applied 2026-11-29.
- **Local testing:** no Docker in the cloud dev sandbox, so database tests run on local Postgres 16 + pgTAP with a small shim that imitates Supabase's `auth` schema and roles. Migrations are applied to the real project only after local tests pass, and only with the owner's go-ahead.
- **Step 2 access calls (2026-11-29):** only owners edit venue settings, courts and price rules (staff read + review). Nobody updates bookings directly, including owners; all changes go through RPCs. `alert_email` and `access_token_hash` are hidden at column level (owners read the email via `get_venue_alert_email`). Venue membership is managed by the platform admin (service role) for now. Policy helpers live in the non-API `private` schema.
- **Migrations on the live project** are applied through the Supabase MCP, which records its own version timestamps. Before ever using `supabase db push`, run `supabase migration repair` so the history matches `supabase/migrations/`.
- **Supabase API keys (2026-11-29):** legacy `anon`/`service_role` keys stop working at the end of 2026. Use the **publishable key** (`sb_publishable_...`) in the browser (env `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`) and the **secret key** (`SUPABASE_SECRET_KEYS["default"]`) in Edge Functions. Functions authorize requests themselves and run with `verify_jwt = false` (set in `supabase/config.jsonc`).
- **Step 4 calls:** venue logos/QR codes are owner-only writes (spec said "members"; kept consistent with owner-only settings). `venue-assets` allows JPG/PNG/WebP up to 2 MB, no SVG (SVG can carry scripts). `TURNSTILE_SECRET_KEY` currently holds Cloudflare's always-pass **test** secret; replace it with the real key in step 8. With no secret set, `upload-receipt` refuses uploads (fails closed).
- **Error codes** returned by the RPCs: CB001 slot taken, CB002 invalid slots, CB003 venue/court not found, CB004 too many holds, CB005 no price rule, CB006 booking not found or wrong token, CB007 not waiting for payment, CB008 reference already used, CB009 receipt path not allowed, CB010 bad reference format, CB012 wrong status for this action, CB013 reason required, CB014 unknown decision, 22023 invalid phone. Non-members always get CB006, same as an unknown booking.
- **Tests:** `npm run test:db` (pgTAP + 10-connection race test), `npm run test:edge` (deno check + deno test), `npx vitest run`, `node scripts/check-landing.cjs` (needs `next start -p 3100`).
- **Step 5 calls:** owners AND staff can approve/reject (reviewing receipts is staff's job); either can cancel an approved booking. Added `cancel_reason`, `cancelled_at`, `cancelled_by` (the customer sees the cancel reason). Onboarding an owner: invite them in Supabase Authentication, then run `select private.add_venue_member('<venue-slug>', '<email>', 'owner');` in the SQL editor. **Before step 9:** turn OFF "Allow new users to sign up" in Supabase Auth so only invited people get accounts.
- **Step 6 calls:** the owner alert is sent by `upload-receipt` itself right after `submit_receipt` succeeds (no separate `notify-owner` function or DB webhook). Email failures are logged and never fail the booking. Secret `RESEND_API_KEY` is set in Supabase. Sender is Resend's test address `onboarding@resend.dev` (optional env `NOTIFY_FROM`), which only delivers to the Resend account's own email until a domain is verified. Dashboard link uses env `SITE_URL` (default the Vercel URL). Live test 2026-11-29: email delivered.
- **Deploying `upload-receipt` via the Supabase MCP:** pass `import_map_path: "deno.json"` and `verify_jwt: false`, and send index.ts, handler.ts, lib.ts, notify.ts and deno.json.
- **One codebase, one Vercel project per venue (2026-11-29):** this website serves The Court only. Other venues get their own website: a new Vercel project from this same repo with a different `NEXT_PUBLIC_VENUE_SLUG`, sharing the one Supabase project. Never copy the repo per venue. Routes are therefore `/book` and `/b/{code}` (no `/v/{slug}`); `/` stays the venue landing page. This answers the "site root" open question.
- **The Court seed:** `supabase/seed.sql` (re-runnable). Hold = 30 minutes (v2 default; owner can change 15-60). The repo is **public**: never commit keys or personal data. The alert email is set on the live database only.
- **Step 8 (customer pages):** `create_booking` is server-only; browsers call the `create-booking` Edge Function (Turnstile first). Added `release_hold` ("I changed my mind") and `get_booking_status_by_code` (powers `/b/{code}?t={token}`). Edge Functions share `supabase/functions/_shared/lib.ts`; deploy each with nested file names (e.g. `create-booking/index.ts` + `_shared/lib.ts`, entrypoint `create-booking/index.ts`, import map `create-booking/deno.json`). `/book` and `/b/[code]` render browser-only via `use(browser())` inside `<Suspense>` (required by `cacheComponents`). `/b/*` sends `Referrer-Policy: no-referrer` so the token never leaks. Vercel env (all public): `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `NEXT_PUBLIC_VENUE_SLUG`, `NEXT_PUBLIC_TURNSTILE_SITE_KEY` (currently Cloudflare's always-pass TEST key `1x00000000000000000000AA`; swap with the real site key AND the real `TURNSTILE_SECRET_KEY` together). E2E: `node scripts/e2e-booking.cjs <receipt.jpg>` (or `BASE_URL=https://...`); it leaves bookings named "E2E Player" (and sends owner alert emails) that must be deleted afterwards.
- **Planned after step 9:** player emails ("booking received" and "confirmed").
- **Powerhouse demo rule (kept from v1):** The Court by Powerhouse Gym is a real business. Until its owner approves: every page shows "Portfolio demo. Not the official Powerhouse Gym booking site.", pages are `noindex`, and the group/tournament photo (real people, including a child) is never used.

## 1. Engineering rules

- One build step at a time (section 12). Share the plan before starting, and run that step's tests before moving on.
- Explain each SQL block and comment every line.
- Flag any simpler or safer approach before starting.
- Ask before anything destructive: dropping tables, resetting data, changing a live project.
- All schema changes are SQL migration files in the repo (`supabase/migrations`, Supabase CLI format). No manual edits in the dashboard.
- Never rely on the frontend for anything security or money related: availability, price, status changes.
- Secrets live in env files that stay in `.gitignore`. The service role key never reaches the browser or Vercel.
- Commit after each working step with a clear message.

## 2. The product

A multi-tenant court booking system for small venues (pickleball, badminton, basketball) in the Philippines. Multi-tenant means one system and one database serve many venues, with each venue's data kept separate.

- Customers book court slots without an account, pay by scanning the venue's QR code, and submit a reference number + receipt screenshot.
- Owners and staff log in, review receipts, and approve or reject bookings.
- It's sold to venues as the **Standard** package. Demo venues show it to prospects.

**Out of scope for this build:** PayMongo or any payment gateway, AI features (chatbot, receipt checker: next tier, see section 0), SMS, reminders, reports, customer accounts.

## 3. Stack

| Part | Tool |
|---|---|
| Database, owner login, file storage, server functions | **Supabase**: Postgres, Auth (owners/staff only), Storage, Edge Functions, pg_cron |
| Frontend | **Next.js** (App Router, TypeScript) + Tailwind CSS + shadcn/ui + Motion, on **Vercel** [v2.1]. Talks to Supabase with the public anon key only |
| Bot protection **[Added]** | Cloudflare Turnstile on the booking form |
| Tests | pgTAP for database tests (local Postgres 16 in the sandbox, see section 0), Vitest for frontend logic, Playwright smoke check (`scripts/check-landing.cjs`) |

Rules:
- One Supabase project serves ALL venues. Every tenant-owned table has `venue_id`.
- All times are stored as `timestamptz`. Venue timezone defaults to `'Asia/Manila'`.
- **[Added] Venue URLs:** path-based (`/v/{slug}`). Subdomains can come later.
- **[Added] Env vars:** only `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` and `NEXT_PUBLIC_TURNSTILE_SITE_KEY` go into Vercel [v2.1: Next.js names]. Secret keys (service role, Turnstile secret, email API key) live only in Supabase Edge Function secrets.

## 4. Booking lifecycle (status values)

| Status | Meaning | Slots |
|---|---|---|
| `held` | Customer picked slots and reached the payment step | Blocked until `hold_expires_at` |
| `awaiting_approval` | Customer submitted reference number + receipt | Stay blocked, no expiry |
| `approved` | Owner confirmed payment | Blocked |
| `rejected` | Owner rejected | Freed |
| `expired` | Hold ran out before a receipt was submitted | Freed |
| `cancelled` | Owner cancelled | Freed |

Allowed moves: `held → awaiting_approval | expired`, `awaiting_approval → approved | rejected`, `approved → cancelled`. **[Added]** Anything else raises an error.

## 5. Tables

**venues**
`id uuid pk, slug text unique, name, timezone default 'Asia/Manila', open_hour int, close_hour int, slot_minutes int default 60, hold_minutes int default 30 check (hold_minutes between 15 and 60), payment_qr_path text, alert_email text, is_active bool, created_at`
- **[Added]** `logo_path text` (from the `venue-assets` bucket) and `booking_code_prefix text` (e.g. `'DC'`, used in booking codes).
- **[v2.1]** `close_hour` may be greater than 24 for venues open past midnight (e.g. 26 = 2:00 AM next day). The Court by Powerhouse Gym closes at 2:00 AM.

**venue_members**
`venue_id fk, user_id fk → auth.users, role text check in ('owner','staff'), pk (venue_id, user_id)`

**courts**
`id uuid pk, venue_id fk, name, is_active bool, sort_order int`

**price_rules**
`id, venue_id fk, court_id fk nullable (null = all courts), days_of_week int[], start_hour int, end_hour int, price_per_slot numeric(10,2)`
- **[Added]** A court-specific rule beats an all-courts rule. If no rule matches a slot, `create_booking` refuses it with a clear error instead of charging ₱0.
- **[v2.1]** `member_price_per_slot numeric(10,2) nullable`. Null means no member discount for that rule.

**bookings**
`id uuid pk, venue_id fk, court_id fk, code text unique (short, e.g. 'DC-7K2Q'), customer_name, customer_phone, customer_email nullable, amount numeric(10,2) (price snapshot at booking time), status text check (section 4 values), hold_expires_at timestamptz, reference_no text nullable, receipt_path text nullable, access_token_hash text, submitted_at, decided_at, decided_by uuid nullable, created_at`
- **[Added]** `reject_reason text nullable`. Required when rejecting.
- **[Added]** Unique `(venue_id, reference_no)` where status is not `rejected`, `expired` or `cancelled`, so the same receipt can't be reused.
- **[Added]** Validate `customer_phone` as a PH mobile number (`09XXXXXXXXX` or `+639XXXXXXXXX`), normalized to `+63` format.
- **[v2.1]** `is_member bool default false, member_id text nullable`. `member_id` is required when `is_member` is true.

**booking_slots**
`id, booking_id fk, venue_id fk, court_id fk, starts_at timestamptz, ends_at timestamptz, is_active bool default true`

Add indexes for the common lookups: bookings by `(venue_id, status)`, slots by `(court_id, starts_at)`.

## 6. Double-booking protection (required, enforced in the database)

- **[v2.1] Exclusion constraint** on `booking_slots`: no two rows with the same `court_id` and overlapping `tstzrange(starts_at, ends_at)` where `is_active` (`btree_gist`).
- When a booking becomes `rejected`, `expired` or `cancelled`, set its `booking_slots.is_active = false` in the same transaction.
- Never rely on the frontend to prevent double bookings.

## 7. Database functions (Postgres RPC, `security definer`, `search_path` set explicitly)

**create_booking(venue_slug, court_id, slot_starts timestamptz[], name, phone, email, is_member, member_id)** [v2.1: member args]
- First expires stale holds for that court.
- Validates: venue and court active, slots inside open hours, not in the past, aligned to `slot_minutes`.
- **[Added]** Validates slots are consecutive, max 4 slots per booking, and at most 2 active `held` bookings per phone number per venue.
- Calculates the amount from `price_rules` server-side (member price when `is_member` and the rule has one). Never trust a price from the client.
- Inserts the booking (status `held`, `hold_expires_at = now() + hold_minutes`) and its slots in one transaction.
- On overlap (exclusion violation), return a clear "slot taken" error.
- Returns booking id, code, amount, hold_expires_at, and a one-time access token (store only its hash).

**submit_receipt(booking_id, access_token, reference_no, receipt_path)**
- Checks the token hash, status = `held`, and that the hold hasn't expired.
- Sets status `awaiting_approval`, `submitted_at = now()`.
- **[Added]** Callable only by the `upload-receipt` Edge Function (service role). Checks that `receipt_path` starts with `{venue_id}/{booking_id}/`.

**get_availability(venue_slug, date)**
- Public. Returns only court_id + taken start times. No customer data.

**get_booking_status(booking_id, access_token) [Added]**
- Public with the token. Returns code, status, slots, amount, hold_expires_at, reject_reason.

**decide_booking(booking_id, decision 'approve' | 'reject', reason)**
- The caller must be a member of the booking's venue. Only from `awaiting_approval`. Reject frees the slots and requires a reason **[Added]**.

**cancel_booking(booking_id, reason) [Added]**
- Venue members only. Only from `approved`. Frees the slots.

**expire_holds()**
- Marks `held` bookings past `hold_expires_at` as `expired` and frees their slots. Scheduled every minute with pg_cron.

## 8. Row Level Security (enable on EVERY table)

- Anonymous users: no direct SELECT/INSERT/UPDATE on `bookings` or `booking_slots`. RPCs only.
- The public can read active venues, courts and price_rules (non-sensitive fields only; expose via a view if needed).
- Owners/staff: SELECT/UPDATE only rows where `venue_id` is in their `venue_members` rows.
- Helper function `is_venue_member(venue_id)` for reuse in policies.
- **[Added]** Status changes happen only through the RPCs. Members can't UPDATE `status` directly.

## 9. Storage

- Bucket `receipts` is **private**. Path: `{venue_id}/{booking_id}/{filename}`.
- Customer uploads go through an Edge Function that verifies the booking access token, checks the file type (images only) and size (max 5 MB), then uploads with the service role.
- Owners read receipts via signed URLs, only for their own venue.
- Bucket `venue-assets` holds logos and payment QR codes (public read). Only venue members can write to their own venue's folder **[Added]**.
- Compress images in the browser before upload.

## 10. Edge Functions

- **upload-receipt:** verify the token, validate the file, upload to `receipts`, then call `submit_receipt`. **[Added]** If `submit_receipt` fails, delete the uploaded file. Protected by Turnstile.
- **notify-owner:** emails `alert_email` when a booking moves to `awaiting_approval` (Resend). If the email fails, the booking still succeeds; log the error.

## 11. Frontend

Customer pages (no login):
- `/v/{slug}`: venue page with logo, courts, rates, hours, and a date picker showing open slots from `get_availability`
- Booking form: pick consecutive slots, enter name/phone/email (+ member checkbox and ID), Turnstile check → `create_booking`
- Payment page: venue QR code, exact amount, live countdown to `hold_expires_at`, reference number + receipt upload
- Status page (`/b/{code}?t={token}`): uses `get_booking_status`

Owner pages (Supabase Auth login):
- **To review:** `awaiting_approval` bookings with receipt image, reference number, member ID if any, the pending age, Approve / Reject (with reason)
- **Schedule:** day view per court
- **Settings:** hours, slot length, hold minutes, price rules, QR code and logo upload

Design: sleek, sporty, mobile first. Dark base (`#0B0B0C`), brand red `#FD010A`, court teal `#01C8E5` sparingly, gray `#ABB5B9`. Barlow Condensed ExtraBold Italic uppercase headlines, Inter body (16px+). Big touch targets (44px+). Motion animations respect reduce-motion. Each venue's logo appears on its pages.

## 12. Build order

1. Schema, indexes, constraints (migrations)
2. RLS policies + helper function + tenant separation tests
3. `create_booking`, `get_availability`, `expire_holds` + pg_cron
4. `submit_receipt` + `upload-receipt` Edge Function + storage policies
5. Owner auth + `decide_booking` + `cancel_booking`
6. `notify-owner` email
7. Seed data: 3 fake demo venues with courts and price rules
8. **[Added]** Customer pages
9. **[Added]** Owner pages
10. **[Added]** Deploy to Vercel, end-to-end test on a real phone

## 13. Required tests

1. Two customers booking the same court and hour at the same time: exactly one succeeds.
2. The owner of venue A cannot read, update or see receipts of venue B.
3. An anonymous user cannot read bookings or customer data directly.
4. A hold past its expiry is expired, and the slot becomes bookable again.
5. `submit_receipt` fails with a wrong token or after expiry.
6. The price is calculated server-side even if the client sends a different amount.
7. Approve/reject only works from `awaiting_approval`.
8. **[Added]** The same reference number can't be used twice at one venue.
9. **[Added]** A `receipt_path` outside the booking's own folder is refused.
10. **[Added]** One phone number can't hold more than 2 bookings at once.

## 14. Open questions (decide before the related step)

- **Stuck approvals:** `awaiting_approval` never expires. Show the age of each pending booking in the dashboard. Auto-reminders wait for a later tier.
- **One QR or several:** `venues.payment_qr_path` allows one QR code. Many venues accept GCash and Maya. Is one enough for Standard?
- **[v2.1] Site root:** decided 2026-11-29, see section 0 (one site per venue).
- **[v2.1] Turnstile gap: FIXED in step 8.** Was: `create_booking` is callable by anon straight from the API, so a bot can skip the website's Turnstile check and hold slots with random phone numbers. Recommended fix: a `create-booking` Edge Function verifies the Turnstile token, then calls `create_booking` with the service role, and `create_booking` is revoked from anon/authenticated. Until then, the 2-holds-per-phone limit is the only brake.
- **Later tiers:** PayMongo checkout, the AI receipt checker (next), SMS, reminders and reports.

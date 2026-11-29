# Milestone 1 Design: Landing Page Live on Vercel

## Intent
First visible piece of The Court booking site: a sleek, mobile-first landing page that sells the court and points players to "Book now". Portfolio project for an AI Engineer job hunt.

## Goals
- Hero with aerial court photo + logo, rates, hours, location, how it works, "Book now".
- Portfolio demo banner on every page, `noindex` everywhere.
- All unconfirmed venue facts in `src/config/venue.ts`, marked `// PLACEHOLDER`.
- Live on Vercel, looks right on a phone.

## Non-goals
- Real booking (Milestone 2). "Book now" goes to a "Booking opens soon" page.
- Database, auth, emails.

## Anti-goals
- Using the group/tournament photo (real people, a child). Not committed to the repo.
- Search engines indexing the site before owner approval.

## Approaches
Only one sensible way: the master prompt fixes the stack (Next.js App Router + TS, Tailwind, shadcn/ui, Vitest, Vercel). Static-only HTML was rejected because later milestones need Next.js server code anyway.

## Design
- Brand assets in `public/brand/` generated from the uploaded logo (1024, 512 PNG; 192, 32 favicons) and court photo.
- Colors as Tailwind theme tokens: bg #0B0B0C, card #16171A, red #FD010A, teal #01C8E5, gray #ABB5B9.
- Fonts via next/font: Barlow Condensed 800 italic (headings, uppercase), Inter (body, 16px+).
- Sections: banner, header, hero, rates, hours, how it works, owner message, location, footer.
- Pricing helper `getHourlyRate(hour)` in config-adjacent code, unit tested.
- Deploy: GitHub repo connected to Vercel (approved by user 2026-11-29, after screenshots check).

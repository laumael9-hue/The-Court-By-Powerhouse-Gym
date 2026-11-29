# Milestone 1: Landing Page Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mobile-first landing page for The Court, live on Vercel, bannered and noindexed.

**Architecture:** Next.js App Router static page built from small section components that read all venue facts from `src/config/venue.ts`. Pricing logic lives in `src/lib/pricing.ts` and is unit tested.

**Tech Stack:** Next.js (latest), TypeScript, Tailwind CSS v4, shadcn/ui, Vitest, next/font (Barlow Condensed, Inter), Vercel.

**Spec:** `docs/superpowers/specs/2026-11-29-milestone-1-landing-design.md` and `CLAUDE.md`

## Global Constraints
- Banner text exactly: "Portfolio demo. Not the official Powerhouse Gym booking site."
- `robots: { index: false, follow: false }` on root layout metadata.
- Colors: bg #0B0B0C, card #16171A, red #FD010A, teal #01C8E5, gray #ABB5B9, white #FFFFFF.
- Headings Barlow Condensed 800 italic uppercase; body Inter, min 16px.
- Placeholders: 6:00 AM to 12:00 MN daily; ₱400/hr; ₱500/hr from 6 PM. Each marked `// PLACEHOLDER`.
- Owner message exactly: "No more 'available pa ba?' messages at 11 PM."
- Never commit the group/tournament photo. Never commit `.env*`.
- Time zone `Asia/Manila`.

## Review Focus
- Phone width 375px: no horizontal scroll, tap targets ≥ 44px. (Task 3: Playwright check)
- Hour 18 (6 PM) exactly is the night rate; hour 17 is day. (Task 1 test)
- Closing "12:00 MN" displays as midnight, not "0:00". (Task 1 test of `formatHour`)
- Every route, including /book, shows the banner and is noindexed. (Task 3 check)
- Photo loads fast on mobile (next/image with priority + sizes). (Task 2)

---

### Task 1: Scaffold + venue config + pricing
**Files:** create project via create-next-app; `CLAUDE.md`; `src/config/venue.ts`; `src/lib/pricing.ts`; `src/lib/pricing.test.ts`; `vitest.config.ts`
**Produces:** `venue` object `{ name, address, mapsUrl, facebookUrl, phone, openHour: 6, closeHour: 24, dayRate: 400, nightRate: 500, nightStartHour: 18, timeZone: "Asia/Manila" }`; `getHourlyRate(hour: number): number`; `formatHour(hour: number): string` ("6:00 AM", "6:00 PM", "12:00 MN").
- [ ] Test: `getHourlyRate(17) === 400`, `getHourlyRate(18) === 500`, `getHourlyRate(6) === 400`, `getHourlyRate(23) === 500`; `formatHour(6) === "6:00 AM"`, `formatHour(18) === "6:00 PM"`, `formatHour(24) === "12:00 MN"`, `formatHour(12) === "12:00 NN"`.
- [ ] Run `npx vitest run`, expect FAIL, implement, expect PASS. Commit.

### Task 2: Brand + landing sections
**Files:** `public/brand/*` (logo 1024/512 PNG, favicon 192/32, court.jpg); `src/app/layout.tsx` (fonts, metadata, banner); `src/app/globals.css` (tokens); `src/components/landing/{DemoBanner,Header,Hero,Rates,Hours,HowItWorks,OwnerMessage,Location,Footer,PickleballIcon}.tsx`; `src/app/page.tsx`; `src/app/book/page.tsx` ("Booking opens soon").
- [ ] Build sections per spec layout; all facts from `venue`, rates via `formatHour`.
- [ ] `npm run build` passes, `npm run lint` clean. Commit.

### Task 3: Verify on phone + deploy
- [ ] Playwright at 375x812 and 1280x800: screenshot `/` and `/book`; assert banner text present, `meta[name=robots]` contains `noindex`, `scrollWidth <= innerWidth`.
- [ ] Show screenshots to user. Push branch. Create Vercel project from GitHub repo, deploy, confirm URL returns 200 with banner. Commit.

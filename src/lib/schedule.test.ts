import { describe, expect, it } from "vitest";
import {
  businessDate, businessDaySlots, nextDates, priceFor, toggleSelection, utcOffsetMinutes,
  type PriceRule, type VenueClock,
} from "@/lib/schedule";

// The Court: 6 AM to 2 AM, 1-hour slots, Manila (UTC+8)
const COURT: VenueClock = { timezone: "Asia/Manila", open_hour: 6, close_hour: 26, slot_minutes: 60 };
const RULES: PriceRule[] = [
  { court_id: null, days_of_week: [0, 1, 2, 3, 4, 5, 6], start_hour: 6, end_hour: 18, price_per_slot: 300, member_price_per_slot: 250, created_at: "2026-01-01" },
  { court_id: null, days_of_week: [0, 1, 2, 3, 4, 5, 6], start_hour: 18, end_hour: 26, price_per_slot: 350, member_price_per_slot: 250, created_at: "2026-01-01" },
];

describe("utcOffsetMinutes", () => {
  it("Manila is UTC+8 (480 minutes)", () => {
    expect(utcOffsetMinutes("Asia/Manila", new Date("2030-01-07T00:00:00Z"))).toBe(480);
  });
});

describe("businessDaySlots", () => {
  const slots = businessDaySlots("2030-01-07", COURT);
  it("6 AM to 2 AM gives 20 one-hour slots", () => {
    expect(slots).toHaveLength(20);
  });
  it("first slot is 6:00 AM Manila", () => {
    expect(slots[0].start).toBe(new Date("2030-01-07T06:00:00+08:00").toISOString());
    expect(slots[0].label).toBe("6:00 AM");
  });
  it("last slot is 1:00 AM the next calendar day, ending at 2 AM", () => {
    const last = slots[19];
    expect(last.start).toBe(new Date("2030-01-08T01:00:00+08:00").toISOString());
    expect(last.end).toBe(new Date("2030-01-08T02:00:00+08:00").toISOString());
    expect(last.label).toBe("1:00 AM");
    expect(last.minute).toBe(25 * 60);
  });
  it("supports 30-minute slots", () => {
    const half = businessDaySlots("2030-01-07", { ...COURT, open_hour: 8, close_hour: 10, slot_minutes: 30 });
    expect(half.map((s) => s.label)).toEqual(["8:00 AM", "8:30 AM", "9:00 AM", "9:30 AM"]);
  });
});

describe("businessDate (which day the calendar opens on)", () => {
  it("in the afternoon: today", () => {
    expect(businessDate(new Date("2030-01-07T15:00:00+08:00"), COURT)).toBe("2030-01-07");
  });
  it("at 1:30 AM Tuesday the court is still open on Monday's schedule", () => {
    expect(businessDate(new Date("2030-01-08T01:30:00+08:00"), COURT)).toBe("2030-01-07");
  });
  it("at 3 AM Tuesday (closed, before opening): Tuesday", () => {
    expect(businessDate(new Date("2030-01-08T03:00:00+08:00"), COURT)).toBe("2030-01-08");
  });
});

describe("nextDates", () => {
  it("lists consecutive days across a month end", () => {
    expect(nextDates("2030-01-30", 4)).toEqual(["2030-01-30", "2030-01-31", "2030-02-01", "2030-02-02"]);
  });
});

describe("priceFor (preview only; the server decides the real price)", () => {
  const day = "2030-01-07"; // Monday
  it("day, night and after-midnight prices", () => {
    expect(priceFor(day, 10 * 60, COURT, RULES, "court-1", false)).toBe(300);
    expect(priceFor(day, 18 * 60, COURT, RULES, "court-1", false)).toBe(350);
    expect(priceFor(day, 25 * 60, COURT, RULES, "court-1", false)).toBe(350);
  });
  it("member price", () => {
    expect(priceFor(day, 20 * 60, COURT, RULES, "court-1", true)).toBe(250);
  });
  it("a court-specific rule beats the all-courts rule", () => {
    const special: PriceRule = { ...RULES[0], court_id: "court-2", price_per_slot: 280, member_price_per_slot: null };
    expect(priceFor(day, 10 * 60, COURT, [...RULES, special], "court-2", false)).toBe(280);
    expect(priceFor(day, 10 * 60, COURT, [...RULES, special], "court-2", true)).toBe(280); // no member price on that rule
  });
  it("no matching rule: null (can't be booked)", () => {
    expect(priceFor(day, 10 * 60, COURT, [], "court-1", false)).toBeNull();
  });
});

describe("toggleSelection (back-to-back hours, max 4)", () => {
  const s = businessDaySlots("2030-01-07", COURT).map((x) => x.start);
  it("tap one slot", () => expect(toggleSelection([], s[5], 60)).toEqual([s[5]]));
  it("tap the next one: extends", () => expect(toggleSelection([s[5]], s[6], 60)).toEqual([s[5], s[6]]));
  it("tap the one before: extends backwards", () => expect(toggleSelection([s[5], s[6]], s[4], 60)).toEqual([s[4], s[5], s[6]]));
  it("tap far away: starts over", () => expect(toggleSelection([s[5], s[6]], s[10], 60)).toEqual([s[10]]));
  it("tap an end: removes it", () => expect(toggleSelection([s[4], s[5], s[6]], s[6], 60)).toEqual([s[4], s[5]]));
  it("tap the middle: starts over from there", () => expect(toggleSelection([s[4], s[5], s[6]], s[5], 60)).toEqual([s[5]]));
  it("a 5th hour is not added", () => expect(toggleSelection([s[1], s[2], s[3], s[4]], s[5], 60)).toEqual([s[1], s[2], s[3], s[4]]));
});

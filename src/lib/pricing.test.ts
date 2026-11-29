import { describe, it, expect } from "vitest";
import { getHourlyRate, formatHour } from "@/lib/pricing";
import { venue } from "@/config/venue";

describe("getHourlyRate", () => {
  it("charges the day rate before 6 PM", () => {
    expect(getHourlyRate(6)).toBe(300);
    expect(getHourlyRate(17)).toBe(300); // 5 PM slot is still day rate
  });

  it("charges the night rate from 6 PM on", () => {
    expect(getHourlyRate(18)).toBe(350); // 6 PM exactly flips to night
    expect(getHourlyRate(23)).toBe(350);
  });

  it("keeps the night rate after midnight until closing at 2 AM", () => {
    expect(getHourlyRate(0)).toBe(350); // 12 MN slot
    expect(getHourlyRate(1)).toBe(350); // 1 AM slot, last of the night
    expect(getHourlyRate(24)).toBe(350); // same hours written as 24/25
    expect(getHourlyRate(25)).toBe(350);
  });

  it("has a flat gym member rate", () => {
    expect(venue.memberRate).toBe(250);
  });
});

describe("formatHour", () => {
  it("formats morning and evening hours", () => {
    expect(formatHour(6)).toBe("6:00 AM");
    expect(formatHour(18)).toBe("6:00 PM");
  });

  it("uses Filipino noon/midnight labels", () => {
    expect(formatHour(12)).toBe("12:00 NN");
    expect(formatHour(24)).toBe("12:00 MN");
    expect(formatHour(0)).toBe("12:00 MN");
  });

  it("shows the 2 AM closing time", () => {
    expect(formatHour(venue.closeHour)).toBe("2:00 AM");
  });
});

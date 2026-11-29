import { describe, it, expect } from "vitest";
import { getHourlyRate, formatHour } from "@/lib/pricing";

describe("getHourlyRate", () => {
  it("charges the day rate before 6 PM", () => {
    expect(getHourlyRate(6)).toBe(400);
    expect(getHourlyRate(17)).toBe(400); // 5 PM slot is still day rate
  });

  it("charges the night rate from 6 PM on", () => {
    expect(getHourlyRate(18)).toBe(500); // 6 PM exactly flips to night
    expect(getHourlyRate(23)).toBe(500);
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
});

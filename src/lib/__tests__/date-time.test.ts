import { describe, expect, it } from "vitest";
import { dateFromFirestoreTimestamp, formatCompactTime, formatDateWithCompactTime } from "@/lib/date-time";

describe("date-time formatting", () => {
  it("formats time with compact lowercase am/pm", () => {
    expect(formatCompactTime(new Date(2026, 4, 17, 0, 5))).toBe("12:05am");
    expect(formatCompactTime(new Date(2026, 4, 17, 6, 37))).toBe("6:37am");
    expect(formatCompactTime(new Date(2026, 4, 17, 12, 0))).toBe("12:00pm");
    expect(formatCompactTime(new Date(2026, 4, 17, 18, 37))).toBe("6:37pm");
  });

  it("formats date and compact time together", () => {
    expect(formatDateWithCompactTime(new Date(2026, 4, 17, 6, 37))).toBe("17 May 2026, 6:37am");
  });

  it("converts Firestore-style timestamps", () => {
    expect(dateFromFirestoreTimestamp({ seconds: 1_800_000_000 })?.getTime()).toBe(1_800_000_000_000);
    expect(dateFromFirestoreTimestamp(null)).toBeNull();
    expect(dateFromFirestoreTimestamp({ seconds: "1800000000" })).toBeNull();
    expect(dateFromFirestoreTimestamp({ nanoseconds: 123 })).toBeNull();
  });
});

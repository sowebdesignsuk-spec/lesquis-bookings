import { describe, expect, it } from "vitest";
import { effectiveStatus, holdExpiry, usesCapacity } from "./status";

const now = new Date("2027-03-01T12:00:00Z");
const later = new Date("2027-03-02T12:00:00Z");
const earlier = new Date("2027-02-28T12:00:00Z");

describe("hold handling", () => {
  it("a 48-hour hold ends 48 hours after creation", () => {
    expect(holdExpiry(now).toISOString()).toBe("2027-03-03T12:00:00.000Z");
  });

  it("a provisional booking inside its hold uses places", () => {
    expect(usesCapacity({ status: "provisional", holdExpiresAt: later }, now)).toBe(true);
  });

  it("an elapsed hold releases places even before any job marks it expired", () => {
    expect(usesCapacity({ status: "provisional", holdExpiresAt: earlier }, now)).toBe(false);
    expect(effectiveStatus({ status: "provisional", holdExpiresAt: earlier }, now)).toBe("expired");
  });

  it("a provisional booking with no deadline keeps its places until staff review", () => {
    expect(usesCapacity({ status: "provisional", holdExpiresAt: null }, now)).toBe(true);
  });

  it("confirmed and paid bookings always use places; cancelled and expired never do", () => {
    for (const status of ["confirmed", "paid_in_full", "completed"] as const)
      expect(usesCapacity({ status, holdExpiresAt: earlier }, now)).toBe(true);
    for (const status of ["cancelled", "expired"] as const)
      expect(usesCapacity({ status, holdExpiresAt: later }, now)).toBe(false);
  });
});

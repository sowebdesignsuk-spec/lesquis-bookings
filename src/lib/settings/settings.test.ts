import { describe, expect, it } from "vitest";
import { linkDelivery } from "@/lib/auth/delivery";
import { hashToken, normaliseEmail, parseAdminEmails } from "@/lib/auth/tokens";
import { buildSeasonWeeks, penceToPounds, poundsToPence } from "./season-setup";

describe("season setup", () => {
  it("creates one week per Saturday with the package for that month", () => {
    const weeks = buildSeasonWeeks("2027-05-22", "2027-06-12");
    expect(weeks.map((w) => [w.arrivalDate, w.packageType, w.open])).toEqual([
      ["2027-05-22", "full_package", true],
      ["2027-05-29", "full_package", true],
      ["2027-06-05", "self_drive", true],
      ["2027-06-12", "self_drive", true],
    ]);
  });

  it("creates weeks outside April–October closed, for staff to decide", () => {
    const [w] = buildSeasonWeeks("2027-03-27", "2027-03-27");
    expect(w.open).toBe(false);
    expect(w.notes).toMatch(/choose a package/);
  });

  it("rejects non-Saturdays and reversed ranges", () => {
    expect(() => buildSeasonWeeks("2027-04-04", "2027-10-30")).toThrow(/Saturday/);
    expect(() => buildSeasonWeeks("2027-10-30", "2027-04-03")).toThrow(/after/);
  });
});

describe("money input", () => {
  it("converts pounds to pence exactly", () => {
    expect(poundsToPence("945")).toBe(94_500);
    expect(poundsToPence("£1,234.5")).toBe(123_450);
    expect(poundsToPence("0.07")).toBe(7);
  });
  it("rejects invalid amounts", () => {
    expect(poundsToPence("abc")).toBeNull();
    expect(poundsToPence("1.234")).toBeNull();
    expect(poundsToPence("-5")).toBeNull();
    expect(poundsToPence("")).toBeNull();
  });
  it("formats pence for form fields", () => {
    expect(penceToPounds(94_500)).toBe("945");
    expect(penceToPounds(123_450)).toBe("1234.50");
    expect(penceToPounds(null)).toBe("");
  });
});

describe("sign-in helpers", () => {
  it("normalises emails and parses the admin list", () => {
    expect(normaliseEmail("  Tom@Example.COM ")).toBe("tom@example.com");
    expect(parseAdminEmails("A@x.com, b@y.com;c@z.com  nope")).toEqual(["a@x.com", "b@y.com", "c@z.com"]);
    expect(parseAdminEmails(undefined)).toEqual([]);
  });

  it("stores only a hash of tokens", () => {
    expect(hashToken("abc")).toHaveLength(64);
    expect(hashToken("abc")).not.toContain("abc");
  });

  it("never shows sign-in links on screen in production", () => {
    expect(linkDelivery({ VERCEL_ENV: "production", NODE_ENV: "production" })).toBe("unavailable");
    expect(linkDelivery({ VERCEL_ENV: "preview", NODE_ENV: "production" })).toBe("screen");
    expect(linkDelivery({ NODE_ENV: "development" })).toBe("screen");
    expect(linkDelivery({ RESEND_API_KEY: "re_x", VERCEL_ENV: "production" })).toBe("email");
  });
});

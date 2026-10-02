import { describe, expect, it } from "vitest";
import { manifestCsv } from "./manifest";

const booking = (id: string, reference: string) =>
  ({
    id,
    reference,
    arrivalDate: "2027-05-15",
    bookingType: "draw",
    packageType: "full_package",
  }) as never;
const customer = { firstName: "Sam", lastName: "Lead", email: "sam@example.com", phone: "07700 900000" } as never;
const pax = (bookingId: string, fullName: string | null, role: "angler" | "non_angler", isLead = false) =>
  ({ bookingId, fullName, role, isLead }) as never;

describe("manifest CSV", () => {
  it("lists every passenger on active bookings, with TBC for missing names", () => {
    const csv = manifestCsv(
      [
        { booking: booking("a", "LQ27-AAAA"), customer, status: "confirmed" },
        { booking: booking("b", "LQ27-BBBB"), customer, status: "cancelled" },
      ],
      [pax("a", "Sam Lead", "angler", true), pax("a", null, "angler"), pax("a", "Pat", "non_angler"), pax("b", "Gone", "angler")],
    );
    const lines = csv.trim().split("\r\n");
    expect(lines).toHaveLength(4); // header + 3 passengers; cancelled booking excluded
    expect(lines[1]).toContain('"Sam Lead","Angler","Yes"');
    expect(lines[2]).toContain('"TBC","Angler",""');
    expect(lines[3]).toContain('"Pat","Non-angler"');
    expect(csv).not.toContain("Gone");
  });

  it("neutralises spreadsheet formulas and escapes quotes", () => {
    const csv = manifestCsv(
      [{ booking: booking("a", "LQ27-AAAA"), customer, status: "provisional" }],
      [pax("a", '=HYPERLINK("x")', "angler", true)],
    );
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
  });
});

import { schema } from "@/db";

type Passenger = typeof schema.passengers.$inferSelect;
type Booking = typeof schema.bookings.$inferSelect;
type Customer = typeof schema.customers.$inferSelect;

const csvCell = (v: string | number | null | undefined) => {
  const s = v === null || v === undefined ? "" : String(v);
  // Guard against spreadsheet formula injection and quote everything safely.
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
};

export const MANIFEST_HEADERS = [
  "Arrival",
  "Reference",
  "Booking type",
  "Package",
  "Status",
  "Passenger",
  "Role",
  "Lead",
  "Lead contact",
  "Lead email",
  "Lead phone",
  "Draw no.",
  "Swim",
];

export function manifestCsv(
  rows: Array<{ booking: Booking; customer: Customer; status: string }>,
  passengers: Passenger[],
  swims: Map<string, { drawPosition: number | null; swim: string | null }> = new Map(),
): string {
  const lines = [MANIFEST_HEADERS.map(csvCell).join(",")];
  for (const r of rows) {
    if (r.status === "cancelled" || r.status === "expired") continue;
    for (const p of passengers.filter((x) => x.bookingId === r.booking.id)) {
      lines.push(
        [
          r.booking.arrivalDate,
          r.booking.reference,
          r.booking.bookingType,
          r.booking.packageType,
          r.status,
          p.fullName ?? "TBC",
          p.role === "angler" ? "Angler" : "Non-angler",
          p.isLead ? "Yes" : "",
          `${r.customer.firstName} ${r.customer.lastName}`,
          r.customer.email,
          r.customer.phone,
          swims.get(p.id)?.drawPosition ?? "",
          swims.get(p.id)?.swim ?? "",
        ]
          .map(csvCell)
          .join(","),
      );
    }
  }
  return lines.join("\r\n") + "\r\n";
}

import Link from "@/components/link";
import { db } from "@/db";
import { BOOKING_TYPE_LABELS, dateLong, STATUS_LABELS } from "@/lib/format";
import { customerBookings } from "@/lib/portal/service";
import { requireCustomer } from "@/lib/portal/session";
import { PACKAGE_LABELS } from "@/lib/pricing/season";
import { BookingStatusBadge } from "@/components/badges";
import { Card } from "@/components/ui";

export default async function PortalHome() {
  const customer = await requireCustomer();
  const bookings = await customerBookings(db(), customer.id);
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });
  const upcoming = bookings.filter((b) => b.arrivalDate >= today && b.effective !== "cancelled");
  const other = bookings.filter((b) => !upcoming.includes(b));

  return (
    <>
      <h1 className="text-3xl">Hello, {customer.firstName}</h1>
      <p className="mt-1 text-muted">Your Les Quis fishing holidays.</p>

      <div className="mt-6 space-y-3">
        {upcoming.length === 0 && (
          <Card>
            <p className="text-sm">You don&apos;t have an upcoming trip booked.</p>
          </Card>
        )}
        {upcoming.map((b) => (
          <Link key={b.id} href={`/my/bookings/${b.id}`} className="block">
            <Card className="transition hover:border-brand">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-sm text-muted">Booking {b.reference}</p>
                  <h2 className="text-xl text-brand">{dateLong(b.arrivalDate)}</h2>
                  <p className="text-sm">
                    {PACKAGE_LABELS[b.packageType]} · {BOOKING_TYPE_LABELS[b.bookingType]}
                  </p>
                </div>
                <BookingStatusBadge status={b.effective} />
              </div>
            </Card>
          </Link>
        ))}
      </div>

      {other.length > 0 && (
        <>
          <h2 className="mt-10 text-lg">Past and cancelled</h2>
          <ul className="mt-2 space-y-1 text-sm">
            {other.map((b) => (
              <li key={b.id}>
                <Link href={`/my/bookings/${b.id}`} className="text-brand underline">
                  {b.reference}
                </Link>{" "}
                · {dateLong(b.arrivalDate)} · {STATUS_LABELS[b.effective]}
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

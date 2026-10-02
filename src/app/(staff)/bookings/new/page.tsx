import Link from "@/components/link";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/auth/session";
import { createBookingAction } from "@/lib/bookings/actions";
import { BOOKING_TYPE_LABELS, dateLong } from "@/lib/format";
import { PACKAGE_LABELS } from "@/lib/pricing/season";
import { staffWeekCheck } from "@/lib/queries";
import { upcomingWeeks } from "@/lib/weeks";
import { ActionForm } from "@/components/action-form";
import { PartyEditor } from "@/components/party-editor";
import { Card, Input, Label, PageHeader, Select } from "@/components/ui";

/**
 * Add a booking directly (phone or walk-in), without an enquiry first.
 * Opened from the week board with ?week=YYYY-MM-DD to pre-select the Saturday.
 */
export default async function NewBookingPage({ searchParams }: PageProps<"/bookings/new">) {
  await requireUser(["admin", "staff"]);
  const { week, customer: customerId } = await searchParams;
  const [cust] =
    typeof customerId === "string" && /^[0-9a-f-]{36}$/.test(customerId)
      ? await db().select().from(schema.customers).where(eq(schema.customers.id, customerId))
      : [];
  const weeks = await upcomingWeeks();
  const selected = typeof week === "string" && weeks.some((w) => w.arrivalDate === week) ? week : "";
  const check = selected ? await staffWeekCheck(selected, 1) : null;

  return (
    <>
      <PageHeader
        title="New booking"
        intro={
          <>
            {selected ? (
              <Link href={`/weeks/${selected}`} className="text-brand underline">
                Back to {dateLong(selected)}
              </Link>
            ) : (
              <Link href="/weeks" className="text-brand underline">Week board</Link>
            )}{" "}
            · For phone or walk-in bookings. It&apos;s created as provisional with the usual hold, and availability is checked when
            you save.
          </>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[1fr_300px]">
        <Card>
          <ActionForm action={createBookingAction} submitLabel="Create provisional booking">
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block">
                <Label>Arrival Saturday</Label>
                <Select name="arrivalDate" defaultValue={selected} required>
                  <option value="" disabled>
                    Choose a week
                  </option>
                  {weeks.map((w) => (
                    <option key={w.arrivalDate} value={w.arrivalDate}>
                      {dateLong(w.arrivalDate)} — {PACKAGE_LABELS[w.packageType]}
                    </option>
                  ))}
                </Select>
              </label>
              <label className="block">
                <Label>Booking type</Label>
                <Select name="bookingType" defaultValue="draw">
                  {Object.entries(BOOKING_TYPE_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </Select>
              </label>
              <label className="block">
                <Label>Lead contact first name</Label>
                <Input name="firstName" defaultValue={cust?.firstName} required autoComplete="off" />
              </label>
              <label className="block">
                <Label>Last name</Label>
                <Input name="lastName" defaultValue={cust?.lastName} required autoComplete="off" />
              </label>
              <label className="block">
                <Label>Email</Label>
                <Input name="email" type="email" defaultValue={cust?.email} required autoComplete="off" />
              </label>
              <label className="block">
                <Label hint="optional">Phone</Label>
                <Input name="phone" type="tel" defaultValue={cust?.phone ?? undefined} autoComplete="off" />
              </label>
            </div>
            <PartyEditor initialAnglers={[cust ? `${cust.firstName} ${cust.lastName}` : null]} initialNonAnglers={[]} />
            <details className="rounded-xl bg-canvas p-3 text-sm">
              <summary className="cursor-pointer font-semibold">Price adjustment (optional)</summary>
              <div className="mt-3 grid gap-3 sm:grid-cols-[140px_1fr]">
                <label className="block">
                  <Label hint="£, e.g. -50">Amount</Label>
                  <Input name="adjustment" placeholder="0" />
                </label>
                <label className="block">
                  <Label>Reason</Label>
                  <Input name="adjustmentReason" placeholder="e.g. returning group discount" />
                </label>
              </div>
            </details>
          </ActionForm>
        </Card>

        <Card className="h-fit">
          <h2 className="text-base">Space this week</h2>
          {check?.left ? (
            <dl className="mt-3 space-y-2 text-sm">
              <div className="flex justify-between">
                <dt className="text-muted">Draw places left</dt>
                <dd className="font-bold">
                  {check.left.draw} / {check.left.drawCapacity}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted">Bay places left</dt>
                <dd className="font-bold">
                  {check.left.bay} / {check.settings?.bay}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted">Elf swims left</dt>
                <dd className="font-bold">
                  {check.left.elf} / {check.settings?.elfSwims}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted">Elf exclusive</dt>
                <dd className="font-bold">{check.left.elfExclusiveAvailable ? "Available" : "Taken"}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted">Bay exclusive</dt>
                <dd className="font-bold">{check.left.bayExclusiveAvailable ? "Available" : "Taken"}</dd>
              </div>
            </dl>
          ) : (
            <p className="mt-2 text-sm text-muted">Choose a week from the week board to see what&apos;s left before you start.</p>
          )}
        </Card>
      </div>
    </>
  );
}

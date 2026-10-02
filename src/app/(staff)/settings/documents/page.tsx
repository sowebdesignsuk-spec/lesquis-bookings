import { desc, inArray } from "drizzle-orm";
import Link from "@/components/link";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/auth/session";
import { saveBusinessDetailsAction } from "@/lib/documents/actions";
import { getBusinessDetails } from "@/lib/documents/settings";
import { ActionForm } from "@/components/action-form";
import { Card, Input, Label, PageHeader } from "@/components/ui";

const area =
  "w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand/20";

export default async function DocumentSettingsPage() {
  await requireUser(["admin"]);
  const b = await getBusinessDetails(db());
  const [sample] = await db()
    .select({ id: schema.bookings.id, reference: schema.bookings.reference })
    .from(schema.bookings)
    .where(inArray(schema.bookings.status, ["confirmed", "paid_in_full", "provisional", "completed"]))
    .orderBy(desc(schema.bookings.createdAt))
    .limit(1);
  return (
    <>
      <PageHeader
        title="Documents"
        intro={
          <>
            <Link href="/settings" className="text-brand underline">Settings</Link> / Documents
          </>
        }
      />
      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <Card>
          <ActionForm action={saveBusinessDetailsAction} submitLabel="Save business details">
            <p className="text-sm text-muted">Printed on booking confirmation and invoice PDFs.</p>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block sm:col-span-2">
                <Label>Business name</Label>
                <Input name="name" defaultValue={b.name} required />
              </label>
              <label className="block sm:col-span-2">
                <Label hint="one line per line of the address">Address</Label>
                <textarea name="address" rows={4} defaultValue={b.address ?? ""} className={area} />
              </label>
              <label className="block">
                <Label>Phone</Label>
                <Input name="phone" defaultValue={b.phone ?? ""} />
              </label>
              <label className="block">
                <Label>Email</Label>
                <Input name="email" type="email" defaultValue={b.email ?? ""} />
              </label>
              <label className="block">
                <Label>Website</Label>
                <Input name="website" defaultValue={b.website ?? ""} />
              </label>
              <label className="block">
                <Label hint="optional">VAT number</Label>
                <Input name="vatNumber" defaultValue={b.vatNumber ?? ""} />
              </label>
              <label className="block">
                <Label hint="optional">Company number</Label>
                <Input name="companyNumber" defaultValue={b.companyNumber ?? ""} />
              </label>
              <label className="block sm:col-span-2">
                <Label hint="optional — e.g. your cancellation terms">Small print</Label>
                <textarea name="terms" rows={5} defaultValue={b.terms ?? ""} className={area} />
              </label>
            </div>
          </ActionForm>
        </Card>
        <Card className="h-fit">
          <h2 className="text-base">Preview</h2>
          {sample ? (
            <ul className="mt-2 space-y-1 text-sm">
              <li>
                <a href={`/bookings/${sample.id}/confirmation.pdf?view`} target="_blank" rel="noopener" className="font-semibold text-brand underline">
                  Booking confirmation · {sample.reference}
                </a>
              </li>
              <li>
                <a href={`/bookings/${sample.id}/invoice.pdf?view`} target="_blank" rel="noopener" className="font-semibold text-brand underline">
                  Invoice · {sample.reference}
                </a>
              </li>
            </ul>
          ) : (
            <p className="mt-1 text-sm text-muted">Create a booking to preview the PDFs.</p>
          )}
          <p className="mt-3 text-xs text-muted">
            Customers can download both from their online booking, and the confirmation is attached to the &ldquo;Email booking details&rdquo; email.
          </p>
        </Card>
      </div>
    </>
  );
}

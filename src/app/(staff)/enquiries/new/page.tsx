import Link from "@/components/link";
import { requireUser } from "@/lib/auth/session";
import { createEnquiryAction } from "@/lib/enquiries/actions";
import { dateLong, LAKE_PREFERENCE_LABELS } from "@/lib/format";
import { PACKAGE_LABELS } from "@/lib/pricing/season";
import { upcomingWeeks } from "@/lib/weeks";
import { ActionForm } from "@/components/action-form";
import { Card, Input, Label, PageHeader, Select } from "@/components/ui";

export default async function NewEnquiryPage() {
  await requireUser(["admin", "staff"]);
  const weeks = await upcomingWeeks();
  return (
    <>
      <PageHeader
        title="New enquiry"
        intro={
          <>
            <Link href="/enquiries" className="text-brand underline">Enquiries</Link> / New — for phone and email enquiries.
            Website enquiries arrive automatically once the widget is live.
          </>
        }
      />
      <Card className="max-w-3xl">
        <ActionForm action={createEnquiryAction} submitLabel="Save enquiry">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block">
              <Label>First name</Label>
              <Input name="firstName" required />
            </label>
            <label className="block">
              <Label>Last name</Label>
              <Input name="lastName" required />
            </label>
            <label className="block">
              <Label>Email</Label>
              <Input name="email" type="email" required />
            </label>
            <label className="block">
              <Label hint="optional">Phone</Label>
              <Input name="phone" type="tel" />
            </label>
            <label className="block">
              <Label>Arrival Saturday</Label>
              <Select name="arrivalDate" defaultValue="">
                <option value="">Not decided yet</option>
                {weeks.map((w) => (
                  <option key={w.arrivalDate} value={w.arrivalDate}>
                    {dateLong(w.arrivalDate)} — {PACKAGE_LABELS[w.packageType]}
                  </option>
                ))}
              </Select>
            </label>
            <label className="block">
              <Label>Lake preference</Label>
              <Select name="lakePreference" defaultValue="draw">
                {Object.entries(LAKE_PREFERENCE_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </Select>
            </label>
            <label className="block">
              <Label>Anglers</Label>
              <Input name="anglers" type="number" min={1} max={30} defaultValue={1} required />
            </label>
            <label className="block">
              <Label>Non-anglers</Label>
              <Input name="nonAnglers" type="number" min={0} max={20} defaultValue={0} required />
            </label>
            <label className="block">
              <Label>How did they get in touch?</Label>
              <Select name="source" defaultValue="phone">
                <option value="phone">Phone</option>
                <option value="email">Email</option>
                <option value="staff">Other / in person</option>
              </Select>
            </label>
          </div>
          <label className="block">
            <Label hint="optional">Notes from the conversation</Label>
            <textarea
              name="message"
              rows={4}
              className="w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
            />
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="assignToMe" defaultChecked className="accent-[var(--lq-blue)]" />
            Assign to me
          </label>
        </ActionForm>
      </Card>
    </>
  );
}

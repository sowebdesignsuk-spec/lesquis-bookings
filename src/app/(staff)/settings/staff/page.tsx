import Link from "@/components/link";
import { asc, ne } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser, ROLE_LABELS } from "@/lib/auth/session";
import { addStaff, updateStaff } from "@/lib/settings/actions";
import { ActionForm } from "@/components/action-form";
import { Card, Input, Label, PageHeader, Select } from "@/components/ui";

const ROLE_HELP = {
  admin: "Everything, including settings, prices, refunds and staff.",
  staff: "Enquiries, bookings, payment links and emails. No settings or refunds.",
  bailiff: "Read-only weekly manifests, suitable for on-site use on a phone.",
};

function RoleOptions() {
  return (
    <>
      <option value="staff">{ROLE_LABELS.staff}</option>
      <option value="admin">{ROLE_LABELS.admin}</option>
      <option value="bailiff">{ROLE_LABELS.bailiff}</option>
    </>
  );
}

export default async function StaffPage() {
  const me = await requireUser(["admin"]);
  const staff = await db()
    .select()
    .from(schema.users)
    .where(ne(schema.users.role, "customer"))
    .orderBy(asc(schema.users.email));

  return (
    <>
      <PageHeader
        title="Staff"
        intro={
          <>
            <Link href="/settings" className="text-brand underline">Settings</Link> / Staff
          </>
        }
      />
      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <Card>
          <h2 className="text-lg">People with access</h2>
          <div className="mt-3 divide-y divide-line">
            {staff.map((u) => (
              <div key={u.id} className="grid gap-2 py-3 md:grid-cols-[1fr_auto] md:items-center">
                <div>
                  <p className="font-semibold">
                    {u.name || u.email} {u.id === me.id && <span className="text-xs font-normal text-muted">(you)</span>}
                  </p>
                  <p className="text-xs text-muted">
                    {u.email} · {u.lastSignInAt ? `last signed in ${u.lastSignInAt.toLocaleDateString("en-GB")}` : "not signed in yet"}
                  </p>
                </div>
                <ActionForm action={updateStaff} inline>
                  <input type="hidden" name="userId" value={u.id} />
                  <Select name="role" defaultValue={u.role} className="w-auto!">
                    <RoleOptions />
                  </Select>
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" name="active" defaultChecked={u.active} className="accent-[var(--lq-blue)]" />
                    Active
                  </label>
                </ActionForm>
              </div>
            ))}
          </div>
        </Card>

        <Card>
          <h2 className="text-lg">Add a person</h2>
          <div className="mt-4">
            <ActionForm action={addStaff} submitLabel="Add">
              <label className="block">
                <Label>Email address</Label>
                <Input type="email" name="email" required />
              </label>
              <label className="block">
                <Label hint="optional">Name</Label>
                <Input name="name" />
              </label>
              <label className="block">
                <Label>Role</Label>
                <Select name="role" defaultValue="staff">
                  <RoleOptions />
                </Select>
              </label>
            </ActionForm>
          </div>
          <dl className="mt-6 space-y-2 text-xs text-muted">
            {(Object.keys(ROLE_HELP) as Array<keyof typeof ROLE_HELP>).map((r) => (
              <div key={r}>
                <dt className="font-semibold text-ink">{ROLE_LABELS[r]}</dt>
                <dd>{ROLE_HELP[r]}</dd>
              </div>
            ))}
          </dl>
        </Card>
      </div>
    </>
  );
}

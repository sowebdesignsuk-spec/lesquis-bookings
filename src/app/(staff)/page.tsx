import Link from "next/link";
import { desc } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/auth/session";
import { Card, Notice, PageHeader } from "@/components/ui";

/** "Today" screen. Phase 1 shows setup status; enquiries, holds and payments arrive in Phase 2. */
export default async function TodayPage({ searchParams }: PageProps<"/">) {
  const user = await requireUser();
  const { denied } = await searchParams;
  const seasons = await db().select().from(schema.seasons).orderBy(desc(schema.seasons.year));
  const greeting = user.name ? `Hello, ${user.name.split(" ")[0]}` : "Hello";

  return (
    <>
      <PageHeader title={greeting} intro="Here's what needs doing today." />
      {denied && (
        <div className="mb-6">
          <Notice tone="error">You don&apos;t have permission to open that page.</Notice>
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-3">
        {[
          ["New enquiries", "Website enquiries waiting for a reply"],
          ["Holds expiring", "Provisional bookings in their last 12 hours"],
          ["Payments due", "Deposits and balances due or overdue"],
        ].map(([title, text]) => (
          <Card key={title}>
            <h2 className="text-base">{title}</h2>
            <p className="mt-1 text-sm text-muted">{text}</p>
            <p className="mt-4 text-xs font-semibold uppercase tracking-wide text-muted">Arrives in Phase 2</p>
          </Card>
        ))}
      </div>

      {user.role === "admin" && (
        <Card className="mt-6">
          <h2 className="text-base">Set-up checklist</h2>
          <ul className="mt-3 space-y-2 text-sm">
            <li>
              {seasons.length ? "✅" : "⬜"} Create a season and check its weeks, rules and prices —{" "}
              <Link className="font-semibold text-brand underline" href="/settings/seasons">
                Seasons
              </Link>
              {seasons.length > 0 && <span className="text-muted"> ({seasons.map((s) => s.year).join(", ")})</span>}
            </li>
            <li>
              ⬜ Add the other staff —{" "}
              <Link className="font-semibold text-brand underline" href="/settings/staff">
                Staff
              </Link>
            </li>
          </ul>
        </Card>
      )}
    </>
  );
}

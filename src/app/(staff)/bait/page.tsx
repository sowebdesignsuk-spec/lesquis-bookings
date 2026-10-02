import Link from "@/components/link";
import { asc, eq, gte, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { matchOrderAction } from "@/lib/bait/actions";
import { prepList, recentOrders, unmatchedOrders } from "@/lib/bait/service";
import { requireUser } from "@/lib/auth/session";
import { dateLong, dateShort, dateTime, money } from "@/lib/format";
import { ActionForm } from "@/components/action-form";
import { EmptyState, Pill } from "@/components/badges";
import { Card, cx, Input, PageHeader } from "@/components/ui";
import { swimsForWeek } from "@/lib/draw/service";
import { PreparedToggle } from "./prepared-toggle";

type Item = { name: string; quantity: number; totalPence: number };

export default async function BaitPage({ searchParams }: PageProps<"/bait">) {
  const user = await requireUser(["admin", "staff", "bailiff"]);
  const canMatch = user.role !== "bailiff";
  const database = db();
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });
  const weeks = await database
    .selectDistinct({ arrivalDate: schema.bookings.arrivalDate })
    .from(schema.baitOrders)
    .innerJoin(schema.bookings, eq(schema.baitOrders.bookingId, schema.bookings.id))
    .where(gte(schema.bookings.arrivalDate, today))
    .orderBy(asc(schema.bookings.arrivalDate));
  const { week: weekParam } = await searchParams;
  const week = typeof weekParam === "string" && /^\d{4}-\d{2}-\d{2}$/.test(weekParam) ? weekParam : weeks[0]?.arrivalDate;
  const [prep, unmatched, recent] = await Promise.all([
    week ? prepList(database, week) : Promise.resolve(null),
    canMatch ? unmatchedOrders(database) : Promise.resolve([]),
    canMatch ? recentOrders(database, 30) : Promise.resolve([]),
  ]);
  const swims = week ? await swimsForWeek(database, week) : new Map();
  const bookingIds = [...new Set((prep?.rows ?? []).map((r) => r.booking.id))];
  const pax = bookingIds.length ? await database.select().from(schema.passengers).where(inArray(schema.passengers.bookingId, bookingIds)) : [];
  const prepRows = (prep?.rows ?? []).map((r) => ({
    ...r,
    swims: pax.filter((p) => p.bookingId === r.booking.id).map((p) => swims.get(p.id)?.swim).filter(Boolean) as string[],
  }));

  return (
    <>
      <PageHeader title="Bait orders" intro="Orders from the lesquis.com bait shop, matched to bookings, with a prep list for each arrival week." />
      <div className="space-y-6">
        <Card>
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <h2 className="text-lg">Bait to prepare{week ? ` — ${dateLong(week)}` : ""}</h2>
            {weeks.length > 1 && (
              <div className="flex flex-wrap gap-1">
                {weeks.slice(0, 8).map((w) => (
                  <Link
                    key={w.arrivalDate}
                    href={`/bait?week=${w.arrivalDate}`}
                    className={cx("rounded-lg px-3 py-1 text-sm font-semibold", w.arrivalDate === week ? "bg-brand text-white" : "bg-canvas hover:bg-line")}
                  >
                    {dateShort(w.arrivalDate)}
                  </Link>
                ))}
              </div>
            )}
          </div>
          {!prep || prep.rows.length === 0 ? (
            <div className="mt-3">
              <EmptyState>No bait orders for upcoming weeks yet.</EmptyState>
            </div>
          ) : (
            <>
              <div className="mt-3 rounded-xl bg-canvas p-3 text-sm">
                <p className="font-semibold">Totals for the week</p>
                <ul className="mt-1 grid gap-x-6 gap-y-0.5 sm:grid-cols-2">
                  {prep.totals.map(([name, qty]) => (
                    <li key={name} className="flex justify-between gap-2">
                      <span>{name}</span>
                      <strong className="tabular-nums">× {qty}</strong>
                    </li>
                  ))}
                </ul>
              </div>
              <ul className="mt-4 divide-y divide-line">
                {prepRows.map(({ order: o, booking: b, customer: c, swims: sw }) => (
                  <li key={o.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <p className="font-semibold">
                        <Link href={`/bookings/${b.id}`} className="text-brand hover:underline">
                          {b.reference}
                        </Link>{" "}
                        · {c.firstName} {c.lastName}
                        {sw.length > 0 && <Pill className="ml-2 bg-accent/10 text-accent">{sw.join(", ")}</Pill>}
                      </p>
                      <ul className="mt-1 text-sm">
                        {(o.items as Item[]).map((it, i) => (
                          <li key={i}>
                            {it.quantity} × {it.name}
                          </li>
                        ))}
                      </ul>
                      <p className="text-xs text-muted">
                        Order #{o.wooNumber} · {money(o.totalPence)} · {o.status}
                      </p>
                    </div>
                    <PreparedToggle orderId={o.id} prepared={!!o.preparedAt} />
                  </li>
                ))}
              </ul>
            </>
          )}
        </Card>

        {canMatch && (
          <Card className={unmatched.length ? "border-accent/50" : ""}>
            <h2 className="text-lg">Needs matching to a booking ({unmatched.length})</h2>
            <p className="mt-1 text-sm text-muted">
              Orders where we couldn&apos;t find the booking from the reference, order note or email. Enter the booking reference.
            </p>
            {unmatched.length === 0 ? (
              <p className="mt-2 text-sm text-muted">All matched.</p>
            ) : (
              <ul className="mt-3 divide-y divide-line">
                {unmatched.map((o) => (
                  <li key={o.id} className="grid gap-2 py-3 sm:grid-cols-[1fr_320px]">
                    <div className="text-sm">
                      <p className="font-semibold">
                        Order #{o.wooNumber} · {o.customerName ?? "—"} · {money(o.totalPence)}
                      </p>
                      <p className="text-muted">
                        {o.email}
                        {o.orderedAt && ` · ${dateTime(o.orderedAt)}`}
                        {o.referenceGiven && ` · typed "${o.referenceGiven}"`}
                      </p>
                      <p className="mt-1">{(o.items as Item[]).map((it) => `${it.quantity} × ${it.name}`).join(", ")}</p>
                      {o.customerNote && <p className="mt-1 text-xs text-muted">Note: {o.customerNote}</p>}
                    </div>
                    <ActionForm action={matchOrderAction} submitLabel="Match" inline>
                      <input type="hidden" name="orderId" value={o.id} />
                      <Input name="reference" placeholder="LQ27-AB12" className="w-36! uppercase" required />
                    </ActionForm>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )}

        {canMatch && (
          <Card>
            <h2 className="text-lg">Recent orders</h2>
            {recent.length === 0 ? (
              <p className="mt-1 text-sm text-muted">
                No orders received yet. {user.role === "admin" && <Link href="/settings/bait" className="text-brand underline">Set up the bait shop link</Link>}
              </p>
            ) : (
              <div className="mt-2 overflow-x-auto">
                <table className="w-full min-w-[560px] text-sm">
                  <thead>
                    <tr className="border-b border-line text-left text-xs uppercase tracking-wide text-muted">
                      <th className="py-2">Order</th>
                      <th className="py-2">Customer</th>
                      <th className="py-2">Booking</th>
                      <th className="py-2">Status</th>
                      <th className="py-2 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {recent.map(({ order: o, reference, arrivalDate }) => (
                      <tr key={o.id}>
                        <td className="py-2">#{o.wooNumber}</td>
                        <td className="py-2">{o.customerName}</td>
                        <td className="py-2">
                          {reference ? (
                            <>
                              {reference} <span className="text-muted">· {arrivalDate && dateShort(arrivalDate)}</span>{" "}
                              <span className="text-xs text-muted">({o.matchedBy})</span>
                            </>
                          ) : (
                            <span className="text-accent">Not matched</span>
                          )}
                        </td>
                        <td className="py-2">{o.status}</td>
                        <td className="py-2 text-right tabular-nums">{money(o.totalPence)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        )}
      </div>
    </>
  );
}

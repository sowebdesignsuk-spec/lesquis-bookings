import Link from "@/components/link";
import { requireUser } from "@/lib/auth/session";
import { dateShort, dateTime, LAKE_PREFERENCE_LABELS, relative } from "@/lib/format";
import { enquiryCounts, type EnquiryFilter, listEnquiries } from "@/lib/queries";
import { EmptyState, EnquiryStatusBadge } from "@/components/badges";
import { Card, cx, Input, PageHeader } from "@/components/ui";
import { type Attribution, isFromMeta, sourceLabel } from "@/lib/tracking/meta";

const FILTERS: Array<{ key: EnquiryFilter; label: string }> = [
  { key: "open", label: "Open" },
  { key: "unassigned", label: "Unassigned" },
  { key: "mine", label: "Mine" },
  { key: "waitlist", label: "Waitlist" },
  { key: "converted", label: "Converted" },
  { key: "closed", label: "Closed" },
  { key: "all", label: "All" },
];

export default async function EnquiriesPage({ searchParams }: PageProps<"/enquiries">) {
  const user = await requireUser(["admin", "staff"]);
  const sp = await searchParams;
  const filter = (FILTERS.find((f) => f.key === sp.f)?.key ?? "open") as EnquiryFilter;
  const q = typeof sp.q === "string" ? sp.q : "";
  const [rows, counts] = await Promise.all([listEnquiries(filter, user.id, q), enquiryCounts(user.id)]);
  const badge: Partial<Record<EnquiryFilter, number>> = {
    open: counts.open,
    mine: counts.mine,
    waitlist: counts.waitlist,
    unassigned: counts.newUnassigned,
  };
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });

  return (
    <>
      <PageHeader
        title="Enquiries"
        intro="Website, phone and email enquiries. Pick one up, contact the customer, then convert it to a booking."
        actions={
          <Link href="/enquiries/new" className="rounded-[var(--radius-pill)] bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-dark">
            + New enquiry
          </Link>
        }
      />

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <nav className="flex flex-wrap gap-1">
          {FILTERS.map((f) => (
            <Link
              key={f.key}
              href={`/enquiries?f=${f.key}${q ? `&q=${encodeURIComponent(q)}` : ""}`}
              className={cx(
                "rounded-lg px-3 py-1.5 text-sm font-semibold",
                filter === f.key ? "bg-brand text-white" : "bg-surface text-ink hover:bg-canvas",
              )}
            >
              {f.label}
              {badge[f.key] ? <span className="ml-1.5 opacity-80">{badge[f.key]}</span> : null}
            </Link>
          ))}
        </nav>
        <form className="w-full sm:w-72">
          <input type="hidden" name="f" value={filter} />
          <Input name="q" defaultValue={q} placeholder="Search name, email or phone" />
        </form>
      </div>

      {rows.length === 0 ? (
        <EmptyState>No enquiries here.</EmptyState>
      ) : (
        <Card className="p-0">
          <ul className="divide-y divide-line">
            {rows.map(({ enquiry: e, assignedEmail, assignedName }) => {
              const overdue = e.followUpOn && e.followUpOn < today && !["converted", "closed"].includes(e.status);
              return (
                <li key={e.id}>
                  <Link href={`/enquiries/${e.id}`} className="grid gap-2 px-5 py-4 hover:bg-canvas md:grid-cols-[1.4fr_1fr_1fr_auto] md:items-center">
                    <div>
                      <p className="font-semibold">
                        {e.firstName} {e.lastName}
                        {e.waitlistRequested && <span className="ml-2 text-xs font-semibold text-warn">asked for waitlist</span>}
                        {e.source === "returning" && (
                          <span className="ml-2 rounded-full bg-ok/10 px-2 py-0.5 text-xs font-semibold text-ok">Returning</span>
                        )}
                        {isFromMeta(e.attribution as Attribution | null) && (
                          <span className="ml-2 rounded-full bg-[#e7f0ff] px-2 py-0.5 text-xs font-semibold text-[#1d4fbf]">
                            {sourceLabel(e.attribution as Attribution)?.startsWith("Instagram") ? "Instagram" : "Facebook"}
                          </span>
                        )}
                      </p>
                      <p className="text-xs text-muted">
                        {e.source === "returning" ? "returning customer" : e.source} · {relative(e.createdAt)} · {dateTime(e.createdAt)}
                      </p>
                    </div>
                    <div className="text-sm">
                      <p className="font-semibold">{e.arrivalDate ? `Sat ${dateShort(e.arrivalDate)}` : "No date yet"}</p>
                      <p className="text-xs text-muted">
                        {e.anglers} anglers{e.nonAnglers ? ` + ${e.nonAnglers} non` : ""} · {LAKE_PREFERENCE_LABELS[e.lakePreference]}
                      </p>
                    </div>
                    <div className="text-xs">
                      {assignedEmail ? (
                        <span className="text-ink">
                          With <strong>{assignedName || assignedEmail}</strong>
                        </span>
                      ) : (
                        <span className="font-semibold text-accent">Unassigned</span>
                      )}
                      {e.followUpOn && (
                        <p className={overdue ? "font-semibold text-accent" : "text-muted"}>
                          Follow up {dateShort(e.followUpOn)}
                          {overdue && " · overdue"}
                        </p>
                      )}
                    </div>
                    <EnquiryStatusBadge status={e.status} />
                  </Link>
                </li>
              );
            })}
          </ul>
        </Card>
      )}
    </>
  );
}

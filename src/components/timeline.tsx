import { dateTime, plural } from "@/lib/format";
import { EmptyState } from "./badges";

const ACTION_LABELS: Record<string, string> = {
  "booking.created": "Booking created",
  "booking.updated": "Booking changed",
  "booking.cancelled": "Booking cancelled",
  "booking.hold_extended": "Hold extended",
  "booking.hold_reinstated": "Expired hold reinstated",
  "booking.status_changed": "Status changed",
  "booking.late_payment_needs_review": "Late payment — needs review",
  "payment.recorded": "Payment recorded",
  "enquiry.created": "Enquiry received",
  "enquiry.updated": "Details changed",
  "booking.rebook_requested": "Customer asked to rebook next year",
  "booking.rebook_offered": "Rebooking link sent",
  "tracking.meta_sent": "Sent to Facebook",
  "tracking.meta_failed": "Facebook tracking failed",
  "enquiry.claimed": "Picked up",
  "enquiry.released": "Released",
  "enquiry.status_changed": "Status changed",
  "enquiry.converted": "Converted to booking",
  "booking.payment_on_cancelled": "Card payment on a cancelled booking — refund or rebook",
  "booking.expired": "Hold expired",
  "payment.link_created": "Payment link created",
  "payment.refunded": "Refund",
  "email.sent": "Email sent",
  "payment.transfer_reported": "Customer says they've sent a bank transfer",
  "payment.transfer_not_received": "Bank transfer not found — flag cleared",
  "customer.names_updated": "Customer updated party names",
  "customer.request": "Customer request",
  "customer.request_done": "Customer request marked done",
  "customer.portal_invited": "Portal link sent",
  note: "Note",
};

function summary(action: string, d: Record<string, unknown> | null): string | null {
  if (!d) return null;
  const money = (p: unknown) => (typeof p === "number" ? `£${(p / 100).toLocaleString("en-GB", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}` : "");
  switch (action) {
    case "booking.created":
      return `${plural(Number(d.anglers), "angler")}, ${plural(Number(d.nonAnglers), "non-angler")} · total ${money(d.totalPence)} · deposit ${money(d.depositPence)}`;
    case "payment.recorded":
      return `${money(d.amountPence)} ${String(d.kind)} by ${String(d.method).replace("_", " ")}${d.reference ? ` · ref ${d.reference}` : ""}`;
    case "enquiry.updated": {
      const labels: Record<string, string> = {
        anglers: "anglers", nonAnglers: "non-anglers", arrivalDate: "arrival", lakePreference: "lake",
        firstName: "first name", lastName: "last name", email: "email", phone: "phone",
      };
      const ch = (d.changes ?? {}) as Record<string, { from: unknown; to: unknown }>;
      return Object.entries(ch)
        .map(([k, v]) => `${labels[k] ?? k} ${String(v.from ?? "—").replaceAll("_", " ")} → ${String(v.to ?? "—").replaceAll("_", " ")}`)
        .join(" · ");
    }
    case "tracking.meta_sent":
      return `${String(d.event)} event`;
    case "tracking.meta_failed":
      return `${String(d.event)} event · ${String(d.error ?? "")}`;
    case "booking.status_changed":
    case "enquiry.status_changed":
      return `${String(d.from).replaceAll("_", " ")} → ${String(d.to).replaceAll("_", " ")}`;
    case "booking.hold_extended":
    case "booking.hold_reinstated":
      return `+${d.hours}h`;
    case "payment.refunded":
      return `${money(d.amountPence)} by ${String(d.method).replace("_", " ")}${d.reference ? ` · ${d.reference}` : ""}`;
    case "payment.transfer_reported":
      return `${money(d.amountPence)} (${d.choice === "full" ? "full amount" : "deposit"})`;
    case "payment.link_created":
      return `${String(d.kind)} · ${money(d.owedPence)} owed`;
    case "email.sent":
      return `${String(d.subject)} → ${String(d.to)}`;
    case "enquiry.created":
      return `via ${d.source}`;
    case "enquiry.converted":
      return `${d.reference}`;
    case "booking.updated": {
      const to = d.to as Record<string, unknown>;
      return `now ${to.arrivalDate}, ${String(to.bookingType).replace("_", " ")}, ${plural(Number(to.anglers), "angler")} · total ${money(to.totalPence)}`;
    }
    default:
      return null;
  }
}

export function Timeline({
  items,
}: {
  items: Array<{ id: string; action: string; details: unknown; note: string | null; actorLabel: string; createdAt: Date }>;
}) {
  if (!items.length) return <EmptyState>No activity yet.</EmptyState>;
  return (
    <ol className="space-y-3">
      {items.map((a) => {
        const s = summary(a.action, a.details as Record<string, unknown> | null);
        return (
          <li key={a.id} className="relative border-l-2 border-line pl-4">
            <span className="absolute -left-[5px] top-1.5 h-2 w-2 rounded-full bg-brand" />
            <p className="text-sm">
              <span className="font-semibold">{ACTION_LABELS[a.action] ?? a.action}</span>
              {s && <span className="text-muted"> — {s}</span>}
            </p>
            {a.note && <p className="mt-1 whitespace-pre-wrap rounded-lg bg-canvas px-3 py-2 text-sm">{a.note}</p>}
            <p className="mt-0.5 text-xs text-muted">
              {dateTime(a.createdAt)} · {a.actorLabel}
            </p>
          </li>
        );
      })}
    </ol>
  );
}

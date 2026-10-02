import type { BookingStatus } from "@/lib/capacity/status";
import { ENQUIRY_STATUS_LABELS, ENQUIRY_STATUS_TONES, type EnquiryStatus, STATUS_LABELS, STATUS_TONES } from "@/lib/format";
import { cx } from "./ui";

export function Pill({ className, children }: { className?: string; children: React.ReactNode }) {
  return <span className={cx("inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap", className)}>{children}</span>;
}

export function BookingStatusBadge({ status }: { status: BookingStatus }) {
  return <Pill className={STATUS_TONES[status]}>{STATUS_LABELS[status]}</Pill>;
}

export function EnquiryStatusBadge({ status }: { status: EnquiryStatus }) {
  return <Pill className={ENQUIRY_STATUS_TONES[status]}>{ENQUIRY_STATUS_LABELS[status]}</Pill>;
}

/** Horizontal capacity bar: used / capacity, with an "exclusive" variant. */
export function CapacityBar({
  label,
  used,
  capacity,
  exclusive,
  compact,
}: {
  label: string;
  used: number;
  capacity: number;
  exclusive?: string | null;
  compact?: boolean;
}) {
  const pct = capacity > 0 ? Math.min(100, Math.round((used / capacity) * 100)) : 100;
  const full = used >= capacity;
  return (
    <div>
      <div className={cx("flex items-baseline justify-between gap-2", compact ? "text-xs" : "text-sm")}>
        <span className="font-semibold text-ink">{label}</span>
        <span className={cx("tabular-nums", full ? "font-bold text-accent" : "text-muted")}>
          {used}/{capacity}
          {exclusive && <span className="ml-1 font-semibold text-brand">· {exclusive}</span>}
        </span>
      </div>
      <div className={cx("mt-1 overflow-hidden rounded-full bg-canvas", compact ? "h-1.5" : "h-2.5")}>
        <div
          className={cx("h-full rounded-full", full ? "bg-accent" : pct >= 75 ? "bg-warn" : "bg-brand")}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

export function EmptyState({ children }: { children: React.ReactNode }) {
  return <p className="rounded-xl border border-dashed border-line px-4 py-8 text-center text-sm text-muted">{children}</p>;
}

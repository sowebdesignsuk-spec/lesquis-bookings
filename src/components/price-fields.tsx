"use client";

import { useEffect, useRef, useState } from "react";
import type { BookingType } from "@/lib/capacity/engine";
import { calculateQuote, type PriceRow } from "@/lib/pricing/quote";
import type { PackageType } from "@/lib/pricing/season";
import { cx, Input, Label } from "./ui";

type Mode = "list" | "adjust" | "total";

const gbp = (p: number) =>
  `${p < 0 ? "-" : ""}£${(Math.abs(p) / 100).toLocaleString("en-GB", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

/**
 * How a new booking is priced: the price list, the price list with a discount or extra, or
 * a total typed in by staff. Reads the week, booking type and party from the surrounding
 * form to show the price-list total as you go.
 */
export function PriceFields({
  prices,
  weeks,
}: {
  prices: Array<Omit<PriceRow, "seasonYear"> & { seasonYear: number }>;
  weeks: Array<{ arrivalDate: string; packageType: PackageType }>;
}) {
  const ref = useRef<HTMLFieldSetElement>(null);
  const [mode, setMode] = useState<Mode>("list");
  const [form, setForm] = useState({ arrivalDate: "", bookingType: "draw" as BookingType, anglers: 1, nonAnglers: 0 });
  const [agreed, setAgreed] = useState("");
  const [adjust, setAdjust] = useState("");

  useEffect(() => {
    const el = ref.current?.closest("form");
    if (!el) return;
    const read = () =>
      setForm({
        arrivalDate: (el.elements.namedItem("arrivalDate") as HTMLSelectElement | null)?.value ?? "",
        bookingType: ((el.elements.namedItem("bookingType") as HTMLSelectElement | null)?.value ?? "draw") as BookingType,
        anglers: el.querySelectorAll('input[name="angler"]').length,
        nonAnglers: el.querySelectorAll('input[name="nonAngler"]').length,
      });
    read();
    el.addEventListener("change", read);
    el.addEventListener("input", read);
    const mo = new MutationObserver(read); // rows added or removed in the party list
    mo.observe(el, { childList: true, subtree: true });
    return () => {
      el.removeEventListener("change", read);
      el.removeEventListener("input", read);
      mo.disconnect();
    };
  }, []);

  const week = weeks.find((w) => w.arrivalDate === form.arrivalDate);
  const price = week ? prices.find((p) => p.seasonYear === Number(week.arrivalDate.slice(0, 4)) && p.packageType === week.packageType) : undefined;
  const list =
    price && form.anglers > 0 ? calculateQuote(price, { bookingType: form.bookingType, anglers: form.anglers, nonAnglers: form.nonAnglers }).subtotalPence : null;
  const agreedPence = /^\d+(\.\d{1,2})?$/.test(agreed.replace(/[£,\s]/g, "")) ? Math.round(Number(agreed.replace(/[£,\s]/g, "")) * 100) : null;
  const adjustPence = /^[-+]?\d+(\.\d{1,2})?$/.test(adjust.replace(/[£,\s]/g, "")) ? Math.round(Number(adjust.replace(/[£,\s]/g, "")) * 100) : null;

  const option = (value: Mode, title: string, extra?: React.ReactNode) => (
    <label className={cx("block cursor-pointer rounded-xl border p-3", mode === value ? "border-brand bg-brand/5" : "border-line")}>
      <span className="flex items-center gap-2 font-semibold">
        <input type="radio" name="pricing" value={value} checked={mode === value} onChange={() => setMode(value)} className="accent-[var(--lq-blue)]" />
        {title}
      </span>
      {mode === value && extra && <span className="mt-2 block pl-6">{extra}</span>}
    </label>
  );

  return (
    <fieldset ref={ref} className="space-y-2 rounded-xl bg-canvas p-3 text-sm">
      <legend className="sr-only">Price</legend>
      <div className="flex flex-wrap items-baseline justify-between gap-2 px-1">
        <p className="font-bold">Price</p>
        <p className="text-muted">
          Price list:{" "}
          <strong className="text-ink">
            {list !== null ? gbp(list) : week ? "prices not set for this season" : "choose a week"}
          </strong>
          {list !== null && (
            <span>
              {" "}
              for {form.anglers} angler{form.anglers === 1 ? "" : "s"}
              {form.nonAnglers ? `, ${form.nonAnglers} non-angler${form.nonAnglers === 1 ? "" : "s"}` : ""}
            </span>
          )}
        </p>
      </div>
      {option("list", "Use the price list")}
      {option(
        "adjust",
        "Price list with a discount or extra charge",
        <span className="grid gap-3 sm:grid-cols-[160px_1fr]">
          <span className="block">
            <Label hint="£, e.g. -50">Amount</Label>
            <Input name="adjustment" defaultValue={adjust} onInput={(e) => setAdjust(e.currentTarget.value)} placeholder="-50" inputMode="decimal" />
          </span>
          <span className="block">
            <Label>Reason</Label>
            <Input name="adjustmentReason" placeholder="e.g. returning group discount" />
          </span>
          {list !== null && adjustPence !== null && adjustPence !== 0 && (
            <span className="text-muted sm:col-span-2">
              Total charged: <strong className="text-ink">{gbp(list + adjustPence)}</strong>
            </span>
          )}
        </span>,
      )}
      {option(
        "total",
        "Set the total price",
        <span className="grid gap-3 sm:grid-cols-[160px_1fr]">
          <span className="block">
            <Label hint="whole booking, £">Total</Label>
            <Input name="agreedTotal" defaultValue={agreed} onInput={(e) => setAgreed(e.currentTarget.value)} placeholder="e.g. 1750" inputMode="decimal" required />
          </span>
          <span className="block">
            <Label hint="optional">Note</Label>
            <Input name="adjustmentReason" placeholder="e.g. agreed on the phone" />
          </span>
          {list !== null && agreedPence !== null && agreedPence !== list && (
            <span className="text-muted sm:col-span-2">
              That&apos;s <strong className="text-ink">{gbp(Math.abs(agreedPence - list))}</strong> {agreedPence < list ? "less" : "more"} than the price list.
            </span>
          )}
        </span>,
      )}
    </fieldset>
  );
}

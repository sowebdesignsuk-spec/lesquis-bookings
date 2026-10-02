"use client";

import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PublicCalendar, PublicWeek } from "@/lib/public/calendar";

type Lake = "draw" | "bay" | "elf_exclusive" | "bay_exclusive";

const LAKE_OPTIONS: Array<{ value: Lake; label: string }> = [
  { value: "draw", label: "the draw for Old, Long & Elf" },
  { value: "bay", label: "Bay Lake" },
  { value: "elf_exclusive", label: "Elf Lake exclusively" },
  { value: "bay_exclusive", label: "Bay Lake exclusively" },
];

const PACKAGE_SHORT = { full_package: "Coach & ferry", self_drive: "Self drive" } as const;

const gbp = (pence: number) =>
  new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP", maximumFractionDigits: 0 }).format(pence / 100);

const d = (iso: string) => new Date(`${iso}T00:00:00Z`);
const longDate = (iso: string) =>
  d(iso).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const monthLabel = (iso: string) => d(iso).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
const departure = (iso: string) => {
  const x = d(iso);
  x.setUTCDate(x.getUTCDate() + 7);
  return x.toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });
};

function newKey() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/** Tell the embedding page how tall we are, so the iframe never scrolls. */
function useReportHeight(ref: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!ref.current || window.parent === window) return;
    const post = () => window.parent.postMessage({ type: "lq-widget-height", height: Math.ceil(ref.current!.getBoundingClientRect().height) + 2 }, "*");
    const ro = new ResizeObserver(post);
    ro.observe(ref.current);
    post();
    return () => ro.disconnect();
  }, [ref]);
}

function scrollParentToWidget() {
  if (window.parent !== window) window.parent.postMessage({ type: "lq-widget-scroll" }, "*");
  else window.scrollTo({ top: 0, behavior: "smooth" });
}

export function BookingWidget() {
  const root = useRef<HTMLDivElement>(null);
  useReportHeight(root);

  const [anglers, setAnglers] = useState(2);
  const [nonAnglers, setNonAnglers] = useState(0);
  const [lake, setLake] = useState<Lake>("draw");
  const [calendar, setCalendar] = useState<PublicCalendar | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selected, setSelected] = useState<PublicWeek | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [done, setDone] = useState<{ waitlist: boolean; week: PublicWeek } | null>(null);
  const startedAt = useRef(0);
  const idempotencyKey = useRef("");
  useEffect(() => {
    startedAt.current = Date.now();
    idempotencyKey.current = newKey();
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch(`/api/public/availability?anglers=${anglers}&nonAnglers=${nonAnglers}&lake=${lake}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setCalendar(data);
      setSelected((prev) => (prev ? (data.weeks.find((w: PublicWeek) => w.date === prev.date) ?? null) : null));
    } catch (e) {
      setLoadError((e as Error).message || "We couldn't load the calendar. Please call us on +44 (0)7711 594854.");
    } finally {
      setLoading(false);
    }
  }, [anglers, nonAnglers, lake]);

  useEffect(() => {
    const t = setTimeout(load, 150);
    return () => clearTimeout(t);
  }, [load]);

  const months = useMemo(() => {
    const groups = new Map<string, PublicWeek[]>();
    for (const w of calendar?.weeks ?? []) {
      const key = w.date.slice(0, 7);
      groups.set(key, [...(groups.get(key) ?? []), w]);
    }
    return [...groups.entries()];
  }, [calendar]);

  const estimate = selected && calendar ? calendar.estimates[`${selected.date.slice(0, 4)}:${selected.packageType}`] : undefined;

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!selected) return;
    const fd = new FormData(e.currentTarget);
    setSubmitting(true);
    setFormError(null);
    try {
      const res = await fetch("/api/public/enquiries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          arrivalDate: selected.date,
          anglers,
          nonAnglers,
          lake,
          firstName: fd.get("firstName"),
          lastName: fd.get("lastName"),
          email: fd.get("email"),
          phone: fd.get("phone"),
          message: fd.get("message") || undefined,
          consent: fd.get("consent") === "on",
          trap: fd.get("lq_trap") || undefined,
          idempotencyKey: idempotencyKey.current,
          startedAt: startedAt.current,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Please check the form and try again.");
      setDone({ waitlist: data.waitlist, week: selected });
      scrollParentToWidget();
    } catch (err) {
      setFormError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  function reset() {
    setDone(null);
    setSelected(null);
    idempotencyKey.current = newKey();
    startedAt.current = Date.now();
    load();
  }

  if (done) {
    return (
      <div ref={root} className="lqw">
        <section className="lqw-done" aria-live="polite">
          <h2>{done.waitlist ? "You're on the waitlist" : "Thanks — your enquiry is with us"}</h2>
          <p>
            {done.waitlist
              ? `We've noted your interest in the week arriving ${longDate(done.week.date)}. If space comes up for your party, we'll be in touch.`
              : `We've received your enquiry for the week arriving ${longDate(done.week.date)}.`}
          </p>
          <p className="lqw-callout">
            This is an enquiry, not a confirmed booking, and no places have been reserved yet. We&apos;ll be in touch within 24
            hours to talk through your trip and the deposit. A copy has been sent to your email.
          </p>
          <button type="button" className="lqw-link" onClick={reset}>
            Make another enquiry
          </button>
        </section>
      </div>
    );
  }

  return (
    <div ref={root} className="lqw">
      {/* 1. The party, as a sentence */}
      <section className="lqw-party" aria-label="Your party">
        <p className="lqw-sentence">
          We&apos;re{" "}
          <label className="lqw-inline">
            <span className="sr-only">Number of anglers</span>
            <select value={anglers} onChange={(e) => setAnglers(Number(e.target.value))}>
              {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
                <option key={n} value={n}>
                  {n} angler{n === 1 ? "" : "s"}
                </option>
              ))}
            </select>
          </label>{" "}
          and{" "}
          <label className="lqw-inline">
            <span className="sr-only">Number of non-anglers</span>
            <select value={nonAnglers} onChange={(e) => setNonAnglers(Number(e.target.value))}>
              {Array.from({ length: 5 }, (_, i) => i).map((n) => (
                <option key={n} value={n}>
                  {n === 0 ? "no non-anglers" : `${n} non-angler${n === 1 ? "" : "s"}`}
                </option>
              ))}
            </select>
          </label>
          , fishing{" "}
          <label className="lqw-inline">
            <span className="sr-only">Lake</span>
            <select value={lake} onChange={(e) => setLake(e.target.value as Lake)}>
              {LAKE_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          .
        </p>
      </section>

      {/* 2. Saturdays */}
      <section className="lqw-weeks" aria-label="Choose your week" aria-busy={loading}>
        <div className="lqw-weeks-head">
          <h2>Choose your Saturday</h2>
          <p>Every holiday runs Saturday to Saturday. Weeks in blue have space for your whole party.</p>
        </div>

        {loadError ? (
          <p className="lqw-error" role="alert">
            {loadError}
          </p>
        ) : calendar && !calendar.partyValid ? (
          <p className="lqw-note">{calendar.partyMessage}</p>
        ) : calendar && calendar.weeks.length === 0 && !loading ? (
          <p className="lqw-note">
            Dates for the next season aren&apos;t open yet. Call us on <a href="tel:+447711594854">+44 (0)7711 594854</a> and
            we&apos;ll let you know as soon as they are.
          </p>
        ) : (
          <div className={loading ? "lqw-months is-loading" : "lqw-months"}>
            {months.map(([key, weeks]) => (
              <div key={key} className="lqw-month">
                <h3>{monthLabel(`${key}-01`)}</h3>
                <div className="lqw-grid" role="radiogroup" aria-label={monthLabel(`${key}-01`)}>
                  {weeks.map((w) => {
                    const isSel = selected?.date === w.date;
                    return (
                      <button
                        key={w.date}
                        type="button"
                        role="radio"
                        aria-checked={isSel}
                        className={`lqw-day ${w.bookable ? "is-open" : "is-full"} ${isSel ? "is-selected" : ""}`}
                        onClick={() => setSelected(w)}
                        aria-label={`${longDate(w.date)}, ${PACKAGE_SHORT[w.packageType]}, ${w.bookable ? "bookable" : "not available"}`}
                      >
                        <span className="lqw-day-num">{d(w.date).getUTCDate()}</span>
                        <span className="lqw-day-pkg">{PACKAGE_SHORT[w.packageType]}</span>
                        <span className="lqw-day-state">{w.bookable ? "Bookable" : "Not available"}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 3. Details */}
      {selected && (
        <section className="lqw-details" aria-label="Your details">
          <div className="lqw-summary">
            <h2>
              {selected.bookable ? "Your week" : "Join the waitlist"}: {longDate(selected.date)} to {departure(selected.date)}
            </h2>
            {selected.bookable ? (
              <p>
                {PACKAGE_SHORT[selected.packageType]}.
                {estimate && (
                  <>
                    {" "}
                    Estimated total <strong>{gbp(estimate.totalPence)}</strong> for your party, with a deposit of{" "}
                    <strong>{gbp(estimate.depositPence)}</strong> once we&apos;ve confirmed the details with you.
                    {estimate.foodPackagePence !== null &&
                      ` The food package is optional at ${gbp(estimate.foodPackagePence)} per person.`}
                  </>
                )}
              </p>
            ) : (
              <p>This week doesn&apos;t have space for your party right now. Leave your details and we&apos;ll contact you if that changes.</p>
            )}
          </div>

          <form onSubmit={submit} className="lqw-form" noValidate={false}>
            <div className="lqw-fields">
              <label>
                <span>First name</span>
                <input name="firstName" autoComplete="given-name" required maxLength={80} />
              </label>
              <label>
                <span>Last name</span>
                <input name="lastName" autoComplete="family-name" required maxLength={80} />
              </label>
              <label>
                <span>Email</span>
                <input name="email" type="email" autoComplete="email" required maxLength={200} />
              </label>
              <label>
                <span>Phone</span>
                <input name="phone" type="tel" autoComplete="tel" required minLength={6} maxLength={40} />
              </label>
              <label className="lqw-wide">
                <span>
                  Anything we should know? <em>optional</em>
                </span>
                <textarea name="message" rows={3} maxLength={3000} />
              </label>
              {/* Spam trap. Fully hidden (display:none) and given a meaningless name so browser
                  autofill never fills it in for real visitors; simple bots still do. */}
              <div hidden aria-hidden="true">
                <input name="lq_trap" tabIndex={-1} autoComplete="off" defaultValue="" />
              </div>
            </div>
            <label className="lqw-consent">
              <input type="checkbox" name="consent" required />
              <span>I&apos;m happy for Les Quis to contact me by email or phone about this enquiry.</span>
            </label>
            {formError && (
              <p className="lqw-error" role="alert">
                {formError}
              </p>
            )}
            <div className="lqw-actions">
              <button type="submit" className="lqw-submit" disabled={submitting}>
                {submitting ? "Sending…" : selected.bookable ? "Send enquiry" : "Join the waitlist"}
              </button>
              <p>An enquiry doesn&apos;t reserve places. We reply within 24 hours.</p>
            </div>
          </form>
        </section>
      )}
    </div>
  );
}

"use client";

import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PublicCalendar, PublicWeek } from "@/lib/public/calendar";

type Lake = "draw" | "bay" | "elf" | "elf_exclusive" | "bay_exclusive";
type Step = 1 | 2 | 3;

const LAKES: Array<{ value: Lake; title: string; text: string }> = [
  { value: "draw", title: "Old, Long & Elf", text: "Our main lakes. Swims are drawn on arrival day." },
  { value: "elf", title: "Elf Lake", text: "A guaranteed swim on Elf, shared with other anglers." },
  { value: "bay", title: "Bay Lake", text: "Our separate, quieter lake, shared with other anglers." },
  { value: "elf_exclusive", title: "Elf Lake to yourselves", text: "Book the whole of Elf Lake for your group." },
  { value: "bay_exclusive", title: "Bay Lake to yourselves", text: "Book the whole of Bay Lake for your group." },
];
const LAKE_SHORT: Record<Lake, string> = {
  draw: "Old, Long & Elf",
  bay: "Bay Lake",
  elf: "Elf Lake",
  elf_exclusive: "Elf Lake (exclusive)",
  bay_exclusive: "Bay Lake (exclusive)",
};

const PACKAGES = {
  full_package: { short: "Coach & ferry", long: "Full holiday package: coach, ferry and food included" },
  self_drive: { short: "Self drive", long: "Self drive: make your own way, food package optional" },
} as const;

const LIMITS = { anglers: [1, 10], nonAnglers: [0, 4] } as const;
const PHONE = "+44 (0)7711 594854";
const PHONE_HREF = "tel:+447711594854";

const gbp = (pence: number) =>
  new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP", maximumFractionDigits: 0 }).format(pence / 100);
const d = (iso: string) => new Date(`${iso}T00:00:00Z`);
const fmt = (iso: string, o: Intl.DateTimeFormatOptions) => d(iso).toLocaleDateString("en-GB", { ...o, timeZone: "UTC" });
const longDate = (iso: string) => fmt(iso, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
const shortDate = (iso: string) => `${fmt(iso, { weekday: "short" })} ${fmt(iso, { day: "numeric", month: "short" })}`;
const monthLabel = (iso: string) => fmt(iso, { month: "long", year: "numeric" });
const plus7 = (iso: string) => {
  const x = d(iso);
  x.setUTCDate(x.getUTCDate() + 7);
  return x.toISOString().slice(0, 10);
};
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const partyText = (a: number, n: number) => plural(a, "angler") + (n ? ` + ${plural(n, "non-angler")}` : "");

function newKey() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/** Ad attribution passed in by /embed.js (in the URL hash), or UTM tags on a direct link. */
function readAttribution(): Record<string, string> | undefined {
  try {
    const out: Record<string, string> = {};
    const hash = new URLSearchParams(window.location.hash.slice(1)).get("a");
    if (hash) Object.assign(out, JSON.parse(hash));
    const q = new URLSearchParams(window.location.search);
    for (const k of ["fbclid", "gclid", "utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"]) {
      const v = q.get(k);
      if (v && !out[k]) out[k] = v;
    }
    if (!out.page && window.parent === window) out.page = window.location.href;
    return Object.keys(out).length ? out : undefined;
  } catch {
    return undefined;
  }
}

const inFrame = () => typeof window !== "undefined" && window.parent !== window;
function post(msg: Record<string, unknown>) {
  if (inFrame()) window.parent.postMessage(msg, "*");
}

/** Tell the embedding page how tall we are, so the iframe never scrolls. */
function useReportHeight(ref: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!ref.current || !inFrame()) return;
    const send = () => post({ type: "lq-widget-height", height: Math.ceil(ref.current!.getBoundingClientRect().height) + 2 });
    const ro = new ResizeObserver(send);
    ro.observe(ref.current);
    send();
    return () => ro.disconnect();
  }, [ref]);
}

function scrollToTop() {
  if (inFrame()) post({ type: "lq-widget-scroll" });
  else window.scrollTo({ top: 0, behavior: "smooth" });
}

/* ---------------------------------------------------------------------------------- */

export function BookingWidget({ trackingEnabled = false, ga4Server = false }: { trackingEnabled?: boolean; ga4Server?: boolean }) {
  const root = useRef<HTMLDivElement>(null);
  useReportHeight(root);

  const [step, setStep] = useState<Step>(1);
  const [anglers, setAnglers] = useState(2);
  const [nonAnglers, setNonAnglers] = useState(0);
  const [lake, setLake] = useState<Lake>("draw");
  const [calendar, setCalendar] = useState<PublicCalendar | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [onlyBookable, setOnlyBookable] = useState(false);
  const [selected, setSelected] = useState<PublicWeek | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [done, setDone] = useState<{ waitlist: boolean; week: PublicWeek; email: string } | null>(null);
  const startedAt = useRef(0);
  const idempotencyKey = useRef("");
  const attribution = useRef<Record<string, string> | undefined>(undefined);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    startedAt.current = Date.now();
    idempotencyKey.current = newKey();
    attribution.current = readAttribution();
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
      setLoadError((e as Error).message || `We couldn't load the calendar. Please call us on ${PHONE}.`);
    } finally {
      setLoading(false);
    }
  }, [anglers, nonAnglers, lake]);

  useEffect(() => {
    const t = setTimeout(load, 150);
    return () => clearTimeout(t);
  }, [load]);

  function goTo(next: Step) {
    setStep(next);
    setFormError(null);
    scrollToTop();
    requestAnimationFrame(() => heading.current?.focus({ preventScroll: true }));
  }

  const months = useMemo(() => {
    const groups = new Map<string, PublicWeek[]>();
    for (const w of calendar?.weeks ?? []) {
      if (onlyBookable && !w.bookable) continue;
      const key = w.date.slice(0, 7);
      groups.set(key, [...(groups.get(key) ?? []), w]);
    }
    return [...groups.entries()];
  }, [calendar, onlyBookable]);

  const bookableCount = calendar?.weeks.filter((w) => w.bookable).length ?? 0;
  const estimate = selected && calendar ? calendar.estimates[`${selected.date.slice(0, 4)}:${selected.packageType}`] : undefined;
  const partyOk = !!calendar && calendar.partyValid && !loadError;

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
          attribution: attribution.current,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Please check the form and try again.");
      // Lets lesquis.com fire its Meta Pixel "Lead" with the same event ID as our server.
      post({
        type: "lq-lead",
        eventId: idempotencyKey.current,
        waitlist: !!data.waitlist,
        ga4Server,
        value: estimate ? estimate.totalPence / 100 : undefined,
      });
      setDone({ waitlist: data.waitlist, week: selected, email: String(fd.get("email") ?? "") });
      scrollToTop();
    } catch (err) {
      setFormError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  function startAgain() {
    setDone(null);
    setSelected(null);
    setStep(1);
    idempotencyKey.current = newKey();
    startedAt.current = Date.now();
    load();
    scrollToTop();
  }

  /* ---------- Done ---------- */
  if (done) {
    return (
      <div ref={root} className="lqw">
        <section className="lqw-card lqw-done" aria-live="polite">
          <div className="lqw-tick" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="28" height="28">
              <path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
          <h2>{done.waitlist ? "You're on the waitlist" : "Thank you, your enquiry is with us"}</h2>
          <p className="lqw-lead">
            {done.waitlist ? "We've noted your interest in the week of " : "We've received your enquiry for the week of "}
            <strong>{longDate(done.week.date)}</strong>
            {done.email && (
              <>
                {" "}and sent a copy to <strong>{done.email}</strong>
              </>
            )}
            .
          </p>
          <h3>What happens next</h3>
          <ol className="lqw-next">
            {done.waitlist ? (
              <>
                <li>If space opens up for your party that week, we&apos;ll contact you straight away.</li>
                <li>We may also suggest nearby weeks that do have space.</li>
              </>
            ) : (
              <>
                <li>We&apos;ll call or email you within 24 hours to talk through your trip.</li>
                <li>Once everything&apos;s agreed, we&apos;ll send a secure link to pay your deposit.</li>
                <li>Your places are secured as soon as the deposit is paid.</li>
              </>
            )}
          </ol>
          <p className="lqw-muted">
            Questions in the meantime? Call us on <a href={PHONE_HREF}>{PHONE}</a>.
          </p>
          <button type="button" className="lqw-btn lqw-btn-ghost" onClick={startAgain}>
            Make another enquiry
          </button>
        </section>
      </div>
    );
  }

  /* ---------- Steps ---------- */
  return (
    <div ref={root} className="lqw">
      <Progress step={step} canGo={(s) => s < step || (s === 2 && partyOk) || (s === 3 && !!selected)} onGo={goTo} />

      {step === 1 && (
        <section className="lqw-card" aria-labelledby="lqw-h1">
          <h2 id="lqw-h1" ref={heading} tabIndex={-1}>
            Who&apos;s coming?
          </h2>
          <div className="lqw-counters">
            <Counter
              label="Anglers"
              hint="Everyone who'll be fishing"
              value={anglers}
              min={LIMITS.anglers[0]}
              max={LIMITS.anglers[1]}
              onChange={setAnglers}
            />
            <Counter
              label="Non-anglers"
              hint="Partners or friends coming along"
              value={nonAnglers}
              min={LIMITS.nonAnglers[0]}
              max={LIMITS.nonAnglers[1]}
              onChange={setNonAnglers}
            />
          </div>
          <p className="lqw-muted lqw-small">
            Bigger group? Call us on <a href={PHONE_HREF}>{PHONE}</a>.
          </p>

          <h2 className="lqw-h2-gap">Where would you like to fish?</h2>
          <div className="lqw-lakes" role="radiogroup" aria-label="Where would you like to fish?">
            {LAKES.map((o) => (
              <label key={o.value} className={`lqw-lake ${o.value === "draw" ? "is-main" : ""} ${lake === o.value ? "is-on" : ""}`}>
                <input type="radio" name="lake" value={o.value} checked={lake === o.value} onChange={() => setLake(o.value)} />
                <span className="lqw-lake-dot" aria-hidden="true" />
                <span>
                  <span className="lqw-lake-title">{o.title}</span>
                  <span className="lqw-lake-text">{o.text}</span>
                </span>
              </label>
            ))}
          </div>

          {calendar && !calendar.partyValid && (
            <p className="lqw-note lqw-note-warn" role="status">
              {calendar.partyMessage}
            </p>
          )}
          {loadError && (
            <p className="lqw-error" role="alert">
              {loadError}
            </p>
          )}

          <div className="lqw-footer">
            <p className="lqw-muted lqw-small" aria-live="polite">
              {loading
                ? "Checking dates…"
                : partyOk
                  ? bookableCount
                    ? `${plural(bookableCount, "week")} available for ${partyText(anglers, nonAnglers)}.`
                    : "No weeks currently free for this party, but you can join a waitlist."
                  : ""}
            </p>
            <button type="button" className="lqw-btn" disabled={!partyOk || loading} onClick={() => goTo(2)}>
              See available weeks <Arrow />
            </button>
          </div>
        </section>
      )}

      {step === 2 && (
        <section className="lqw-card" aria-labelledby="lqw-h2" aria-busy={loading}>
          <div className="lqw-head">
            <h2 id="lqw-h2" ref={heading} tabIndex={-1}>
              Choose your week
            </h2>
            <Chips anglers={anglers} nonAnglers={nonAnglers} lake={lake} onChange={() => goTo(1)} />
          </div>
          <p className="lqw-muted">
            Every holiday runs <strong>Saturday to Saturday</strong>. Tap a week to continue.
          </p>

          <div className="lqw-toolbar">
            <div className="lqw-legend" aria-hidden="true">
              <span>
                <i className="is-open" /> Bookable
              </span>
              <span>
                <i className="is-full" /> Not available
              </span>
            </div>
            <label className="lqw-toggle">
              <input type="checkbox" checked={onlyBookable} onChange={(e) => setOnlyBookable(e.target.checked)} />
              <span>Only show bookable weeks</span>
            </label>
          </div>

          {loadError ? (
            <p className="lqw-error" role="alert">
              {loadError}
            </p>
          ) : calendar && calendar.weeks.length === 0 && !loading ? (
            <p className="lqw-note">
              Dates for the next season aren&apos;t open yet. Call us on <a href={PHONE_HREF}>{PHONE}</a> and we&apos;ll let you
              know as soon as they are.
            </p>
          ) : months.length === 0 && !loading ? (
            <p className="lqw-note">
              No weeks are free for your party right now.{" "}
              <button type="button" className="lqw-link" onClick={() => setOnlyBookable(false)}>
                Show all weeks
              </button>{" "}
              to join a waitlist, or{" "}
              <button type="button" className="lqw-link" onClick={() => goTo(1)}>
                try a different lake
              </button>
              .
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
                          onClick={() => {
                            setSelected(w);
                            goTo(3);
                          }}
                          aria-label={`${longDate(w.date)}, ${PACKAGES[w.packageType].short}, ${w.bookable ? "bookable" : "not available, join the waitlist"}`}
                        >
                          <span className="lqw-day-num">{d(w.date).getUTCDate()}</span>
                          <span className="lqw-day-pkg">{PACKAGES[w.packageType].short}</span>
                          <span className="lqw-day-state">{w.bookable ? "Bookable" : "Not available"}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="lqw-footer">
            <button type="button" className="lqw-btn lqw-btn-ghost" onClick={() => goTo(1)}>
              <Arrow back /> Back
            </button>
          </div>
        </section>
      )}

      {step === 3 && selected && (
        <section className="lqw-card" aria-labelledby="lqw-h3">
          <h2 id="lqw-h3" ref={heading} tabIndex={-1}>
            {selected.bookable ? "Your details" : "Join the waitlist"}
          </h2>

          <div className={`lqw-summary ${selected.bookable ? "" : "is-waitlist"}`}>
            <div className="lqw-summary-main">
              <p className="lqw-summary-dates">
                {shortDate(selected.date)} – {shortDate(plus7(selected.date))} {selected.date.slice(0, 4)}
              </p>
              <p className="lqw-small">{PACKAGES[selected.packageType].long}</p>
              <p className="lqw-small">
                {partyText(anglers, nonAnglers)} · {LAKE_SHORT[lake]}
              </p>
              <p className="lqw-summary-links">
                <button type="button" className="lqw-link" onClick={() => goTo(2)}>
                  Change week
                </button>
                <button type="button" className="lqw-link" onClick={() => goTo(1)}>
                  Change party
                </button>
              </p>
            </div>
            {selected.bookable && estimate ? (
              <div className="lqw-summary-price">
                <span className="lqw-small">Estimated total</span>
                <strong>{gbp(estimate.totalPence)}</strong>
                <span className="lqw-small">
                  {gbp(estimate.depositPence)} deposit, only once we&apos;ve confirmed with you
                </span>
                {estimate.foodPackagePence !== null && (
                  <span className="lqw-small">Optional food package {gbp(estimate.foodPackagePence)} pp</span>
                )}
              </div>
            ) : !selected.bookable ? (
              <div className="lqw-summary-price">
                <strong className="lqw-wait-title">This week is full for your party</strong>
                <span className="lqw-small">Leave your details and we&apos;ll contact you if space opens up.</span>
              </div>
            ) : null}
          </div>

          <form onSubmit={submit} className="lqw-form">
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
                  Anything we should know? <em>(optional)</em>
                </span>
                <textarea
                  name="message"
                  rows={3}
                  maxLength={3000}
                  placeholder="e.g. who's in your group, sharing a swim, questions about travel…"
                />
              </label>
              {/* Spam trap. Fully hidden and given a meaningless name so browser autofill never
                  fills it in for real visitors; simple bots still do. */}
              <div hidden aria-hidden="true">
                <input name="lq_trap" tabIndex={-1} autoComplete="off" defaultValue="" />
              </div>
            </div>
            <label className="lqw-consent">
              <input type="checkbox" name="consent" required />
              <span>I&apos;m happy for Les Quis to contact me by email or phone about this enquiry.</span>
            </label>
            {(trackingEnabled || ga4Server) && (
              <p className="lqw-muted lqw-tiny">
                To measure our adverts we record that an enquiry was made with {trackingEnabled && ga4Server ? "Meta (Facebook) and Google Analytics" : trackingEnabled ? "Meta (Facebook)" : "Google Analytics"}
                {trackingEnabled ? ", sharing a scrambled (hashed) copy of your email and phone number with Meta that can't be read back as your details" : ""}.
              </p>
            )}
            {formError && (
              <p className="lqw-error" role="alert">
                {formError}
              </p>
            )}
            <div className="lqw-footer">
              <button type="button" className="lqw-btn lqw-btn-ghost" onClick={() => goTo(2)}>
                <Arrow back /> Back
              </button>
              <button type="submit" className="lqw-btn lqw-btn-cta" disabled={submitting}>
                {submitting ? "Sending…" : selected.bookable ? "Send my enquiry" : "Join the waitlist"}
              </button>
            </div>
            <p className="lqw-muted lqw-small lqw-reassure">
              No payment now. An enquiry doesn&apos;t commit you to anything, and we reply within 24 hours.
            </p>
          </form>
        </section>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------------------------- */

function Progress({ step, canGo, onGo }: { step: Step; canGo: (s: Step) => boolean; onGo: (s: Step) => void }) {
  const steps: Array<[Step, string]> = [
    [1, "Your party"],
    [2, "Your week"],
    [3, "Your details"],
  ];
  return (
    <nav className="lqw-progress" aria-label="Enquiry steps">
      <ol>
        {steps.map(([n, label]) => {
          const state = n === step ? "is-current" : n < step ? "is-done" : "";
          return (
            <li key={n} className={state}>
              <button type="button" disabled={n === step || !canGo(n)} onClick={() => onGo(n)} aria-current={n === step ? "step" : undefined}>
                <span className="lqw-progress-num" aria-hidden="true">
                  {n < step ? "✓" : n}
                </span>
                <span className="lqw-progress-label">{label}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

function Counter(p: { label: string; hint: string; value: number; min: number; max: number; onChange: (n: number) => void }) {
  return (
    <div className="lqw-counter" role="group" aria-label={p.label}>
      <div>
        <div className="lqw-counter-label">{p.label}</div>
        <div className="lqw-muted lqw-small">{p.hint}</div>
      </div>
      <div className="lqw-counter-ctrl">
        <button type="button" aria-label={`Fewer ${p.label.toLowerCase()}`} disabled={p.value <= p.min} onClick={() => p.onChange(p.value - 1)}>
          −
        </button>
        <output aria-live="polite">{p.value}</output>
        <button type="button" aria-label={`More ${p.label.toLowerCase()}`} disabled={p.value >= p.max} onClick={() => p.onChange(p.value + 1)}>
          +
        </button>
      </div>
    </div>
  );
}

function Chips({ anglers, nonAnglers, lake, onChange }: { anglers: number; nonAnglers: number; lake: Lake; onChange: () => void }) {
  return (
    <p className="lqw-chips">
      <span className="lqw-chip">{partyText(anglers, nonAnglers)}</span>
      <span className="lqw-chip">{LAKE_SHORT[lake]}</span>
      <button type="button" className="lqw-link" onClick={onChange}>
        Change
      </button>
    </p>
  );
}

function Arrow({ back = false }: { back?: boolean }) {
  return (
    <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" style={back ? { transform: "scaleX(-1)" } : undefined}>
      <path d="M4 10h11m-4-4.5L15.5 10 11 14.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

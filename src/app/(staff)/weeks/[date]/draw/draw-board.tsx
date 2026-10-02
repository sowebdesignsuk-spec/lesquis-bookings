"use client";

import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore, useTransition } from "react";
import type { ActionState } from "@/lib/action-state";
import {
  assignSwimAction,
  drawRandomAction,
  recordDrawnAction,
  resetDrawAction,
  resetWholeDrawAction,
  undoDrawnAction,
} from "@/lib/draw/actions";
import { allowedLakes, type DrawGroup, LAKE_NAMES, type SwimLake } from "@/lib/draw/rules";
import { cx } from "@/components/ui";

interface Angler {
  passengerId: string;
  name: string;
  reference: string;
  group: DrawGroup;
  drawPosition: number | null;
  swimId: string | null;
}
interface Swim {
  id: string;
  name: string;
  lake: SwimLake;
}

export function DrawBoard(props: {
  arrivalDate: string;
  swims: Swim[];
  ordered: Angler[];
  unordered: Angler[];
  elf: Angler[];
  bay: Angler[];
  ctx: { elfExclusive: boolean; freeElf: number; elfWaiting: number };
}) {
  const { arrivalDate, swims, ordered, unordered, elf, bay, ctx } = props;
  const router = useRouter();
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<ActionState | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [confirmResetAll, setConfirmResetAll] = useState(false);
  // Until the page is interactive, taps would do nothing — so show everything as not ready yet.
  const ready = useSyncExternalStore(
    () => () => {},
    () => true, // in the browser, once interactive
    () => false, // server render
  );
  const busy = pending || !ready;

  const all = [...ordered, ...unordered, ...elf, ...bay];
  const holder = new Map(all.filter((a) => a.swimId).map((a) => [a.swimId!, a]));
  const nextToPick = ordered.find((a) => !a.swimId) ?? null;

  function act(fn: () => Promise<ActionState>) {
    setMessage(null);
    start(async () => {
      try {
        const r = await fn(); // the server action refreshes this page itself
        if (!r.ok) {
          setMessage(r);
          router.refresh(); // someone else may have changed the draw: show the latest
        }
      } catch {
        setMessage({ ok: false, message: "That didn't save — the connection dropped. Please tap again." });
      }
    });
  }

  function options(a: Angler) {
    const ownIsElf = a.swimId ? swims.find((s) => s.id === a.swimId)?.lake === "elf" : false;
    const lakes = allowedLakes(a.group, { ...ctx, freeElf: ctx.freeElf + (a.group !== "elf" && ownIsElf ? 1 : 0) });
    return swims.filter((s) => lakes.includes(s.lake) && (!holder.has(s.id) || s.id === a.swimId));
  }

  function SwimSelect({ a, highlight }: { a: Angler; highlight?: boolean }) {
    const opts = options(a);
    const lakes = [...new Set(opts.map((s) => s.lake))];
    return (
      <select
        aria-label={`Swim for ${a.name}`}
        value={a.swimId ?? ""}
        disabled={busy}
        onChange={(e) => act(() => assignSwimAction(arrivalDate, a.passengerId, e.target.value || null))}
        className={cx(
          "w-full rounded-xl border bg-surface px-3 py-2.5 text-base font-semibold sm:w-56",
          highlight ? "border-accent ring-2 ring-accent/30" : "border-line",
        )}
      >
        <option value="">{a.swimId ? "— Clear swim —" : "Choose swim…"}</option>
        {lakes.map((lake) => (
          <optgroup key={lake} label={LAKE_NAMES[lake]}>
            {opts
              .filter((s) => s.lake === lake)
              .map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
          </optgroup>
        ))}
      </select>
    );
  }

  const section = "rounded-2xl border border-line bg-surface p-4 shadow-sm sm:p-6";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <p className="text-sm text-muted">{!ready ? "Loading…" : pending ? "Saving…" : "Changes save as you tap."}</p>
        {confirmResetAll ? (
          <span className="flex flex-wrap items-center gap-2 rounded-xl border border-accent/40 bg-accent/5 px-3 py-2 text-sm">
            Clear the draw order <strong>and every swim</strong> for this week?
            <button
              type="button"
              onClick={() => {
                setConfirmResetAll(false);
                act(() => resetWholeDrawAction(arrivalDate));
              }}
              className="rounded-lg bg-accent px-3 py-1.5 font-bold text-white"
            >
              Yes, reset
            </button>
            <button type="button" onClick={() => setConfirmResetAll(false)} className="font-semibold text-muted underline">
              Cancel
            </button>
          </span>
        ) : (
          <button
            type="button"
            disabled={busy || all.every((a) => a.drawPosition === null && !a.swimId)}
            onClick={() => setConfirmResetAll(true)}
            className="rounded-full border border-accent/50 px-4 py-2 text-sm font-semibold text-accent hover:bg-accent/5 disabled:opacity-40"
          >
            Reset draw
          </button>
        )}
      </div>

      {message && !message.ok && (
        <p role="alert" className="rounded-xl bg-accent/10 p-3 text-sm font-semibold text-accent">
          {message.message}
        </p>
      )}

      {/* 1. The hat */}
      {(ordered.length > 0 || unordered.length > 0) && (
        <section className={section}>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-lg">1. Draw order — Old, Long &amp; Elf</h2>
            <span className="text-sm text-muted">
              {ordered.length} of {ordered.length + unordered.length} drawn
            </span>
          </div>
          {unordered.length > 0 ? (
            <>
              <p className="mt-1 text-sm text-muted">Tap each name as it comes out of the hat.</p>
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                {unordered.map((a) => (
                  <button
                    key={a.passengerId}
                    type="button"
                    disabled={busy}
                    onClick={() => act(() => recordDrawnAction(arrivalDate, a.passengerId))}
                    className="flex items-center justify-between rounded-xl border-2 border-line bg-canvas px-4 py-3 text-left text-base font-semibold hover:border-brand active:scale-[0.99] disabled:opacity-60"
                  >
                    <span>{a.name}</span>
                    <span className="text-xs font-normal text-muted">{a.reference}</span>
                  </button>
                ))}
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => act(() => drawRandomAction(arrivalDate))}
                  className="rounded-xl border border-line px-4 py-2 text-sm font-semibold hover:bg-canvas"
                >
                  🎲 Draw the rest at random
                </button>
              </div>
            </>
          ) : (
            <p className="mt-1 text-sm text-muted">Everyone has been drawn.</p>
          )}
          {ordered.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-2 text-sm">
              <button type="button" disabled={busy} onClick={() => act(() => undoDrawnAction(arrivalDate))} className="font-semibold text-brand underline">
                Undo last name
              </button>
              <span className="text-muted">·</span>
              {confirmReset ? (
                <span>
                  Clear the whole draw and the swims picked?{" "}
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmReset(false);
                      act(() => resetDrawAction(arrivalDate));
                    }}
                    className="font-semibold text-accent underline"
                  >
                    Yes, start again
                  </button>{" "}
                  <button type="button" onClick={() => setConfirmReset(false)} className="text-muted underline">
                    Cancel
                  </button>
                </span>
              ) : (
                <button type="button" onClick={() => setConfirmReset(true)} className="font-semibold text-muted underline">
                  Start the draw again
                </button>
              )}
            </div>
          )}
        </section>
      )}

      {/* 2. Picking swims */}
      {ordered.length > 0 && (
        <section className={section}>
          <h2 className="text-lg">2. Pick swims in draw order</h2>
          {nextToPick && (
            <p className="mt-1 text-sm">
              Next to pick: <strong className="text-accent">#{nextToPick.drawPosition} {nextToPick.name}</strong>
            </p>
          )}
          <ol className="mt-3 divide-y divide-line">
            {ordered.map((a) => (
              <li
                key={a.passengerId}
                className={cx("flex flex-wrap items-center gap-3 py-3", nextToPick?.passengerId === a.passengerId && "rounded-xl bg-accent/5 px-2")}
              >
                <span className="grid size-9 shrink-0 place-items-center rounded-full bg-brand text-sm font-bold text-white">{a.drawPosition}</span>
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{a.name}</span>
                  <span className="text-xs text-muted">{a.reference}</span>
                </span>
                <SwimSelect a={a} highlight={nextToPick?.passengerId === a.passengerId} />
              </li>
            ))}
          </ol>
        </section>
      )}

      {/* Elf and Bay */}
      {[
        { title: ctx.elfExclusive ? "Elf Lake (exclusive)" : "Elf Lake — guaranteed swims", list: elf },
        { title: "Bay Lake", list: bay },
      ]
        .filter((g) => g.list.length)
        .map((g) => (
          <section key={g.title} className={section}>
            <h2 className="text-lg">{g.title}</h2>
            <ul className="mt-2 divide-y divide-line">
              {g.list.map((a) => (
                <li key={a.passengerId} className="flex flex-wrap items-center gap-3 py-3">
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold">{a.name}</span>
                    <span className="text-xs text-muted">{a.reference}</span>
                  </span>
                  <SwimSelect a={a} />
                </li>
              ))}
            </ul>
          </section>
        ))}

      {all.length === 0 && <p className="rounded-xl bg-canvas p-4 text-sm text-muted">No active bookings this week.</p>}

      {/* The board */}
      <section className={section}>
        <div className="flex items-baseline justify-between">
          <h2 className="text-lg">Swims</h2>
          <button type="button" onClick={() => window.print()} className="text-sm font-semibold text-brand underline print:hidden">
            Print
          </button>
        </div>
        <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {(["old", "long", "elf", "bay"] as SwimLake[]).map((lake) => (
            <div key={lake}>
              <h3 className="text-sm font-bold text-brand">{LAKE_NAMES[lake]}</h3>
              <ul className="mt-1 space-y-1 text-sm">
                {swims
                  .filter((s) => s.lake === lake)
                  .map((s) => (
                    <li key={s.id} className="flex justify-between gap-2 rounded-lg bg-canvas px-2 py-1">
                      <span className="font-semibold">{s.name}</span>
                      <span className={holder.has(s.id) ? "truncate" : "text-muted"}>{holder.get(s.id)?.name ?? "free"}</span>
                    </li>
                  ))}
              </ul>
            </div>
          ))}
        </div>
        <details className="mt-4 rounded-xl border border-line print:hidden">
          <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-brand">Show the lake map</summary>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/lake-map.webp" alt="Map of Old, Long, Elf and Bay lakes with numbered swims" width={550} height={650} className="mx-auto h-auto w-full max-w-md p-3" />
        </details>
        <p className="mt-3 text-xs text-muted">Swim names can be changed in Settings → Swims.</p>
      </section>
    </div>
  );
}

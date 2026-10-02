import { DEFAULT_CAPACITY } from "@/lib/capacity/engine";

/**
 * Temporary landing page for Phase 1. Replaced by the staff sign-in and
 * "Today" screen once authentication is built.
 */
export default function Home() {
  const c = DEFAULT_CAPACITY;
  return (
    <main className="flex flex-1 items-center justify-center p-6">
      <div className="w-full max-w-xl rounded-2xl border border-line bg-surface p-8 shadow-sm">
        <p className="text-sm font-semibold uppercase tracking-wide text-accent">Les Quis</p>
        <h1 className="mt-2 text-3xl text-ink">Bookings</h1>
        <p className="mt-3 text-muted">
          The new back-office booking system is being set up. Phase 1 — foundation.
        </p>
        <dl className="mt-6 grid grid-cols-2 gap-3 text-sm">
          <div className="rounded-xl bg-canvas p-3">
            <dt className="text-muted">Draw (Old, Long, Elf)</dt>
            <dd className="text-lg font-bold">{c.drawPool} anglers</dd>
          </div>
          <div className="rounded-xl bg-canvas p-3">
            <dt className="text-muted">Bay</dt>
            <dd className="text-lg font-bold">{c.bay} anglers</dd>
          </div>
        </dl>
        <span className="mt-6 inline-block rounded-[var(--radius-pill)] bg-brand px-4 py-2 text-sm font-semibold text-white">
          Staff sign-in coming next
        </span>
      </div>
    </main>
  );
}

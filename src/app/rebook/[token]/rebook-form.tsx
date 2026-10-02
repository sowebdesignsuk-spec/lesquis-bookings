"use client";

import { useActionState, useState } from "react";
import { type RebookState, rebookAction } from "./actions";

function Stepper({ name, label, value, min, max, onChange }: { name: string; label: string; value: number; min: number; max: number; onChange: (n: number) => void }) {
  return (
    <div className="flex items-center justify-between rounded-xl border border-line px-4 py-3">
      <span className="font-semibold">{label}</span>
      <span className="flex items-center gap-2">
        <button type="button" aria-label={`Fewer ${label.toLowerCase()}`} disabled={value <= min} onClick={() => onChange(value - 1)} className="size-9 rounded-full border border-line bg-canvas text-lg font-bold text-brand disabled:opacity-40">
          −
        </button>
        <output className="w-6 text-center text-lg font-extrabold">{value}</output>
        <button type="button" aria-label={`More ${label.toLowerCase()}`} disabled={value >= max} onClick={() => onChange(value + 1)} className="size-9 rounded-full border border-line bg-canvas text-lg font-bold text-brand disabled:opacity-40">
          +
        </button>
      </span>
      <input type="hidden" name={name} value={value} />
    </div>
  );
}

export function RebookForm({ token, anglers, nonAnglers, label }: { token: string; anglers: number; nonAnglers: number; label: string }) {
  const [state, action, pending] = useActionState<RebookState, FormData>(rebookAction, {});
  const [a, setA] = useState(anglers);
  const [n, setN] = useState(nonAnglers);
  return (
    <form action={action} className="mt-5 space-y-3">
      <input type="hidden" name="token" value={token} />
      <p className="text-sm font-semibold">Who&apos;s coming this time?</p>
      <Stepper name="anglers" label="Anglers" value={a} min={1} max={10} onChange={setA} />
      <Stepper name="nonAnglers" label="Non-anglers" value={n} min={0} max={4} onChange={setN} />
      <label className="block text-sm">
        <span className="font-semibold">
          Anything to tell us? <span className="font-normal text-muted">(optional)</span>
        </span>
        <textarea name="message" rows={3} maxLength={2000} className="mt-1 w-full rounded-xl border border-line px-3 py-2" placeholder="e.g. same swims if possible, one new angler joining…" />
      </label>
      {state.error && <p className="rounded-xl bg-accent/10 p-3 text-sm text-accent">{state.error}</p>}
      <button type="submit" disabled={pending} className="w-full rounded-[15px] bg-accent px-5 py-3 font-bold text-white hover:opacity-90 disabled:opacity-60">
        {pending ? "Sending…" : label}
      </button>
      <p className="text-center text-xs text-muted">No payment now. We&apos;ll be in touch to confirm and send the deposit details.</p>
    </form>
  );
}

"use client";

import { useActionState } from "react";
import { payByCard, type PayState } from "./actions";

export function PayButton({ token, label }: { token: string; label: string }) {
  const [state, action, pending] = useActionState<PayState, FormData>(payByCard, {});
  return (
    <form action={action}>
      <input type="hidden" name="token" value={token} />
      <button
        type="submit"
        disabled={pending}
        className="w-full rounded-[var(--radius-pill)] bg-accent px-6 py-3 text-base font-bold text-white hover:opacity-90 disabled:opacity-60"
      >
        {pending ? "Opening secure payment…" : label}
      </button>
      {state.error && (
        <p role="alert" className="mt-3 rounded-xl bg-accent/10 px-4 py-3 text-sm text-accent">
          {state.error}
        </p>
      )}
    </form>
  );
}

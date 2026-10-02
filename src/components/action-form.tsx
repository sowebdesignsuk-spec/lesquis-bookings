"use client";

import { type FormEvent, type ReactNode, startTransition, useActionState } from "react";
import type { ActionState } from "@/lib/action-state";
import { Button, cx } from "./ui";

/**
 * A form wired to a Server Action that shows a saved/error message inline.
 * Fields are passed as children (they can be server-rendered).
 *
 * Submits via onSubmit rather than the `action` prop so React does NOT reset the
 * form afterwards — if the server says "that doesn't fit", staff keep what they typed.
 */
export function ActionForm({
  action,
  children,
  submitLabel = "Save",
  className,
  inline = false,
  variant,
}: {
  action: (prev: ActionState, formData: FormData) => Promise<ActionState>;
  children: ReactNode;
  submitLabel?: string;
  className?: string;
  inline?: boolean;
  variant?: "primary" | "secondary" | "danger";
}) {
  const [state, formAction, pending] = useActionState(action, {});

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    startTransition(() => formAction(fd));
  }

  return (
    <form onSubmit={onSubmit} className={cx(inline ? "flex flex-wrap items-center gap-2" : "space-y-4", className)}>
      {children}
      <div className={cx("flex items-center gap-3", !inline && "pt-1")}>
        <Button type="submit" disabled={pending} variant={variant ?? (inline ? "secondary" : "primary")}>
          {pending ? "Saving…" : submitLabel}
        </Button>
        {state.message && !pending && (
          <span role="status" className={cx("text-sm", state.ok ? "text-ok" : "text-accent")}>
            {state.message}
          </span>
        )}
      </div>
      {state.copy && !pending && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl bg-canvas p-2">
          <input readOnly value={state.copy} onFocus={(e) => e.currentTarget.select()} className="min-w-0 flex-1 bg-transparent px-2 py-1 text-sm text-ink outline-none" aria-label="Link to copy" />
          <button type="button" onClick={() => navigator.clipboard?.writeText(state.copy!)} className="rounded-lg px-3 py-1 text-sm font-semibold text-brand hover:bg-surface">
            Copy
          </button>
        </div>
      )}
    </form>
  );
}

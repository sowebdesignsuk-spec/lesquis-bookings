"use client";

import { type ReactNode, useActionState } from "react";
import type { ActionState } from "@/lib/settings/actions";
import { Button, cx } from "./ui";

/**
 * A form wired to a Server Action that shows a saved/error message inline.
 * Fields are passed as children (they can be server-rendered).
 */
export function ActionForm({
  action,
  children,
  submitLabel = "Save",
  className,
  inline = false,
}: {
  action: (prev: ActionState, formData: FormData) => Promise<ActionState>;
  children: ReactNode;
  submitLabel?: string;
  className?: string;
  inline?: boolean;
}) {
  const [state, formAction, pending] = useActionState(action, {});
  return (
    <form action={formAction} className={cx(inline ? "flex flex-wrap items-center gap-2" : "space-y-4", className)}>
      {children}
      <div className={cx("flex items-center gap-3", !inline && "pt-1")}>
        <Button type="submit" disabled={pending} variant={inline ? "secondary" : "primary"}>
          {pending ? "Saving…" : submitLabel}
        </Button>
        {state.message && (
          <span role="status" className={cx("text-sm", state.ok ? "text-ok" : "text-accent")}>
            {state.message}
          </span>
        )}
      </div>
    </form>
  );
}

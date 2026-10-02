"use client";

import { useActionState } from "react";
import { requestSignInLink, type RequestLinkState } from "@/lib/auth/actions";
import { Button, Input, Label, Notice } from "@/components/ui";

const initial: RequestLinkState = { status: "idle" };

export function LoginForm() {
  const [state, action, pending] = useActionState(requestSignInLink, initial);

  return (
    <form action={action} className="mt-6 space-y-4">
      <label className="block">
        <Label>Email address</Label>
        <Input name="email" type="email" autoComplete="email" required autoFocus placeholder="you@lesquis.com" />
      </label>
      <Button type="submit" disabled={pending} className="w-full">
        {pending ? "Sending…" : "Send sign-in link"}
      </Button>

      {state.status === "error" && <Notice tone="error">{state.message}</Notice>}
      {state.status === "sent" && (
        <Notice tone="ok">
          {state.message}
          {state.devLink && (
            <a href={state.devLink} className="mt-2 block break-all font-semibold text-brand underline">
              Open sign-in link
            </a>
          )}
        </Notice>
      )}
    </form>
  );
}

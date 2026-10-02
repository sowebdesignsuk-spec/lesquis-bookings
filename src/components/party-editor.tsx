"use client";

import { type KeyboardEvent, useEffect, useState, useTransition } from "react";
import type { ActionState } from "@/lib/action-state";
import { cx, Input } from "./ui";

type Kind = "angler" | "nonAngler";

/**
 * Edit the party: lead angler first, then other anglers, then non-anglers.
 * Names can be left blank (shown as "TBC") and completed later.
 * Submits as repeated `angler` and `nonAngler` fields with the surrounding form.
 *
 * With `onSave`, names are also saved as you go (e.g. on an enquiry, before the booking
 * exists): each changed row gets its own Save button, and Enter saves instead of
 * submitting the surrounding form.
 */
export function PartyEditor({
  initialAnglers,
  initialNonAnglers,
  leadName,
  onSave,
}: {
  initialAnglers: Array<string | null>;
  initialNonAnglers: Array<string | null>;
  leadName?: string;
  onSave?: (anglers: Array<string | null>, nonAnglers: Array<string | null>) => Promise<ActionState>;
}) {
  const start = {
    anglers: initialAnglers.length ? initialAnglers.map((n) => n ?? "") : [leadName ?? ""],
    nonAnglers: initialNonAnglers.map((n) => n ?? ""),
  };
  const [anglers, setAnglers] = useState<string[]>(start.anglers);
  const [nonAnglers, setNonAnglers] = useState<string[]>(start.nonAnglers);
  const [saved, setSaved] = useState(start);
  const [justSaved, setJustSaved] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    if (!justSaved.size) return;
    const t = setTimeout(() => setJustSaved(new Set()), 2500);
    return () => clearTimeout(t);
  }, [justSaved]);

  const listOf = (kind: Kind) => (kind === "angler" ? anglers : nonAnglers);
  const savedOf = (kind: Kind) => (kind === "angler" ? saved.anglers : saved.nonAnglers);
  const rowDirty = (kind: Kind, i: number) => savedOf(kind)[i] === undefined || savedOf(kind)[i].trim() !== listOf(kind)[i].trim();
  const dirty =
    anglers.length !== saved.anglers.length ||
    nonAnglers.length !== saved.nonAnglers.length ||
    anglers.some((_, i) => rowDirty("angler", i)) ||
    nonAnglers.some((_, i) => rowDirty("nonAngler", i));

  function save() {
    if (!onSave || !dirty || pending) return;
    const snapshot = { anglers: [...anglers], nonAnglers: [...nonAnglers] };
    const changed = new Set<string>([
      ...anglers.map((_, i) => (rowDirty("angler", i) ? `angler-${i}` : "")),
      ...nonAnglers.map((_, i) => (rowDirty("nonAngler", i) ? `nonAngler-${i}` : "")),
    ]);
    changed.delete("");
    setError(null);
    startTransition(async () => {
      const r = await onSave(
        snapshot.anglers.map((n) => n.trim() || null),
        snapshot.nonAnglers.map((n) => n.trim() || null),
      );
      if (r.ok) {
        setSaved(snapshot);
        setJustSaved(changed);
      } else setError(r.message ?? "Couldn't save. Please try again.");
    });
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (onSave && e.key === "Enter") {
      e.preventDefault(); // never submit the surrounding "create booking" form by accident
      save();
    }
  }

  const row = (kind: Kind, i: number, label: string, removable: boolean) => {
    const list = listOf(kind);
    const set = kind === "angler" ? setAnglers : setNonAnglers;
    const key = `${kind}-${i}`;
    return (
      <div key={key} className="flex items-center gap-2">
        <span className="w-24 shrink-0 text-xs font-semibold text-muted">{label}</span>
        <Input
          name={kind}
          value={list[i]}
          placeholder="Name (or leave blank for TBC)"
          onChange={(e) => set(list.map((v, j) => (j === i ? e.target.value : v)))}
          onKeyDown={onKeyDown}
        />
        {onSave && (
          <span className="w-16 shrink-0 text-center">
            {rowDirty(kind, i) ? (
              <button
                type="button"
                onClick={save}
                disabled={pending}
                className="rounded-lg bg-brand px-3 py-1.5 text-xs font-bold text-white hover:bg-brand-dark disabled:opacity-60"
              >
                {pending ? "…" : "Save"}
              </button>
            ) : justSaved.has(key) ? (
              <span className="text-xs font-semibold text-ok">✓ Saved</span>
            ) : null}
          </span>
        )}
        {removable ? (
          <button
            type="button"
            onClick={() => set(list.filter((_, j) => j !== i))}
            className="rounded-lg px-2 py-1 text-sm text-muted hover:bg-canvas hover:text-accent"
            aria-label={`Remove ${label}`}
          >
            ✕
          </button>
        ) : (
          <span className="w-7 shrink-0" />
        )}
      </div>
    );
  };

  const removedOnly =
    dirty &&
    !anglers.some((_, i) => rowDirty("angler", i)) &&
    !nonAnglers.some((_, i) => rowDirty("nonAngler", i));

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <div className="flex items-baseline justify-between">
          <p className="text-sm font-bold">Anglers ({anglers.length})</p>
          <button type="button" onClick={() => setAnglers([...anglers, ""])} className="text-sm font-semibold text-brand hover:underline">
            + Add angler
          </button>
        </div>
        {anglers.map((_, i) => row("angler", i, i === 0 ? "Lead angler" : `Angler ${i + 1}`, i > 0))}
      </div>
      <div className="space-y-2">
        <div className="flex items-baseline justify-between">
          <p className="text-sm font-bold">
            Non-anglers ({nonAnglers.length}) <span className="font-normal text-muted">— don&apos;t use fishing places</span>
          </p>
          <button type="button" onClick={() => setNonAnglers([...nonAnglers, ""])} className="text-sm font-semibold text-brand hover:underline">
            + Add non-angler
          </button>
        </div>
        {nonAnglers.map((_, i) => row("nonAngler", i, `Non-angler ${i + 1}`, true))}
      </div>
      {onSave && (dirty || error) && (
        <div className={cx("flex flex-wrap items-center gap-3 rounded-xl px-3 py-2 text-sm", error ? "bg-accent/10" : "bg-warn/10")}>
          <span className={error ? "text-accent" : "text-ink"}>
            {error ?? (removedOnly ? "You've removed someone from the party." : "You have unsaved names.")}
          </span>
          {dirty && (
            <button
              type="button"
              onClick={save}
              disabled={pending}
              className="ml-auto rounded-lg bg-brand px-3 py-1.5 text-xs font-bold text-white hover:bg-brand-dark disabled:opacity-60"
            >
              {pending ? "Saving…" : `Save party (${anglers.length} angler${anglers.length === 1 ? "" : "s"}${nonAnglers.length ? `, ${nonAnglers.length} non-angler${nonAnglers.length === 1 ? "" : "s"}` : ""})`}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

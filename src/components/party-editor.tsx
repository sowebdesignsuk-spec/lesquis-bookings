"use client";

import { useState } from "react";
import { Input } from "./ui";

/**
 * Edit the party: lead angler first, then other anglers, then non-anglers.
 * Names can be left blank (shown as "TBC") and completed later.
 * Submits as repeated `angler` and `nonAngler` fields.
 */
export function PartyEditor({
  initialAnglers,
  initialNonAnglers,
  leadName,
}: {
  initialAnglers: Array<string | null>;
  initialNonAnglers: Array<string | null>;
  leadName?: string;
}) {
  const [anglers, setAnglers] = useState<string[]>(
    initialAnglers.length ? initialAnglers.map((n) => n ?? "") : [leadName ?? ""],
  );
  const [nonAnglers, setNonAnglers] = useState<string[]>(initialNonAnglers.map((n) => n ?? ""));

  const row = (
    list: string[],
    set: (v: string[]) => void,
    name: "angler" | "nonAngler",
    i: number,
    label: string,
    removable: boolean,
  ) => (
    <div key={`${name}-${i}`} className="flex items-center gap-2">
      <span className="w-24 shrink-0 text-xs font-semibold text-muted">{label}</span>
      <Input
        name={name}
        value={list[i]}
        placeholder="Name (or leave blank for TBC)"
        onChange={(e) => set(list.map((v, j) => (j === i ? e.target.value : v)))}
      />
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
        <span className="w-7" />
      )}
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <div className="flex items-baseline justify-between">
          <p className="text-sm font-bold">Anglers ({anglers.length})</p>
          <button type="button" onClick={() => setAnglers([...anglers, ""])} className="text-sm font-semibold text-brand hover:underline">
            + Add angler
          </button>
        </div>
        {anglers.map((_, i) => row(anglers, setAnglers, "angler", i, i === 0 ? "Lead angler" : `Angler ${i + 1}`, i > 0))}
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
        {nonAnglers.map((_, i) => row(nonAnglers, setNonAnglers, "nonAngler", i, `Non-angler ${i + 1}`, true))}
      </div>
    </div>
  );
}

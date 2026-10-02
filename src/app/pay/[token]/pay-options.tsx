"use client";

import { useActionState, useState } from "react";
import { type PayState, payByCard, reportTransfer } from "./actions";

export interface PayOption {
  choice: "deposit" | "full";
  amountPence: number;
  label: string;
  cardAllowed: boolean;
}

export interface BankInfo {
  accountName: string;
  bankName: string;
  sortCode: string;
  accountNumber: string;
  iban: string | null;
  bic: string | null;
  note: string | null;
}

const gbp = (p: number) => new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" }).format(p / 100);

function CopyRow({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-center justify-between gap-3 border-b border-line py-2 last:border-0">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="flex items-center gap-2">
        <span className={strong ? "font-mono text-base font-extrabold tracking-wide text-ink" : "font-semibold"}>{value}</span>
        <button
          type="button"
          onClick={() => {
            navigator.clipboard?.writeText(value.replace(/^£/, ""));
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
          className="rounded-md px-2 py-0.5 text-xs font-semibold text-brand hover:bg-canvas"
          aria-label={`Copy ${label}`}
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </dd>
    </div>
  );
}

/**
 * The choices on the pay page: how much (deposit or full) and how (bank transfer or card).
 */
export function PayOptions({
  token,
  reference,
  options,
  bank,
  stripeTest,
}: {
  token: string;
  reference: string;
  options: PayOption[];
  bank: BankInfo | null;
  stripeTest: boolean;
}) {
  const [choice, setChoice] = useState<PayOption["choice"]>(options[0].choice);
  const [method, setMethod] = useState<"bank" | "card">(bank ? "bank" : "card");
  const selected = options.find((o) => o.choice === choice) ?? options[0];
  const [cardState, cardAction, cardPending] = useActionState<PayState, FormData>(payByCard, {});
  const [bankState, bankAction, bankPending] = useActionState<PayState, FormData>(reportTransfer, {});
  const anyCard = options.some((o) => o.cardAllowed);

  return (
    <div className="space-y-5">
      {options.length > 1 && (
        <fieldset>
          <legend className="mb-2 text-sm font-bold">How much would you like to pay?</legend>
          <div className="grid gap-2">
            {options.map((o) => (
              <label
                key={o.choice}
                className={`flex cursor-pointer items-center justify-between rounded-xl border-2 px-4 py-3 text-sm ${
                  choice === o.choice ? "border-brand bg-brand/5" : "border-line"
                }`}
              >
                <span className="flex items-center gap-3">
                  <input type="radio" name="amount" checked={choice === o.choice} onChange={() => setChoice(o.choice)} className="accent-[var(--lq-blue)]" />
                  {o.label}
                </span>
                <strong className="text-base">{gbp(o.amountPence)}</strong>
              </label>
            ))}
          </div>
        </fieldset>
      )}

      {bank && anyCard && (
        <div role="tablist" aria-label="Payment method" className="grid grid-cols-2 gap-1 rounded-xl bg-canvas p-1">
          {(
            [
              ["bank", "Bank transfer"],
              ["card", "Card"],
            ] as const
          ).map(([m, label]) => (
            <button
              key={m}
              type="button"
              role="tab"
              aria-selected={method === m}
              onClick={() => setMethod(m)}
              className={`rounded-lg px-3 py-2 text-sm font-bold ${method === m ? "bg-surface text-brand shadow-sm" : "text-muted"}`}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {method === "bank" && bank && (
        <section aria-label="Pay by bank transfer">
          <p className="text-sm">
            Send <strong>{gbp(selected.amountPence)}</strong> from your bank app or online banking to:
          </p>
          <dl className="mt-3 rounded-xl border border-line px-4">
            <CopyRow label="Account name" value={bank.accountName} />
            <CopyRow label="Sort code" value={bank.sortCode} />
            <CopyRow label="Account number" value={bank.accountNumber} />
            {bank.iban && <CopyRow label="IBAN (from abroad)" value={bank.iban} />}
            {bank.bic && <CopyRow label="BIC / SWIFT" value={bank.bic} />}
            <CopyRow label="Amount" value={gbp(selected.amountPence)} />
            <CopyRow label="Payment reference" value={reference} strong />
          </dl>
          <div className="mt-3 rounded-xl bg-brand/5 px-4 py-3 text-sm">
            <p className="font-bold">Please use {reference} as the payment reference.</p>
            <p className="mt-1">
              It&apos;s your booking reference and it&apos;s how we match your payment to your booking. Enter it exactly as shown,
              with no other words.{bank.note && ` ${bank.note}`}
            </p>
          </div>
          <form action={bankAction} className="mt-4">
            <input type="hidden" name="token" value={token} />
            <input type="hidden" name="choice" value={selected.choice} />
            <button
              type="submit"
              disabled={bankPending}
              className="w-full rounded-[var(--radius-pill)] bg-accent px-6 py-3 text-base font-bold text-white hover:opacity-90 disabled:opacity-60"
            >
              {bankPending ? "Letting us know…" : `I've sent ${gbp(selected.amountPence)} by bank transfer`}
            </button>
            <p className="mt-2 text-center text-xs text-muted">
              Click this once you&apos;ve made the payment. We&apos;ll check our account and email you to confirm.
            </p>
            {bankState.error && (
              <p role="alert" className="mt-3 rounded-xl bg-accent/10 px-4 py-3 text-sm text-accent">
                {bankState.error}
              </p>
            )}
          </form>
        </section>
      )}

      {(method === "card" || !bank) && (
        <section aria-label="Pay by card">
          {selected.cardAllowed ? (
            <form action={cardAction}>
              <input type="hidden" name="token" value={token} />
              <input type="hidden" name="choice" value={selected.choice} />
              <button
                type="submit"
                disabled={cardPending}
                className="w-full rounded-[var(--radius-pill)] bg-accent px-6 py-3 text-base font-bold text-white hover:opacity-90 disabled:opacity-60"
              >
                {cardPending ? "Opening secure payment…" : `Pay ${gbp(selected.amountPence)} by card`}
              </button>
              <p className="mt-2 text-center text-xs text-muted">
                You&apos;ll be taken to Stripe&apos;s secure checkout.{stripeTest && " (Test mode — no real money is taken.)"}
              </p>
              {cardState.error && (
                <p role="alert" className="mt-3 rounded-xl bg-accent/10 px-4 py-3 text-sm text-accent">
                  {cardState.error}
                </p>
              )}
            </form>
          ) : (
            <p className="rounded-xl bg-canvas px-4 py-3 text-sm">
              {bank
                ? "Card payment is available for the deposit only. Please pay this amount by bank transfer."
                : "Online payment isn't set up yet. Please call us on +44 (0)7711 594854 to pay."}
            </p>
          )}
        </section>
      )}
    </div>
  );
}

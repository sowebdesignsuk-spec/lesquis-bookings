"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { setPreparedAction } from "@/lib/bait/actions";

export function PreparedToggle({ orderId, prepared }: { orderId: string; prepared: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold">
      <input
        type="checkbox"
        checked={prepared}
        disabled={pending}
        onChange={(e) =>
          start(async () => {
            await setPreparedAction(orderId, e.target.checked);
            router.refresh();
          })
        }
        className="size-5 accent-[var(--lq-blue)]"
      />
      {prepared ? "Ready" : "Mark ready"}
    </label>
  );
}

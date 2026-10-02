import { after } from "next/server";

/**
 * Run work after the response has been sent (Next's `after`). Outside a request — e.g. when a
 * route handler is called directly in tests — it just runs in the background instead.
 */
export function later(task: () => Promise<unknown>) {
  try {
    after(task);
  } catch {
    void task().catch((e) => console.error("[later] background task failed", e));
  }
}

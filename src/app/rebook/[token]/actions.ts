"use server";

import { redirect } from "next/navigation";
import { db } from "@/db";
import { sendEmail } from "@/lib/email/send";
import { enquiryReceivedEmail } from "@/lib/email/templates";
import { dateLong, plural } from "@/lib/format";
import { RebookError, requestRebook } from "@/lib/rebook/service";

export interface RebookState {
  error?: string;
}

const num = (v: FormDataEntryValue | null, min: number, max: number, fallback: number) => {
  const n = Number(v);
  return Number.isInteger(n) && n >= min && n <= max ? n : fallback;
};

export async function rebookAction(_prev: RebookState, fd: FormData): Promise<RebookState> {
  const token = String(fd.get("token") ?? "");
  try {
    const anglers = num(fd.get("anglers"), 1, 30, 1);
    const nonAnglers = num(fd.get("nonAnglers"), 0, 20, 0);
    const message = String(fd.get("message") ?? "").slice(0, 2000);
    const r = await requestRebook(db(), token, { anglers, nonAnglers, message });
    if (!r.duplicate) {
      // Acknowledgement (best effort).
      const { schema } = await import("@/db");
      const { eq } = await import("drizzle-orm");
      const [e] = await db().select().from(schema.enquiries).where(eq(schema.enquiries.id, r.enquiryId));
      if (e?.arrivalDate) {
        const party = plural(e.anglers, "angler") + (e.nonAnglers ? ` and ${plural(e.nonAnglers, "non-angler")}` : "");
        await sendEmail({
          to: e.email,
          ...enquiryReceivedEmail({ firstName: e.firstName, arrival: dateLong(e.arrivalDate), party, waitlist: r.waitlist }),
        }).catch(() => null);
      }
    }
  } catch (e) {
    if (e instanceof RebookError) return { error: e.message };
    console.error("[rebook] failed", e);
    return { error: "Sorry, something went wrong. Please call us on +44 (0)7711 594854." };
  }
  redirect(`/rebook/${encodeURIComponent(token)}?sent=1`);
}

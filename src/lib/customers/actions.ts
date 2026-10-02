"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/db";
import type { ActionState } from "@/lib/action-state";
import { requireUser } from "@/lib/auth/session";
import { CustomerError, updateCustomer } from "./service";

export async function updateCustomerAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireUser(["admin", "staff"]);
  const id = String(fd.get("customerId") ?? "");
  try {
    const r = await updateCustomer(
      db(),
      id,
      {
        firstName: String(fd.get("firstName") ?? ""),
        lastName: String(fd.get("lastName") ?? ""),
        email: String(fd.get("email") ?? ""),
        phone: String(fd.get("phone") ?? ""),
        notes: String(fd.get("notes") ?? ""),
      },
      { id: user.id, label: user.email },
    );
    revalidatePath(`/customers/${id}`);
    revalidatePath("/customers");
    return { ok: true, message: r.changed.length ? "Saved." : "No changes." };
  } catch (e) {
    if (e instanceof CustomerError) return { ok: false, message: e.message };
    throw e;
  }
}

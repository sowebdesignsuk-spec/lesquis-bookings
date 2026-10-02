import { eq } from "drizzle-orm";
import type { Pool } from "pg";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { type Database, schema } from "@/db";
import { cancelBooking, createBooking } from "@/lib/bookings/service";
import { contact, freshDatabase, party, seedSeason, TEST_DATABASE_URL } from "@/test/db";
import { consumePortalLink, issuePortalLink } from "./links";
import {
  addCustomerRequest,
  canEditNames,
  customerBookings,
  DEFAULT_TRIP_INFO,
  namesCloseOn,
  portalBooking,
  resolveCustomerRequest,
  saveTripInfo,
  tripInfo,
  updatePartyNames,
} from "./service";

describe("name change window", () => {
  it("closes 7 days before arrival and only for live bookings", () => {
    expect(namesCloseOn("2027-05-15")).toBe("2027-05-08");
    expect(canEditNames({ arrivalDate: "2027-05-15", status: "confirmed" }, "2027-05-08")).toBe(true);
    expect(canEditNames({ arrivalDate: "2027-05-15", status: "confirmed" }, "2027-05-09")).toBe(false);
    expect(canEditNames({ arrivalDate: "2027-05-15", status: "cancelled" }, "2027-01-01")).toBe(false);
    expect(canEditNames({ arrivalDate: "2027-05-15", status: "expired" }, "2027-01-01")).toBe(false);
  });
});

const run = TEST_DATABASE_URL ? describe : describe.skip;
const WEEK = "2027-05-15";

run("customer portal (real Postgres)", () => {
  let db: Database;
  let pool: Pool;
  let actor: { id: string; label: string };

  beforeEach(async () => {
    if (pool) await pool.end();
    ({ db, pool } = await freshDatabase());
    ({ actor } = await seedSeason(db));
  });
  afterAll(async () => pool?.end());

  const setup = async () => {
    const mine = await createBooking(db, { arrivalDate: WEEK, bookingType: "draw", contact: contact(1), party: party(3, 1) }, actor);
    const theirs = await createBooking(db, { arrivalDate: WEEK, bookingType: "draw", contact: contact(2), party: party(2) }, actor);
    const [me] = await db.select().from(schema.customers).where(eq(schema.customers.email, "lead1@example.com"));
    return { mine, theirs, me: { id: me.id, email: me.email } };
  };

  it("a customer only ever sees their own bookings", async () => {
    const { mine, theirs, me } = await setup();
    expect((await customerBookings(db, me.id)).map((b) => b.id)).toEqual([mine.id]);
    expect(await portalBooking(db, me.id, mine.id)).not.toBeNull();
    expect(await portalBooking(db, me.id, theirs.id)).toBeNull();
    await expect(updatePartyNames(db, me, theirs.id, {})).rejects.toThrow(/not found/);
    await expect(addCustomerRequest(db, me, theirs.id, "Change my week please")).rejects.toThrow(/not found/);
  });

  it("customers can fill in names but never change the party size", async () => {
    const { mine, me } = await setup();
    const data = (await portalBooking(db, me.id, mine.id))!;
    const tbc = data.passengers.filter((p) => !p.fullName);
    const names = Object.fromEntries(tbc.map((p, i) => [p.id, `Friend ${i + 1}`]));
    names["not-a-passenger-id"] = "Sneaky Extra";
    expect(await updatePartyNames(db, me, mine.id, names, new Date("2027-01-10T10:00:00Z"))).toBe(tbc.length);
    const after = (await portalBooking(db, me.id, mine.id))!;
    expect(after.passengers).toHaveLength(4);
    expect(after.passengers.every((p) => p.fullName)).toBe(true);
    const lead = after.passengers.find((p) => p.isLead)!;
    await expect(updatePartyNames(db, me, mine.id, { [lead.id]: " " }, new Date("2027-01-10T10:00:00Z"))).rejects.toThrow(/lead/);
    await expect(updatePartyNames(db, me, mine.id, names, new Date("2027-05-10T10:00:00Z"))).rejects.toThrow(/no longer/);
    const acts = await db.select().from(schema.activity).where(eq(schema.activity.action, "customer.names_updated"));
    expect(acts[0].actorLabel).toBe("customer: lead1@example.com");
  });

  it("change requests reach staff and can be marked done", async () => {
    const { mine, me } = await setup();
    await addCustomerRequest(db, me, mine.id, "Can we add one more angler?");
    const [r] = await db.select().from(schema.customerRequests);
    expect(r.status).toBe("open");
    await resolveCustomerRequest(db, r.id, actor);
    await expect(resolveCustomerRequest(db, r.id, actor)).rejects.toThrow(/already/);
    await cancelBooking(db, mine.id, "test", actor);
    await expect(addCustomerRequest(db, me, mine.id, "Please reinstate")).rejects.toThrow(/cancelled/);
  });

  it("sign-in links: only for customers with bookings, single use, separate from staff links", async () => {
    await setup();
    expect((await issuePortalLink(db, "stranger@example.com", { invited: false })).status).toBe("no-account");
    const r = await issuePortalLink(db, "LEAD1@example.com", { invited: false, baseUrl: "https://app" });
    expect(r.status).toBe("screen"); // no email configured in tests → link shown (preview/dev behaviour)
    const token = new URL((r as { link: string }).link).searchParams.get("token")!;
    const customer = await consumePortalLink(db, token);
    expect(customer).not.toBeNull();
    expect(await consumePortalLink(db, token)).toBeNull(); // single use
    const [link] = await db.select().from(schema.magicLinks);
    expect(link.purpose).toBe("customer");
  });

  it("trip information has sensible defaults and can be edited", async () => {
    expect(await tripInfo(db, "full_package")).toBe(DEFAULT_TRIP_INFO.full_package);
    await saveTripInfo(db, "self_drive", "Arrive from 9am Saturday.", actor);
    expect(await tripInfo(db, "self_drive")).toBe("Arrive from 9am Saturday.");
  });
});

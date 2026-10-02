import type { Pool } from "pg";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { type Database, schema } from "@/db";
import { createBooking } from "@/lib/bookings/service";
import { contact, freshDatabase, seedSeason, TEST_DATABASE_URL } from "@/test/db";
import { allowedLakes } from "./rules";
import { assignSwim, drawRemainingAtRandom, listSwims, loadDraw, recordDrawn, resetDraw, resetWholeDraw, saveSwimNames, undoLastDrawn } from "./service";

describe("who can fish where", () => {
  it("keeps Elf swims for Elf anglers until they've picked", () => {
    expect(allowedLakes("draw", { elfExclusive: false, freeElf: 6, elfWaiting: 2 })).toEqual(["old", "long", "elf"]);
    expect(allowedLakes("draw", { elfExclusive: false, freeElf: 2, elfWaiting: 2 })).toEqual(["old", "long"]);
    expect(allowedLakes("draw", { elfExclusive: true, freeElf: 6, elfWaiting: 0 })).toEqual(["old", "long"]);
    expect(allowedLakes("bay", { elfExclusive: false, freeElf: 6, elfWaiting: 0 })).toEqual(["bay"]);
  });
});

const run = TEST_DATABASE_URL ? describe : describe.skip;
const WEEK = "2027-05-15";

run("swim draw (real Postgres)", () => {
  let db: Database;
  let pool: Pool;
  let actor: { id: string; label: string };
  beforeEach(async () => {
    if (pool) await pool.end();
    ({ db, pool } = await freshDatabase());
    ({ actor } = await seedSeason(db));
  });
  afterAll(async () => pool?.end());

  const named = (names: string[]) => ({ anglers: names, nonAnglers: ["Partner"] });
  const T0 = new Date("2027-01-10T10:00:00Z");

  it("records the hat order, lets anglers pick in turn, and stops double-booking a swim", async () => {
    await createBooking(db, { arrivalDate: WEEK, bookingType: "draw", contact: contact(1), party: named(["Al", "Bo", "Cy"]) }, actor, T0);
    await createBooking(db, { arrivalDate: WEEK, bookingType: "elf", contact: contact(2), party: named(["Ed"]) }, actor, T0);
    await createBooking(db, { arrivalDate: WEEK, bookingType: "bay", contact: contact(3), party: named(["Fi"]) }, actor, T0);

    const swims = await listSwims(db);
    expect(swims.filter((s) => s.lake === "elf").map((s) => s.name)[0]).toBe("1 – 1st Hangar");
    let d = await loadDraw(db, WEEK, T0);
    expect(d.unordered).toHaveLength(3); // non-anglers aren't in the draw
    const [al, bo, cy] = ["Al", "Bo", "Cy"].map((n) => d.unordered.find((a) => a.name === n)!);

    expect(await recordDrawn(db, WEEK, bo.passengerId, "bailiff")).toBe(1);
    expect(await recordDrawn(db, WEEK, al.passengerId, "bailiff")).toBe(2);
    expect(await recordDrawn(db, WEEK, bo.passengerId, "bailiff")).toBe(1); // tapping twice doesn't move them
    await undoLastDrawn(db, WEEK, "bailiff"); // Al back in the hat
    expect(await drawRemainingAtRandom(db, WEEK, "bailiff", () => 0)).toBe(2);
    d = await loadDraw(db, WEEK, T0);
    expect(d.ordered.map((a) => a.drawPosition)).toEqual([1, 2, 3]);
    expect(d.nextToPick?.name).toBe("Bo");

    const old1 = swims.find((s) => s.name === "1 – Next To Coypu")!;
    const bay1 = swims.find((s) => s.lake === "bay")!;
    const elf1 = swims.find((s) => s.lake === "elf")!;
    await assignSwim(db, WEEK, bo.passengerId, old1.id, "bailiff");
    await expect(assignSwim(db, WEEK, cy.passengerId, old1.id, "bailiff")).rejects.toThrow(/already taken by Bo/);
    await expect(assignSwim(db, WEEK, cy.passengerId, bay1.id, "bailiff")).rejects.toThrow(/can't take/);
    const ed = d.elf[0];
    await assignSwim(db, WEEK, ed.passengerId, elf1.id, "bailiff");
    await expect(assignSwim(db, WEEK, ed.passengerId, old1.id, "bailiff")).rejects.toThrow();
    // Spare Elf swims are open to the draw once Elf anglers have theirs.
    await assignSwim(db, WEEK, cy.passengerId, swims.filter((s) => s.lake === "elf")[1].id, "bailiff");

    d = await loadDraw(db, WEEK, T0);
    expect(d.takenBy.size).toBe(3);
    await expect(undoLastDrawn(db, WEEK, "bailiff")).resolves.toBeDefined(); // last (Cy? or Al) — whoever is last without a swim
    await resetDraw(db, WEEK, "bailiff");
    d = await loadDraw(db, WEEK, T0);
    expect(d.ordered).toHaveLength(0);
    expect(d.takenBy.size).toBe(1); // Ed's Elf swim stays
    await resetWholeDraw(db, WEEK, "bailiff");
    expect((await loadDraw(db, WEEK, T0)).takenBy.size).toBe(0); // the full reset clears Elf and Bay too
    await db.delete(schema.activity);
  });

  it("swim names can be edited; removed swims are hidden but kept", async () => {
    await listSwims(db);
    await saveSwimNames(db, "elf", ["1 – 1st Hangar", "2 – 2nd Hangar", "New swim"]);
    const elf = (await listSwims(db)).filter((s) => s.lake === "elf").map((s) => s.name);
    expect(elf).toEqual(["1 – 1st Hangar", "2 – 2nd Hangar", "New swim"]);
    expect((await listSwims(db, true)).filter((s) => s.lake === "elf")).toHaveLength(7);
  });
});

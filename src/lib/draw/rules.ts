/** Swim draw rules shared by the server and the bailiff's screen (no database access). */
import type { BookingType } from "@/lib/capacity/engine";

export type SwimLake = "old" | "long" | "elf" | "bay";
export const LAKE_NAMES: Record<SwimLake, string> = { old: "Old Lake", long: "Long Lake", elf: "Elf Lake", bay: "Bay Lake" };

/** The fishery's swims, numbered as on the Les Quis lake map. Editable in Settings → Swims. */
export const DEFAULT_SWIMS: Record<SwimLake, string[]> = {
  old: ["1 – Next To Coypu", "2 – No Carp Corner", "3 – The Beach", "4 – The Middles", "5 – The Point", "6 – The Table", "7 – Jurassic"],
  long: [
    "1 – The Shed",
    "2 – The Gate",
    "3 – Left Of The Gate",
    "4 – Man On The Long",
    "5 – The Beach",
    "6 – Point Right",
    "7 – Point Left",
    "8 – The Hogg",
  ],
  elf: ["1 – 1st Hangar", "2 – 2nd Hangar", "3 – Shallows", "4 – The Bear", "5 – Back Of Bear", "6 – Sexys"],
  bay: [
    "1a – Grassy Knoll",
    "1b – Grassy Knoll",
    "2 – First On Point",
    "3 – Point Left",
    "4 – Point Right",
    "5 – The Pads",
    "6a – Moonshine",
    "6b – Moonshine",
    "7 – Hangar Left",
    "8 – Hangar Right",
    "9 – Sunrise",
  ],
};

export type DrawGroup = "draw" | "elf" | "bay";
export function groupOf(type: BookingType): DrawGroup {
  return type === "draw" ? "draw" : type === "elf" || type === "elf_exclusive" ? "elf" : "bay";
}

/**
 * Which lakes an angler may pick from. Draw anglers can use Elf swims only when Elf isn't
 * exclusive and there are more free Elf swims than Elf anglers still waiting for theirs.
 */
export function allowedLakes(group: DrawGroup, ctx: { elfExclusive: boolean; freeElf: number; elfWaiting: number }): SwimLake[] {
  if (group === "elf") return ["elf"];
  if (group === "bay") return ["bay"];
  return ctx.elfExclusive || ctx.freeElf <= ctx.elfWaiting ? ["old", "long"] : ["old", "long", "elf"];
}


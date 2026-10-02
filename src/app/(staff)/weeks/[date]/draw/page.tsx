import Link from "@/components/link";
import { notFound } from "next/navigation";
import { db } from "@/db";
import { requireUser } from "@/lib/auth/session";
import { loadDraw } from "@/lib/draw/service";
import { dateLong } from "@/lib/format";
import { PageHeader } from "@/components/ui";
import { DrawBoard } from "./draw-board";

export default async function DrawPage({ params }: PageProps<"/weeks/[date]/draw">) {
  await requireUser(["admin", "staff", "bailiff"]);
  const { date } = await params;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) notFound();
  const d = await loadDraw(db(), date);
  const strip = (a: (typeof d.all)[number]) => ({
    passengerId: a.passengerId,
    name: a.name,
    reference: a.reference,
    group: a.group,
    bookingType: a.bookingType,
    drawPosition: a.drawPosition,
    swimId: a.swimId,
  });
  return (
    <>
      <PageHeader
        title="Swim draw"
        intro={
          <>
            <Link href={`/weeks/${date}`} className="text-brand underline">
              {dateLong(date)}
            </Link>{" "}
            · arrival day
          </>
        }
      />
      <DrawBoard
        arrivalDate={date}
        swims={d.swims.map((s) => ({ id: s.id, name: s.name, lake: s.lake }))}
        ordered={d.ordered.map(strip)}
        unordered={d.unordered.map(strip)}
        elf={d.elf.map(strip)}
        bay={d.bay.map(strip)}
        ctx={d.ctx}
      />
    </>
  );
}

import type { Metadata } from "next";
import { connection } from "next/server";
import { db } from "@/db";
import { getMetaSettings } from "@/lib/tracking/meta";
import { BookingWidget } from "./booking-widget";
import "./widget.css";

export const metadata: Metadata = {
  title: "Booking enquiry · Les Quis",
  robots: { index: false, follow: false },
};

/** The public booking widget. Embedded on lesquis.com via /embed.js (an iframe). */
export default async function WidgetPage() {
  await connection();
  const meta = await getMetaSettings(db()).catch(() => null);
  return <BookingWidget trackingEnabled={!!meta?.enabled} />;
}

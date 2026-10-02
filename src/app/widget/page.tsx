import type { Metadata } from "next";
import { BookingWidget } from "./booking-widget";
import "./widget.css";

export const metadata: Metadata = {
  title: "Booking enquiry · Les Quis",
  robots: { index: false, follow: false },
};

/** The public booking widget. Embedded on lesquis.com via /embed.js (an iframe). */
export default function WidgetPage() {
  return <BookingWidget />;
}

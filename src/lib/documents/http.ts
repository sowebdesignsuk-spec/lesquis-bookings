import { db } from "@/db";
import { renderBookingPdf } from "./pdf";
import { type DocumentKind, loadDocumentData } from "./service";

/** Render a booking document as a PDF download. */
export async function pdfResponse(bookingId: string, kind: DocumentKind, inline: boolean) {
  const data = await loadDocumentData(db(), bookingId);
  if (!data) return new Response("Not found", { status: 404 });
  const bytes = await renderBookingPdf(data, kind);
  const name = `les-quis-${kind === "invoice" ? "invoice" : "booking"}-${data.booking.reference}.pdf`;
  return new Response(Buffer.from(bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${name}"`,
      "Cache-Control": "private, no-store",
    },
  });
}

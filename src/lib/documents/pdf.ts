/**
 * Booking confirmation and invoice PDFs (A4), drawn with pdf-lib so they work on Vercel
 * without a browser. Uses the standard Helvetica fonts; characters they can't show are
 * replaced so a customer's name can never break a document.
 */
import { PDFDocument, type PDFFont, type PDFPage, rgb, StandardFonts } from "pdf-lib";
import type { DocumentData, DocumentKind } from "./service";

const BLUE = rgb(0, 0.533, 0.812);
const CORAL = rgb(0.902, 0.318, 0.239);
const INK = rgb(0.2, 0.2, 0.2);
const MUTED = rgb(0.42, 0.45, 0.49);
const LINE = rgb(0.86, 0.89, 0.91);
const WASH = rgb(0.91, 0.957, 0.984);

const W = 595.28;
const H = 841.89;
const M = 48; // margin

const gbp = (p: number) =>
  `${p < 0 ? "-" : ""}£${(Math.abs(p) / 100).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const d = (iso: string | Date) =>
  (typeof iso === "string" ? new Date(`${iso}T00:00:00Z`) : iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: typeof iso === "string" ? "UTC" : "Europe/London",
  });
const dayDate = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const METHOD: Record<string, string> = { stripe: "Card", bank_transfer: "Bank transfer", cash: "Cash", other: "Other" };

class Writer {
  page!: PDFPage;
  y = 0;
  pageNo = 0;
  constructor(
    private doc: PDFDocument,
    public font: PDFFont,
    public bold: PDFFont,
    private footer: (w: Writer) => void,
  ) {
    this.newPage();
  }

  /** Strip characters the standard fonts can't encode. */
  safe(text: string, font = this.font) {
    let out = "";
    for (const ch of text.normalize("NFC")) {
      try {
        font.encodeText(ch);
        out += ch;
      } catch {
        const plain = ch.normalize("NFD").replace(/[̀-ͯ]/g, "");
        try {
          font.encodeText(plain);
          out += plain;
        } catch {
          out += "?";
        }
      }
    }
    return out;
  }

  newPage() {
    if (this.pageNo) this.footer(this);
    this.page = this.doc.addPage([W, H]);
    this.pageNo++;
    this.y = H - M;
  }

  ensure(space: number) {
    if (this.y - space < M + 40) this.newPage();
  }

  text(t: string, x: number, opts: { size?: number; bold?: boolean; color?: ReturnType<typeof rgb>; align?: "left" | "right"; y?: number } = {}) {
    const font = opts.bold ? this.bold : this.font;
    const size = opts.size ?? 10;
    const s = this.safe(t, font);
    const width = font.widthOfTextAtSize(s, size);
    this.page.drawText(s, { x: opts.align === "right" ? x - width : x, y: opts.y ?? this.y, size, font, color: opts.color ?? INK });
    return width;
  }

  /** Wrap text into lines that fit `width`. */
  wrap(t: string, width: number, size = 10, bold = false) {
    const font = bold ? this.bold : this.font;
    const lines: string[] = [];
    for (const para of this.safe(t, font).split(/\r?\n/)) {
      let line = "";
      for (const word of para.split(/\s+/)) {
        const next = line ? `${line} ${word}` : word;
        if (font.widthOfTextAtSize(next, size) > width && line) {
          lines.push(line);
          line = word;
        } else line = next;
      }
      lines.push(line);
    }
    return lines;
  }

  rule(y = this.y, color = LINE) {
    this.page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.8, color });
  }

  heading(t: string) {
    this.ensure(70); // never leave a heading stranded at the foot of a page
    this.y -= 22;
    this.text(t, M, { size: 12, bold: true, color: BLUE });
    this.y -= 8;
    this.rule();
    this.y -= 14;
  }
}

export async function renderBookingPdf(data: DocumentData, kind: DocumentKind): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const title = kind === "invoice" ? "Invoice" : "Booking confirmation";
  doc.setTitle(`${title} ${data.booking.reference} — ${data.business.name}`);
  doc.setAuthor(data.business.name);
  doc.setCreator("Les Quis Bookings");
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const b = data.business;

  const footer = (w: Writer) => {
    const fy = M - 6;
    const legal = [b.companyNumber && `Company no. ${b.companyNumber}`, b.vatNumber && `VAT no. ${b.vatNumber}`].filter(Boolean).join(" · ");
    w.text(`${b.name}${b.website ? ` · ${b.website}` : ""}${legal ? ` · ${legal}` : ""}`, M, { size: 8, color: MUTED, y: fy });
    w.text(`${data.booking.reference} · page ${w.pageNo}`, W - M, { size: 8, color: MUTED, align: "right", y: fy });
  };
  const w = new Writer(doc, font, bold, footer);

  /* Header */
  const lesW = w.text("Les", M, { size: 26, bold: true, color: CORAL, y: w.y - 18 });
  w.text("Quis", M + lesW, { size: 26, bold: true, color: BLUE, y: w.y - 18 });
  const contact = [b.name, ...(b.address ? b.address.split(/\r?\n/) : []), b.phone, b.email, b.website].filter(Boolean) as string[];
  let cy = w.y - 4;
  for (const [i, line] of contact.entries()) {
    w.text(line, W - M, { size: i === 0 ? 10 : 9, bold: i === 0, color: i === 0 ? INK : MUTED, align: "right", y: cy });
    cy -= 12;
  }
  w.y = Math.min(w.y - 48, cy - 8);

  w.text(title, M, { size: 22, bold: true });
  w.y -= 22;
  const meta: Array<[string, string]> = [
    [kind === "invoice" ? "Invoice number" : "Booking reference", kind === "invoice" ? `INV-${data.booking.reference}` : data.booking.reference],
    ...(kind === "invoice" ? ([["Booking reference", data.booking.reference]] as Array<[string, string]>) : []),
    ["Date", d(data.issuedOn)],
    ...(kind === "invoice" && b.vatNumber ? ([["VAT number", b.vatNumber]] as Array<[string, string]>) : []),
  ];
  for (const [k, v] of meta) {
    w.text(k, M, { size: 9, color: MUTED });
    w.text(v, M + 110, { size: 10, bold: true });
    w.y -= 14;
  }

  /* Customer and trip */
  w.y -= 10;
  const colX = M + (W - 2 * M) / 2 + 10;
  const startY = w.y;
  w.text(kind === "invoice" ? "Billed to" : "Lead contact", M, { size: 9, bold: true, color: BLUE });
  w.text("Your trip", colX, { size: 9, bold: true, color: BLUE });
  w.y -= 15;
  const left = [`${data.customer.firstName} ${data.customer.lastName}`, data.customer.email, data.customer.phone].filter(Boolean) as string[];
  const right: Array<[string, string]> = [
    ["Arrive", dayDate(data.trip.arrival)],
    ["Depart", dayDate(data.trip.departure)],
    ["Package", data.trip.packageLabel],
    ["Lake", data.trip.lake],
  ];
  let ly = w.y;
  for (const [i, l] of left.entries()) {
    w.text(l, M, { size: 10, bold: i === 0, y: ly });
    ly -= 14;
  }
  let ry = w.y;
  for (const [k, v] of right) {
    w.text(k, colX, { size: 9, color: MUTED, y: ry });
    for (const line of w.wrap(v, W - M - colX - 55, 10)) {
      w.text(line, colX + 55, { size: 10, y: ry });
      ry -= 13;
    }
    ry -= 1;
  }
  w.y = Math.min(ly, ry, startY - 70) - 4;

  /* Party (confirmation) */
  if (kind === "confirmation") {
    w.heading("Your party");
    const half = Math.ceil(data.party.length / 2);
    const rowsY = w.y;
    data.party.forEach((p, i) => {
      const x = i < half ? M : colX;
      const y = rowsY - (i < half ? i : i - half) * 14;
      const shown = p.name && w.safe(p.name).replace(/[?\s]/g, "") ? p.name : p.name ? "(name as in your online booking)" : null;
      const label = `${shown ?? "Name to be confirmed"}${p.isLead ? " (lead)" : ""}${p.role === "non_angler" ? " — non-angler" : ""}`;
      w.text(`${i + 1}.`, x, { size: 10, color: MUTED, y });
      w.text(label, x + 16, { size: 10, color: p.name ? INK : MUTED, y });
    });
    w.y = rowsY - half * 14;
    if (data.party.some((p) => !p.name)) {
      w.y -= 4;
      w.text("Please add any missing names in your online booking before you travel.", M, { size: 9, color: MUTED });
      w.y -= 4;
    }
  }

  /* Charges */
  w.heading(kind === "invoice" ? "Charges" : "Price");
  const qtyX = W - M - 190;
  const unitX = W - M - 90;
  w.text("Description", M, { size: 9, color: MUTED });
  w.text("Qty", qtyX, { size: 9, color: MUTED, align: "right" });
  w.text("Each", unitX, { size: 9, color: MUTED, align: "right" });
  w.text("Amount", W - M, { size: 9, color: MUTED, align: "right" });
  w.y -= 16;
  for (const l of data.lines) {
    const desc = w.wrap(l.label, qtyX - M - 40, 10);
    w.ensure(desc.length * 13 + 6);
    desc.forEach((line, i) => w.text(line, M, { size: 10, y: w.y - i * 13 }));
    if (l.quantity !== null) w.text(String(l.quantity), qtyX, { size: 10, align: "right" });
    if (l.unitPence !== null) w.text(gbp(l.unitPence), unitX, { size: 10, align: "right" });
    w.text(gbp(l.totalPence), W - M, { size: 10, align: "right" });
    w.y -= desc.length * 13 + 4;
  }
  w.rule(w.y + 6);
  w.y -= 10;
  w.text("Total", unitX, { size: 11, bold: true, align: "right" });
  w.text(gbp(data.totalPence), W - M, { size: 11, bold: true, align: "right" });
  w.y -= 8;

  /* Payments */
  w.heading("Payments received");
  if (!data.payments.length) {
    w.text("No payments yet.", M, { size: 10, color: MUTED });
    w.y -= 14;
  } else {
    for (const p of data.payments) {
      w.ensure(16);
      w.text(d(p.date), M, { size: 10 });
      w.text(`${p.label} · ${METHOD[p.method] ?? p.method}`, M + 120, { size: 10 });
      w.text(gbp(p.amountPence), W - M, { size: 10, align: "right" });
      w.y -= 14;
    }
  }
  w.rule(w.y + 6);
  w.y -= 10;
  w.text("Paid so far", unitX, { size: 10, align: "right" });
  w.text(gbp(data.paidPence), W - M, { size: 10, align: "right" });
  w.y -= 26;

  // Balance box
  w.ensure(46);
  const boxH = data.outstandingPence > 0 && data.booking.balanceDueOn ? 40 : 28;
  w.page.drawRectangle({ x: M, y: w.y - boxH + 14, width: W - 2 * M, height: boxH, color: data.outstandingPence > 0 ? WASH : rgb(0.92, 0.97, 0.93) });
  if (data.outstandingPence > 0) {
    w.text(kind === "invoice" ? "Amount due" : "Still to pay", M + 12, { size: 12, bold: true });
    w.text(gbp(data.outstandingPence), W - M - 12, { size: 12, bold: true, align: "right" });
    if (data.booking.balanceDueOn) {
      w.text(`Balance due by ${d(data.booking.balanceDueOn)}`, M + 12, { size: 9, color: MUTED, y: w.y - 14 });
    }
  } else {
    w.text("Paid in full — thank you", M + 12, { size: 12, bold: true });
  }
  w.y -= boxH + 6;

  /* How to pay */
  if (data.outstandingPence > 0 && data.bank) {
    w.heading("How to pay");
    const rows: Array<[string, string]> = [
      ["Account name", data.bank.accountName],
      ["Bank", data.bank.bankName],
      ["Sort code", data.bank.sortCode],
      ["Account number", data.bank.accountNumber],
      ...(data.bank.iban ? ([["IBAN", data.bank.iban]] as Array<[string, string]>) : []),
      ...(data.bank.bic ? ([["BIC / SWIFT", data.bank.bic]] as Array<[string, string]>) : []),
      ["Payment reference", data.booking.reference],
    ];
    for (const [k, v] of rows) {
      w.ensure(14);
      w.text(k, M, { size: 9, color: MUTED });
      w.text(v, M + 110, { size: 10, bold: k === "Payment reference" });
      w.y -= 14;
    }
    w.y -= 2;
    w.text(`Please use ${data.booking.reference} as the payment reference, exactly as shown.`, M, { size: 9, color: MUTED });
    w.y -= 12;
  }

  /* Terms */
  if (b.terms) {
    w.heading("Terms");
    for (const line of w.wrap(b.terms, W - 2 * M, 8.5)) {
      w.ensure(12);
      w.text(line, M, { size: 8.5, color: MUTED });
      w.y -= 11;
    }
  }

  footer(w);
  return doc.save();
}

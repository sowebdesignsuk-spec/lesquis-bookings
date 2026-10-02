/** Branded email templates. Inline styles only — email clients ignore stylesheets. */

const BLUE = "#0088cf";
const INK = "#333333";

function escape(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

function layout(title: string, bodyHtml: string): string {
  return `<!doctype html><html><body style="margin:0;background:#f5f8fa;font-family:Manrope,Arial,sans-serif;color:${INK}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" style="max-width:520px;background:#fff;border-radius:16px;padding:28px">
<tr><td>
<p style="margin:0;color:#e6513d;font-weight:700;font-size:13px;letter-spacing:.06em;text-transform:uppercase">Les Quis</p>
<h1 style="margin:6px 0 16px;font-size:22px">${escape(title)}</h1>
${bodyHtml}
</td></tr></table>
<p style="color:#6b7280;font-size:12px">Les Quis carp fishing holidays · lesquis.com</p>
</td></tr></table></body></html>`;
}

export function signInEmail(link: string, minutes: number) {
  const subject = "Your Les Quis Bookings sign-in link";
  const html = layout(
    "Sign in to Les Quis Bookings",
    `<p style="line-height:1.6">Use the button below to sign in. The link works once and expires in ${minutes} minutes.</p>
<p style="margin:24px 0"><a href="${escape(link)}" style="background:${BLUE};color:#fff;text-decoration:none;padding:12px 22px;border-radius:15px;font-weight:700;display:inline-block">Sign in</a></p>
<p style="line-height:1.6;font-size:13px;color:#6b7280">If you didn't ask for this, you can ignore this email.</p>`,
  );
  const text = `Sign in to Les Quis Bookings:\n${link}\n\nThe link works once and expires in ${minutes} minutes. If you didn't ask for this, ignore this email.`;
  return { subject, html, text };
}

export function enquiryReceivedEmail(input: {
  firstName: string;
  arrival: string; // already formatted, e.g. "Saturday 15 May 2027"
  party: string; // e.g. "4 anglers and 1 non-angler"
  waitlist: boolean;
}) {
  const subject = input.waitlist ? "We've added you to the Les Quis waitlist" : "We've received your Les Quis booking enquiry";
  const intro = input.waitlist
    ? `Thanks for your interest in the week arriving <strong>${escape(input.arrival)}</strong>. It isn't currently available for your party, so we've noted you on our waitlist and will be in touch if space comes up.`
    : `Thanks for your enquiry for the week arriving <strong>${escape(input.arrival)}</strong> for ${escape(input.party)}.`;
  const html = layout(
    `Thanks, ${input.firstName}`,
    `<p style="line-height:1.6">${intro}</p>
<p style="line-height:1.6;background:#f5f8fa;border-radius:12px;padding:12px 14px"><strong>Please note:</strong> this is an enquiry, not a confirmed booking, and no places have been reserved yet. Our team will be in touch within 24 hours to talk through your trip and the deposit.</p>
<p style="line-height:1.6">If you need us sooner, call <a href="tel:+447711594854" style="color:${BLUE}">+44 (0)7711 594854</a>.</p>`,
  );
  const text = `Thanks, ${input.firstName}.\n\n${
    input.waitlist
      ? `The week arriving ${input.arrival} isn't currently available for your party, so we've added you to our waitlist.`
      : `We've received your enquiry for the week arriving ${input.arrival} for ${input.party}.`
  }\n\nThis is an enquiry, not a confirmed booking, and no places have been reserved yet. We'll be in touch within 24 hours.\n\nLes Quis · +44 (0)7711 594854`;
  return { subject, html, text };
}

/* ---------- Booking emails ---------- */

const button = (href: string, label: string) =>
  `<p style="margin:22px 0"><a href="${escape(href)}" style="background:#e6513d;color:#fff;text-decoration:none;padding:12px 24px;border-radius:15px;font-weight:700;display:inline-block">${escape(label)}</a></p>`;

const rows = (pairs: Array<[string, string]>) =>
  `<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;font-size:14px;margin:8px 0 4px">${pairs
    .map(
      ([k, v]) =>
        `<tr><td style="padding:6px 0;color:#6b7280;width:45%">${escape(k)}</td><td style="padding:6px 0;font-weight:700">${escape(v)}</td></tr>`,
    )
    .join("")}</table>`;

const signOff = `<p style="line-height:1.6;margin-top:20px">Tight lines,<br>The Les Quis team · <a href="tel:+447711594854" style="color:${BLUE}">+44 (0)7711 594854</a></p>{{PORTAL}}`;

/**
 * Every booking email ends with a link to the customer portal. Templates leave a {{PORTAL}}
 * marker; this fills it in (or removes it) at send time.
 */
export function withPortalLink<T extends { html: string; text: string }>(mail: T, portalUrl: string | null): T {
  const html = mail.html.replace(
    "{{PORTAL}}",
    portalUrl
      ? `<p style="line-height:1.6;font-size:13px;background:#f5f8fa;border-radius:12px;padding:10px 14px;margin-top:16px">See your booking, add party names and pay online any time: <a href="${escape(portalUrl)}" style="color:${BLUE};font-weight:700">Manage your booking</a> (sign in with this email address).</p>`
      : "",
  );
  const text = portalUrl ? `${mail.text}\n\nManage your booking online any time: ${portalUrl} (sign in with this email address).` : mail.text;
  return { ...mail, html, text };
}

export interface EmailBankDetails {
  accountName: string;
  bankName: string;
  sortCode: string;
  accountNumber: string;
  iban: string | null;
  bic: string | null;
  note: string | null;
}

export function paymentRequestEmail(i: {
  firstName: string;
  kind: "deposit" | "balance";
  reference: string;
  arrival: string;
  owed: string;
  link: string;
  holdEnds?: string | null;
  balanceDue?: string | null;
  bank?: EmailBankDetails | null;
  cardOffered?: boolean;
  /** Sent automatically the day before a hold runs out. */
  reminder?: boolean;
}) {
  const isDeposit = i.kind === "deposit";
  const holdReminder = isDeposit && i.reminder && i.holdEnds;
  const subject = holdReminder
    ? `Reminder: your places are held until ${i.holdEnds} — booking ${i.reference}`
    : isDeposit
      ? `Your Les Quis deposit — booking ${i.reference}`
      : `Your Les Quis balance — booking ${i.reference}`;
  const intro = holdReminder
    ? `Just a friendly reminder: we're holding places for your party for the week arriving <strong>${escape(i.arrival)}</strong> until <strong>${escape(i.holdEnds!)}</strong>. After that they're released to other anglers. To secure them, please pay the deposit (or the full amount) before then. If you've already paid, thank you, and please ignore this email.`
    : isDeposit
    ? `Great news — we're holding places for your party for the week arriving <strong>${escape(i.arrival)}</strong>. To secure them, please pay the deposit${
        i.holdEnds ? ` by <strong>${escape(i.holdEnds)}</strong>, when the hold ends` : ""
      }. You're welcome to pay the full amount instead if you prefer.`
    : `Your holiday arriving <strong>${escape(i.arrival)}</strong> is getting close. Please pay the balance${
        i.balanceDue ? ` by <strong>${escape(i.balanceDue)}</strong>` : ""
      }.`;
  const bankBlock = i.bank
    ? `<p style="line-height:1.6;margin:18px 0 4px"><strong>Pay by bank transfer</strong></p>
${rows([
  ["Account name", i.bank.accountName],
  ["Bank", i.bank.bankName],
  ["Sort code", i.bank.sortCode],
  ["Account number", i.bank.accountNumber],
  ...(i.bank.iban ? ([["IBAN", i.bank.iban]] as Array<[string, string]>) : []),
  ...(i.bank.bic ? ([["BIC / SWIFT", i.bank.bic]] as Array<[string, string]>) : []),
  ["Payment reference", i.reference],
])}
<p style="line-height:1.6;background:#e8f4fb;border-radius:12px;padding:12px 14px;font-size:14px"><strong>Please use ${escape(i.reference)} as the payment reference</strong>, exactly as shown with no other words — it's how we match your payment to your booking.${
        i.bank.note ? ` ${escape(i.bank.note)}` : ""
      } Once you've paid, use the button below to let us know.</p>`
    : "";
  const buttonLabel = i.bank && i.cardOffered ? "Pay online — bank transfer or card" : i.bank ? "Tell us you've paid" : `Pay ${i.owed} by card`;
  const html = layout(
    `Hi ${i.firstName}`,
    `<p style="line-height:1.6">${intro}</p>
${rows([["Booking", i.reference], [isDeposit ? "Deposit" : "Balance", i.owed]])}
${bankBlock}
${button(i.link, buttonLabel)}
${i.cardOffered && i.bank ? `<p style="line-height:1.6;font-size:13px;color:#6b7280">Card payments are taken securely by Stripe.</p>` : ""}
${signOff}`,
  );
  const bankText = i.bank
    ? `\n\nPay by bank transfer:\nAccount name: ${i.bank.accountName}\nBank: ${i.bank.bankName}\nSort code: ${i.bank.sortCode}\nAccount number: ${i.bank.accountNumber}${
        i.bank.iban ? `\nIBAN: ${i.bank.iban}` : ""
      }${i.bank.bic ? `\nBIC: ${i.bank.bic}` : ""}\nPayment reference: ${i.reference}\n\nPlease use ${i.reference} as the payment reference, exactly as shown.`
    : "";
  const text = `Hi ${i.firstName},\n\n${
    isDeposit
      ? `We're holding places for your party for the week arriving ${i.arrival}. To secure them, please pay the ${i.owed} deposit${i.holdEnds ? ` by ${i.holdEnds}` : ""}.`
      : `Please pay the ${i.owed} balance for your holiday arriving ${i.arrival}${i.balanceDue ? ` by ${i.balanceDue}` : ""}.`
  }\n\nBooking: ${i.reference}${bankText}\n\nPay online / tell us you've paid: ${i.link}\n\nThe Les Quis team · +44 (0)7711 594854`;
  return { subject, html, text };
}

export function paymentReceiptEmail(i: {
  firstName: string;
  reference: string;
  amount: string;
  confirmed: boolean;
  paidInFull: boolean;
  outstanding: string;
  balanceDue?: string | null;
}) {
  const subject = i.paidInFull
    ? `Paid in full — Les Quis booking ${i.reference}`
    : i.confirmed
      ? `Booking confirmed — Les Quis ${i.reference}`
      : `Payment received — Les Quis ${i.reference}`;
  const status = i.paidInFull
    ? "Your holiday is now paid in full. We can't wait to see you on the bank!"
    : i.confirmed
      ? "Your deposit has been received and your booking is <strong>confirmed</strong>."
      : "Thank you — we've received your payment.";
  const pairs: Array<[string, string]> = [
    ["Booking", i.reference],
    ["Payment received", i.amount],
  ];
  if (!i.paidInFull) pairs.push(["Still to pay", i.outstanding]);
  if (!i.paidInFull && i.balanceDue) pairs.push(["Balance due by", i.balanceDue]);
  const html = layout(`Thanks, ${i.firstName}`, `<p style="line-height:1.6">${status}</p>${rows(pairs)}${signOff}`);
  const text = `Thanks, ${i.firstName}.\n\n${status.replace(/<[^>]+>/g, "")}\n\nBooking: ${i.reference}\nPayment received: ${i.amount}${
    i.paidInFull ? "" : `\nStill to pay: ${i.outstanding}${i.balanceDue ? `\nBalance due by: ${i.balanceDue}` : ""}`
  }\n\nThe Les Quis team · +44 (0)7711 594854`;
  return { subject, html, text };
}

export function bookingConfirmationEmail(i: {
  firstName: string;
  reference: string;
  arrival: string;
  departure: string;
  packageLabel: string;
  lake: string;
  party: string[];
  total: string;
  paid: string;
  outstanding: string;
  balanceDue?: string | null;
}) {
  const subject = `Your Les Quis booking ${i.reference}`;
  const html = layout(
    `Your trip is booked, ${i.firstName}`,
    `<p style="line-height:1.6">Here are the details of your Les Quis fishing holiday. Please check the names and let us know of any changes.</p>
${rows([
  ["Booking", i.reference],
  ["Arrive", i.arrival],
  ["Depart", i.departure],
  ["Package", i.packageLabel],
  ["Lake", i.lake],
  ["Total", i.total],
  ["Paid so far", i.paid],
  ["Still to pay", i.outstanding],
  ...(i.balanceDue ? ([["Balance due by", i.balanceDue]] as Array<[string, string]>) : []),
])}
<p style="line-height:1.6;margin-bottom:4px"><strong>Your party</strong></p>
<ul style="margin:0 0 8px;padding-left:20px;line-height:1.7">${i.party.map((p) => `<li>${escape(p)}</li>`).join("")}</ul>
${signOff}`,
  );
  const text = `Your trip is booked, ${i.firstName}.\n\nBooking: ${i.reference}\nArrive: ${i.arrival}\nDepart: ${i.departure}\nPackage: ${i.packageLabel}\nLake: ${i.lake}\nTotal: ${i.total}\nPaid so far: ${i.paid}\nStill to pay: ${i.outstanding}${
    i.balanceDue ? `\nBalance due by: ${i.balanceDue}` : ""
  }\n\nYour party:\n${i.party.map((p) => `- ${p}`).join("\n")}\n\nThe Les Quis team · +44 (0)7711 594854`;
  return { subject, html, text };
}

export function portalLinkEmail(i: { firstName: string; link: string; minutes: number; invited: boolean }) {
  const subject = i.invited ? "Manage your Les Quis booking online" : "Your Les Quis sign-in link";
  const html = layout(
    `Hi ${i.firstName}`,
    `<p style="line-height:1.6">${
      i.invited
        ? "You can now see your booking online: check your dates and what's been paid, add the names of everyone in your party, pay securely by card and read your trip information."
        : "Use the button below to see your Les Quis booking."
    }</p>
${button(i.link, "View my booking")}
<p style="line-height:1.6;font-size:13px;color:#6b7280">This link works once and expires in ${i.minutes} minutes. You can always get a new one at the sign-in page using this email address.</p>
${signOff}`,
  );
  const text = `Hi ${i.firstName},\n\nView your Les Quis booking: ${i.link}\n\nThe link works once and expires in ${i.minutes} minutes.\n\nThe Les Quis team · +44 (0)7711 594854`;
  return withPortalLink({ subject, html, text }, null); // the email itself is the portal link
}

export function partyNamesReminderEmail(i: { firstName: string; reference: string; arrival: string; missing: number; lockDate: string; link: string }) {
  const subject = `Who's coming? Add your party names — Les Quis ${i.reference}`;
  const html = layout(
    `Hi ${i.firstName}`,
    `<p style="line-height:1.6">Your holiday arriving <strong>${escape(i.arrival)}</strong> is getting close. We still need the name${
      i.missing === 1 ? "" : "s"
    } of <strong>${i.missing} ${i.missing === 1 ? "person" : "people"}</strong> in your party, for the travel and swim draw lists.</p>
<p style="line-height:1.6">Please add them online by <strong>${escape(i.lockDate)}</strong>. It only takes a minute.</p>
${button(i.link, "Add party names")}
${signOff}`,
  );
  const text = `Hi ${i.firstName},\n\nYour holiday arriving ${i.arrival} is getting close. We still need ${i.missing} name${
    i.missing === 1 ? "" : "s"
  } for your party. Please add them by ${i.lockDate}: ${i.link}\n\nThe Les Quis team · +44 (0)7711 594854`;
  return { subject, html, text };
}

export function postTripEmail(i: {
  firstName: string;
  reviewUrl: string | null;
  rebook: { link: string; arrival: string } | null;
}) {
  const subject = "Thanks for fishing with us at Les Quis";
  const reviewBlock = i.reviewUrl
    ? `<p style="line-height:1.6">If you enjoyed your week, a quick review would mean a lot to us and helps other anglers find us.</p>
<p style="margin:16px 0"><a href="${escape(i.reviewUrl)}" style="background:${BLUE};color:#fff;text-decoration:none;padding:11px 22px;border-radius:15px;font-weight:700;display:inline-block">Leave a review</a></p>`
    : "";
  const rebookBlock = i.rebook
    ? `<p style="line-height:1.6;margin-top:22px;background:#f5f8fa;border-radius:12px;padding:14px"><strong>Same week next year?</strong><br>Most of our anglers come back, and the best weeks go early. The same week next year arrives <strong>${escape(
        i.rebook.arrival,
      )}</strong>. Ask us to put your party down for it in one click.</p>
${button(i.rebook.link, "Rebook the same week")}`
    : "";
  const html = layout(
    `Thanks, ${i.firstName}`,
    `<p style="line-height:1.6">We hope you had a great week on the bank, and that you're home safely with some good photos. Thank you for choosing Les Quis.</p>
${reviewBlock}${rebookBlock}${signOff}`,
  );
  const text = `Thanks, ${i.firstName}.\n\nWe hope you had a great week at Les Quis.${
    i.reviewUrl ? `\n\nIf you enjoyed it, a quick review would mean a lot: ${i.reviewUrl}` : ""
  }${i.rebook ? `\n\nSame week next year? It arrives ${i.rebook.arrival}. Rebook in one click: ${i.rebook.link}` : ""}\n\nThe Les Quis team · +44 (0)7711 594854`;
  return { subject, html, text };
}

export interface DigestSection {
  title: string;
  items: Array<{ text: string; href: string }>;
  empty?: string;
}

export function staffDigestEmail(i: { date: string; sections: DigestSection[]; appUrl: string }) {
  const total = i.sections.reduce((n, s) => n + s.items.length, 0);
  const subject = total ? `Les Quis today: ${total} thing${total === 1 ? "" : "s"} to look at` : "Les Quis today: nothing urgent";
  const body = i.sections
    .filter((s) => s.items.length || s.empty)
    .map(
      (s) => `<p style="margin:18px 0 6px;font-weight:700">${escape(s.title)}${s.items.length ? ` (${s.items.length})` : ""}</p>${
        s.items.length
          ? `<ul style="margin:0;padding-left:18px;line-height:1.7;font-size:14px">${s.items
              .slice(0, 10)
              .map((it) => `<li><a href="${escape(it.href)}" style="color:${BLUE}">${escape(it.text)}</a></li>`)
              .join("")}${s.items.length > 10 ? `<li>…and ${s.items.length - 10} more</li>` : ""}</ul>`
          : `<p style="margin:0;font-size:14px;color:#6b7280">${escape(s.empty!)}</p>`
      }`,
    )
    .join("");
  const html = layout(
    `Good morning`,
    `<p style="line-height:1.6;color:#6b7280;margin:-8px 0 0">${escape(i.date)}</p>${body}
${button(i.appUrl, "Open Les Quis Bookings")}
<p style="font-size:12px;color:#6b7280">You get this because you're on the staff list. Admins can turn it off in Settings → Automatic emails.</p>`,
  );
  const text = `Les Quis today — ${i.date}\n\n${i.sections
    .filter((s) => s.items.length || s.empty)
    .map((s) => `${s.title}${s.items.length ? ` (${s.items.length})` : ""}\n${s.items.length ? s.items.map((it) => `- ${it.text}`).join("\n") : s.empty}`)
    .join("\n\n")}\n\n${i.appUrl}`;
  return { subject, html, text };
}

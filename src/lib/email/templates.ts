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

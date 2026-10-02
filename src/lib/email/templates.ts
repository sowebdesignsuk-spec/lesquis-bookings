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

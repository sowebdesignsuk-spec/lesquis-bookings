import "server-only";

/**
 * Email sending via Resend's HTTP API (no SDK needed).
 * - RESEND_API_KEY is added by the Resend integration in Vercel.
 * - EMAIL_FROM defaults to Resend's test sender until lesquis.com is verified.
 * - In local development without a key, the email is printed to the console.
 */
export interface OutgoingEmail {
  to: string;
  subject: string;
  html: string;
  text: string;
  attachments?: Array<{ filename: string; content: Uint8Array }>;
}

export interface SendResult {
  ok: boolean;
  id?: string;
  error?: string;
}

const DEFAULT_FROM = "Les Quis Bookings <onboarding@resend.dev>";

export async function sendEmail(original: OutgoingEmail): Promise<SendResult> {
  const key = process.env.RESEND_API_KEY;
  // Staging never emails customers: everything goes to the first admin instead.
  let email = original;
  if (process.env.VERCEL_ENV === "preview") {
    const to = (process.env.STAGING_EMAIL_TO || process.env.ADMIN_EMAILS || "").split(/[\s,;]+/).find((e) => e.includes("@"));
    if (!to) {
      console.info(`[email:staging] not sent (no STAGING_EMAIL_TO/ADMIN_EMAILS): ${original.subject} → ${original.to}`);
      return { ok: true, id: "staging-suppressed" };
    }
    email = { ...original, to, subject: `[STAGING → ${original.to}] ${original.subject}` };
  }
  if (!key) {
    if (process.env.NODE_ENV !== "production") {
      console.info(`\n[email:dev] To: ${email.to}\nSubject: ${email.subject}${email.attachments?.length ? `\nAttachments: ${email.attachments.map((a) => a.filename).join(", ")}` : ""}\n\n${email.text}\n`);
      return { ok: true, id: "dev-console" };
    }
    return { ok: false, error: "Email is not configured (RESEND_API_KEY missing)." };
  }

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: process.env.EMAIL_FROM || DEFAULT_FROM,
      to: [email.to],
      subject: email.subject,
      html: email.html,
      text: email.text,
      ...(email.attachments?.length
        ? { attachments: email.attachments.map((a) => ({ filename: a.filename, content: Buffer.from(a.content).toString("base64") })) }
        : {}),
    }),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    console.error("[email] Resend error", res.status, body);
    return { ok: false, error: `Email provider returned ${res.status}` };
  }
  const data = (await res.json()) as { id?: string };
  return { ok: true, id: data.id };
}

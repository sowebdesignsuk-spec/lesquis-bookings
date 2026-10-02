import { describe, expect, it } from "vitest";
import {
  bookingConfirmationEmail,
  enquiryReceivedEmail,
  paymentReceiptEmail,
  paymentRequestEmail,
  portalLinkEmail,
  signInEmail,
  withPortalLink,
} from "./templates";

const bank = {
  accountName: "Les Quis Ltd",
  bankName: "Barclays",
  sortCode: "12-34-56",
  accountNumber: "12345678",
  iban: null,
  bic: null,
  note: null,
};

describe("email templates", () => {
  const bookingEmails = [
    paymentRequestEmail({ firstName: "Sam", kind: "deposit", reference: "LQ27-ABCD", arrival: "Sat 15 May 2027", owed: "£500.00", link: "https://x/pay/t", bank, cardOffered: true }),
    paymentReceiptEmail({ firstName: "Sam", reference: "LQ27-ABCD", amount: "£500.00", confirmed: true, paidInFull: false, outstanding: "£1,390.00" }),
    bookingConfirmationEmail({ firstName: "Sam", reference: "LQ27-ABCD", arrival: "a", departure: "b", packageLabel: "p", lake: "l", party: ["Sam"], total: "£1", paid: "£0", outstanding: "£1" }),
  ];

  it("booking emails get a 'Manage your booking' link and never leak the placeholder", () => {
    for (const mail of bookingEmails) {
      const out = withPortalLink(mail, "https://bookings.lesquis.com/my");
      expect(out.html).toContain("https://bookings.lesquis.com/my");
      expect(out.text).toContain("Manage your booking online");
      expect(out.html).not.toContain("{{PORTAL}}");
      expect(withPortalLink(mail, null).html).not.toContain("{{PORTAL}}");
    }
  });

  it("emails that don't go through the booking mailer never contain the placeholder", () => {
    for (const mail of [
      portalLinkEmail({ firstName: "Sam", link: "https://x/my/verify?token=t", minutes: 1440, invited: true }),
      signInEmail("https://x/auth/verify?token=t", 15),
      enquiryReceivedEmail({ firstName: "Sam", arrival: "Sat 15 May 2027", party: "2 anglers", waitlist: false }),
    ])
      expect(mail.html).not.toContain("{{PORTAL}}");
  });

  it("payment emails tell customers which reference to use", () => {
    const mail = bookingEmails[0];
    expect(mail.html).toContain("Please use LQ27-ABCD as the payment reference");
    expect(mail.text).toContain("Payment reference: LQ27-ABCD");
    expect(mail.html).toContain("12-34-56");
  });

  it("escapes customer-provided text", () => {
    const mail = enquiryReceivedEmail({ firstName: "Sam", arrival: "<script>x</script>", party: "2", waitlist: false });
    expect(mail.html).not.toContain("<script>");
  });
});

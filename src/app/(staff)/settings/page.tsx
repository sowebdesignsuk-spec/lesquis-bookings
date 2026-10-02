import Link from "@/components/link";
import { requireUser } from "@/lib/auth/session";
import { Card, PageHeader } from "@/components/ui";

export default async function SettingsPage() {
  await requireUser(["admin"]);
  const sections = [
    {
      href: "/settings/seasons",
      title: "Seasons & weeks",
      text: "Open and close Saturdays, set each week's package, lake capacity, deposits, hold length and prices.",
    },
    {
      href: "/settings/payments",
      title: "Payments",
      text: "Your bank details for transfers, and whether customers can pay deposits or balances by card.",
    },
    {
      href: "/settings/emails",
      title: "Automatic emails",
      text: "Reminders, the after-trip thank you with \"same week next year?\", your review link and the staff morning summary.",
    },
    {
      href: "/settings/facebook",
      title: "Facebook tracking",
      text: "Connect your Meta Pixel so Facebook and Instagram ads get credit for enquiries and bookings.",
    },
    { href: "/settings/documents", title: "Documents", text: "Business name, address and small print on PDF booking confirmations and invoices." },
    { href: "/settings/bait", title: "Bait shop", text: "Connect the lesquis.com WooCommerce bait shop so orders arrive here, matched to bookings." },
    { href: "/settings/swims", title: "Swims", text: "The swims on each lake, as the bailiff sees them on the swim draw screen." },
    { href: "/settings/google", title: "Google Analytics", text: "Send enquiries and confirmed bookings to Google Analytics 4 as key events." },
    { href: "/settings/staff", title: "Staff", text: "Add staff, choose their role, or remove access." },
    {
      href: "/settings/trip-info",
      title: "Trip information",
      text: "What customers read in their online booking: pick-up, travel, food, bait and the swim draw.",
    },
    {
      href: "/settings/website",
      title: "Website widget",
      text: "Get the code that puts the booking calendar and enquiry form on lesquis.com.",
    },
  ];
  return (
    <>
      <PageHeader title="Settings" intro="Only administrators can see this area." />
      <div className="grid gap-4 md:grid-cols-2">
        {sections.map((s) => (
          <Link key={s.href} href={s.href} className="group">
            <Card className="h-full transition group-hover:border-brand">
              <h2 className="text-lg text-brand">{s.title}</h2>
              <p className="mt-1 text-sm text-muted">{s.text}</p>
            </Card>
          </Link>
        ))}
      </div>
    </>
  );
}

import type { Metadata } from "next";
import { Manrope, Noto_Sans } from "next/font/google";
import "./globals.css";

// Les Quis brand fonts (lesquis.com): Manrope for body text, Noto 800 for headings.
const manrope = Manrope({ variable: "--font-manrope", subsets: ["latin"] });
const noto = Noto_Sans({ variable: "--font-noto", subsets: ["latin"], weight: ["700", "800"] });

export const metadata: Metadata = {
  title: "Les Quis Bookings",
  description: "Back-office booking system for Les Quis carp fishing holidays.",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en-GB" className={`${manrope.variable} ${noto.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}

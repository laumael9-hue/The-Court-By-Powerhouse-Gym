import type { Metadata, Viewport } from "next";
import { Barlow_Condensed, Inter } from "next/font/google";
import { DemoBanner } from "@/components/landing/DemoBanner";
import { venue } from "@/config/venue";
import { MotionProvider } from "@/components/motion/MotionProvider";
import { ScrollProgress } from "@/components/motion/ScrollProgress";
import "./globals.css";

// Headline font: matches the logo's fast, slanted feel.
const barlow = Barlow_Condensed({
  variable: "--font-barlow",
  subsets: ["latin"],
  weight: "800",
  style: "italic",
});

// Body font: clean and readable on phones.
const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });

export const metadata: Metadata = {
  title: `${venue.name} | Book the court`,
  description: "Book Cebu's lit outdoor pickleball court in under a minute. Portfolio demo.",
  // Portfolio demo: keep search engines out until the owner approves.
  robots: { index: false, follow: false, googleBot: { index: false, follow: false } },
};

export const viewport: Viewport = { themeColor: "#0b0b0c" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${barlow.variable} ${inter.variable} antialiased`}>
      <body className="min-h-dvh font-sans">
        <MotionProvider>
          <ScrollProgress />
          <DemoBanner />
          {children}
        </MotionProvider>
      </body>
    </html>
  );
}

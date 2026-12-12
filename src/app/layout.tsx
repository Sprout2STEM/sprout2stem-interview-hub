import type { Metadata, Viewport } from "next";
import { Alegreya, Alegreya_Sans } from "next/font/google";
import "./globals.css";
import { DemoBanner } from "@/components/demo-banner";

// One family in two voices: Alegreya (organic, a little calligraphic, like a field journal) for
// headings, and its sans sibling for everything you read and fill in.
const alegreya = Alegreya({ subsets: ["latin"], weight: ["500", "700", "800"], variable: "--font-alegreya", display: "swap" });
const alegreyaSans = Alegreya_Sans({ subsets: ["latin"], weight: ["400", "500", "700"], variable: "--font-alegreya-sans", display: "swap" });

export const metadata: Metadata = {
  title: { default: "Sprout2STEM Interview Hub", template: "%s · Sprout2STEM Interview Hub" },
  description: "Apply, interview and hear back from Sprout2STEM.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#eef4ef" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${alegreya.variable} ${alegreyaSans.variable}`}>
      <body>
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded focus:bg-surface focus:px-3 focus:py-2">
          Skip to main content
        </a>
        <DemoBanner />
        {children}
      </body>
    </html>
  );
}

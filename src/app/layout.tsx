import type { Metadata, Viewport } from "next";
import { Atkinson_Hyperlegible, Pixelify_Sans } from "next/font/google";
import "./globals.css";
import { DemoBanner } from "@/components/demo-banner";
import { LivingSea } from "@/components/sea/living-sea";

// The main Sprout2STEM website's two typefaces: pixel headings and buttons over a body face made to be
// easy to read. next/font downloads them at build time, so visitors' browsers never contact Google.
const pixelify = Pixelify_Sans({ subsets: ["latin"], weight: ["500", "600"], variable: "--font-pixelify", display: "swap" });
const atkinson = Atkinson_Hyperlegible({ subsets: ["latin"], weight: ["400", "700"], variable: "--font-atkinson", display: "swap" });

export const metadata: Metadata = {
  title: { default: "Sprout2STEM Interview Hub", template: "%s · Sprout2STEM Interview Hub" },
  description: "Apply, interview and hear back from Sprout2STEM.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#81cbe8" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${pixelify.variable} ${atkinson.variable}`}>
      <body>
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:bg-surface focus:px-3 focus:py-2">
          Skip to main content
        </a>
        <DemoBanner />
        {children}
        <LivingSea />
      </body>
    </html>
  );
}

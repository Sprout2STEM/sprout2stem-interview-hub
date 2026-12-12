import type { Metadata, Viewport } from "next";
import { Bricolage_Grotesque, DM_Mono, Fraunces } from "next/font/google";
import "./globals.css";
import { DemoBanner } from "@/components/demo-banner";
import { BrandEffects } from "@/components/fx/brand-effects";

// The Sprout2STEM typefaces (as on sprout2stem.onrender.com and the member portal): Bricolage
// Grotesque for text, Fraunces (soft and a little wonky) for headlines, DM Mono for small labels.
const bricolage = Bricolage_Grotesque({ subsets: ["latin"], axes: ["opsz"], variable: "--font-bricolage", display: "swap" });
const fraunces = Fraunces({ subsets: ["latin"], axes: ["SOFT", "WONK", "opsz"], variable: "--font-fraunces", display: "swap" });
const dmMono = DM_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-dm-mono", display: "swap" });

export const metadata: Metadata = {
  title: { default: "Sprout2STEM Interview Hub", template: "%s · Sprout2STEM Interview Hub" },
  description: "Apply, interview and hear back from Sprout2STEM.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#04130b" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${bricolage.variable} ${fraunces.variable} ${dmMono.variable}`}>
      <body>
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded focus:bg-surface focus:px-3 focus:py-2">
          Skip to main content
        </a>
        <DemoBanner />
        <BrandEffects />
        {children}
      </body>
    </html>
  );
}

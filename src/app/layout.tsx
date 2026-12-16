import type { Metadata, Viewport } from "next";
import { Cormorant_Garamond, Manrope } from "next/font/google";
import "./globals.css";
import { DemoBanner } from "@/components/demo-banner";
import { Scene } from "@/components/scene";
import { SiteLife } from "@/components/fx/site-life";

// The cinema skill's type rule: titles in a light serif, bold sans beneath, interface text in a
// clean medium-weight sans. Cormorant Garamond for titles; Manrope for everything else.
const cormorant = Cormorant_Garamond({ subsets: ["latin"], weight: ["300", "400", "500"], style: ["normal", "italic"], variable: "--font-cormorant", display: "swap" });
const manrope = Manrope({ subsets: ["latin"], weight: ["400", "500", "700", "800"], variable: "--font-manrope", display: "swap" });

export const metadata: Metadata = {
  title: { default: "Sprout2STEM Interview Hub", template: "%s · Sprout2STEM Interview Hub" },
  description: "Apply, interview and hear back from Sprout2STEM.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#071012" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${cormorant.variable} ${manrope.variable}`}>
      <body>
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded focus:bg-surface focus:px-3 focus:py-2">
          Skip to main content
        </a>
        <Scene />
        <SiteLife />
        <DemoBanner />
        {children}
      </body>
    </html>
  );
}

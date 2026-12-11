import type { NextConfig } from "next";

const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(self), microphone=(self), display-capture=(self), geolocation=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  // A hosted demonstration should never appear in search results.
  ...(process.env.DEMO_SHOW_SIGNIN_CODES === "true" ? [{ key: "X-Robots-Tag", value: "noindex, nofollow" }] : []),
];

const nextConfig: NextConfig = {
  // The end-to-end suite builds into its own folder so it never disturbs a running dev server.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  poweredByHeader: false,
  serverExternalPackages: ["postgres", "nodemailer"],
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  // Accounts were removed on 2026-12-11: old links go to the open request form or the admin page.
  // Temporary (307) so the old paths could be reused one day.
  async redirects() {
    const toApply = ["/sign-in", "/sign-up", "/forgot-password", "/start/:path*", "/apply/continue", "/portal/:path*", "/guardian/:path*"];
    return [
      ...toApply.map((source) => ({ source, destination: "/apply", permanent: false })),
      { source: "/hub/:path*", destination: "/admin", permanent: false },
    ];
  },
};

export default nextConfig;

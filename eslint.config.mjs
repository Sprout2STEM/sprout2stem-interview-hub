import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const config = [
  ...nextVitals,
  ...nextTs,
  {
    ignores: [".next/**", ".next-e2e/**", "node_modules/**", ".local/**", "coverage/**", "playwright-report/**", "test-results/**", "next-env.d.ts", "public/mediapipe/**", ".superpowers/**"],
  },
  {
    // Applicant-facing code must never import staff-side data access or evaluation code.
    files: ["src/app/(applicant)/**", "src/app/(public)/**", "src/lib/applicant/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            { group: ["@/lib/staff/*", "@/lib/staff"], message: "Applicant code must not import staff data access." },
            { group: ["@/lib/db/staff*"], message: "Applicant code must use the applicant database connection." },
          ],
        },
      ],
    },
  },
];

export default config;

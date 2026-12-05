// Development helper: prints the current authenticator code for a SYNTHETIC demo staff account.
import postgres from "postgres";
import { loadEnv, requireEnv } from "./lib/env";

loadEnv();
if (process.env.APP_ENV !== "development") {
  console.error("dev:totp only works in development.");
  process.exit(1);
}
const email = (process.argv[2] ?? "").toLowerCase();
if (!email.endsWith("@demo.sprout2stem.test")) {
  console.error("Usage: npm run dev:totp -- <name>@demo.sprout2stem.test (synthetic demo accounts only)");
  process.exit(1);
}
const { decryptField } = await import("../src/lib/crypto");
const { currentStep, totpAt } = await import("../src/lib/auth/totp");
const sql = postgres(requireEnv("DATABASE_URL_ADMIN"), { max: 1, onnotice: () => {} });
const [row] = await sql<{ secret_enc: string }[]>`select f.secret_enc from hub_auth.totp_factors f join hub_auth.users u on u.id = f.user_id where u.email = ${email}`;
await sql.end();
if (!row) {
  console.error("No authenticator set up for that account.");
  process.exit(1);
}
const secret = decryptField(row.secret_enc)!;
const step = currentStep();
console.log(`Current code: ${totpAt(secret, step)} (valid for ${30 - (Math.floor(Date.now() / 1000) % 30)}s)`);

// Applies database migrations using DATABASE_URL_ADMIN. In development it also sets the local
// runtime-role passwords. In production, set role passwords once with scripts/set-role-passwords.ts.
import { LOCAL_DEFAULTS, loadEnv, requireEnv } from "./lib/env";
import { runMigrations, setRolePasswords } from "./lib/migrate-lib";

loadEnv();
const adminUrl = requireEnv("DATABASE_URL_ADMIN");
const result = await runMigrations(adminUrl, (m) => console.log(m));
console.log(`Migrations: ${result.applied.length} applied, ${result.skipped.length} already applied.`);
if ((process.env.APP_ENV ?? "development") === "development") {
  await setRolePasswords(adminUrl, LOCAL_DEFAULTS.rolePasswords);
  console.log("Local runtime role passwords set.");
}

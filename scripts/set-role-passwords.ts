// Production setup: gives each runtime database role a new random password and prints the
// connection strings ONCE. Run it from an officer's own computer with DATABASE_URL_ADMIN set,
// copy the output straight into the password manager and the hosting environment, then clear
// the terminal. Nothing is written to disk.
//
//   npm run db:set-role-passwords
//   Optional: ROLE_URL_HOST / ROLE_URL_PORT (e.g. a connection pooler), ROLE_USER_SUFFIX
//   (some poolers expect "role.project-ref" user names).
import { randomBytes } from "node:crypto";
import { loadEnv, requireEnv } from "./lib/env";
import { setRolePasswords } from "./lib/migrate-lib";

loadEnv();
const admin = new URL(requireEnv("DATABASE_URL_ADMIN"));
const roles = {
  DATABASE_URL_AUTH: "hub_auth_rt",
  DATABASE_URL_APPLICANT: "hub_applicant_rt",
  DATABASE_URL_STAFF: "hub_staff_rt",
  DATABASE_URL_JOBS: "hub_jobs_rt",
  DATABASE_URL_BACKUP: "hub_backup_ro",
} as const;

const passwords: Record<string, string> = {};
for (const role of Object.values(roles)) passwords[role] = randomBytes(24).toString("base64url");
await setRolePasswords(admin.toString(), passwords);

const host = process.env.ROLE_URL_HOST ?? admin.hostname;
const port = process.env.ROLE_URL_PORT || admin.port || "5432";
const suffix = process.env.ROLE_USER_SUFFIX ?? "";
const db = admin.pathname.replace(/^\//, "") || "postgres";
const ssl = admin.searchParams.get("sslmode") ? `?sslmode=${admin.searchParams.get("sslmode")}` : "?sslmode=require";

console.log("New runtime role passwords are active. Store these now; they are not saved anywhere.\n");
for (const [name, role] of Object.entries(roles)) {
  const note = name === "DATABASE_URL_BACKUP" ? "   # officer's computer only, never the hosting environment" : "";
  console.log(`${name}=postgres://${role}${suffix}:${passwords[role]}@${host}:${port}/${db}${ssl}${note}`);
}
console.log("\nPrevious passwords stopped working immediately. Update the hosting environment and redeploy.");

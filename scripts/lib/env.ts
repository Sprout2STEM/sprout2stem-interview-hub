import { existsSync } from "node:fs";
import path from "node:path";

/** Loads .env.local (then .env) for scripts. Existing environment variables win. */
export function loadEnv(root = process.cwd()): void {
  for (const file of [".env.local", ".env"]) {
    const full = path.join(root, file);
    if (existsSync(full)) {
      process.loadEnvFile(full);
    }
  }
}

export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing environment variable ${name}. Copy .env.example to .env.local.`);
  }
  return value;
}

/** Local development defaults (match .env.example). Never used when APP_ENV=production. */
export const LOCAL_DEFAULTS = {
  port: 54329,
  database: "hub",
  adminUser: "postgres",
  adminPassword: "postgres",
  rolePasswords: {
    hub_auth_rt: "dev_auth_pw",
    hub_applicant_rt: "dev_applicant_pw",
    hub_staff_rt: "dev_staff_pw",
    hub_jobs_rt: "dev_jobs_pw",
    hub_backup_ro: "dev_backup_pw",
  } as Record<string, string>,
};

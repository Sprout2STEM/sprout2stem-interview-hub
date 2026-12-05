import { inject } from "vitest";
import { TEST_ROLE_PASSWORDS } from "./constants";

const port = inject("dbPort");
const url = (role: string) => `postgres://${role}:${TEST_ROLE_PASSWORDS[role]}@127.0.0.1:${port}/hub`;

process.env.APP_ENV = "test";
process.env.DATABASE_URL_AUTH = url("hub_auth_rt");
process.env.DATABASE_URL_APPLICANT = url("hub_applicant_rt");
process.env.DATABASE_URL_STAFF = url("hub_staff_rt");
process.env.DATABASE_URL_JOBS = url("hub_jobs_rt");
process.env.DATABASE_URL_BACKUP = url("hub_backup_ro");
process.env.DATABASE_URL_ADMIN = inject("adminUrl");
process.env.SESSION_PEPPER = "test-session-pepper-0123456789abcdef";
process.env.FIELD_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
process.env.TOMBSTONE_PEPPER = "test-tombstone-pepper-0123456789";
process.env.EMAIL_PROVIDER = "manual";
process.env.DEFAULT_CHAPTER_SLUG = "sprout2stem";

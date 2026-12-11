import "server-only";
import { z } from "zod";

const schema = z.object({
  APP_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_BASE_URL: z.string().url().default("http://localhost:3000"),
  DEFAULT_CHAPTER_SLUG: z.string().min(1).default("sprout2stem"),
  DATABASE_URL_AUTH: z.string().min(1),
  DATABASE_URL_APPLICANT: z.string().min(1),
  DATABASE_URL_STAFF: z.string().min(1),
  DATABASE_URL_JOBS: z.string().min(1),
  DATABASE_POOLER_MODE: z.string().optional().transform((v) => v === "true"),
  SESSION_PEPPER: z.string().min(24),
  FIELD_ENCRYPTION_KEY: z.string().min(40),
  // Set only while rotating keys: values encrypted with the old key stay readable until re-encrypted.
  FIELD_ENCRYPTION_KEY_PREVIOUS: z.string().min(40).optional().or(z.literal("").transform(() => undefined)),
  TOMBSTONE_PEPPER: z.string().min(24),
  JOBS_TICK_SECRET: z.string().min(16).optional(),
  // Sent by Vercel Schedules (path target) as `Authorization: Bearer <CRON_SECRET>`.
  CRON_SECRET: z.string().min(16).optional(),
  EMAIL_PROVIDER: z.enum(["manual", "resend", "smtp"]).default("manual"),
  EMAIL_FROM: z.string().default("Sprout2STEM Recruitment <recruitment@example.invalid>"),
  EMAIL_REPLY_TO: z.string().optional(),
  RESEND_API_KEY: z.string().optional(),
  // smtp: the organization's own Google account (smtp.gmail.com, an app password, 2-Step Verification on)
  SMTP_HOST: z.string().default("smtp.gmail.com"),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(465),
  SMTP_SECURE: z.string().optional().transform((v) => v !== "false"),
  SMTP_USER: z.string().optional(),
  // Where /admin password setup and reset codes go. Defaults to SMTP_USER (the Sprout2STEM Gmail).
  ADMIN_EMAIL: z.string().email().optional().or(z.literal("").transform(() => undefined)),
  SMTP_PASSWORD: z.string().optional(),
  EMAIL_DAILY_LIMIT: z.coerce.number().int().min(0).max(100).default(90),
  EMAIL_MONTHLY_LIMIT: z.coerce.number().int().min(0).max(3000).default(2700),
  DEV_SHOW_SIGNIN_CODES: z.string().optional().transform((v) => v === "true"),
  // Hosted public demonstration only: show sign-in codes on screen while the Hub is in synthetic-data
  // mode and email is manual. Stops automatically when the data mode is switched to real.
  DEMO_SHOW_SIGNIN_CODES: z.string().optional().transform((v) => v === "true"),
  VIDEO_PROVIDER: z.enum(["meet"]).default("meet"),
  // Authenticator-app step for leaders (Super Admin, President, coordinator, department leads).
  // "required" (default) or "off" (owner's decision for the live site; sign-in is then password + emailed code).
  STAFF_TWO_STEP: z.enum(["required", "off"]).default("required"),
});

export type AppConfig = z.infer<typeof schema>;

let cached: AppConfig | undefined;

export function config(): AppConfig {
  if (!cached) {
    const parsed = schema.safeParse(process.env);
    if (!parsed.success) {
      const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
      throw new Error(`Invalid configuration: ${issues}. See .env.example.`);
    }
    if (parsed.data.APP_ENV === "production") {
      if (parsed.data.SESSION_PEPPER.startsWith("change-me") || parsed.data.TOMBSTONE_PEPPER.startsWith("change-me")) {
        throw new Error("Production secrets still use development placeholders.");
      }
      if (parsed.data.EMAIL_PROVIDER === "resend" && !parsed.data.RESEND_API_KEY) {
        throw new Error("EMAIL_PROVIDER=resend requires RESEND_API_KEY.");
      }
      if (parsed.data.EMAIL_PROVIDER === "smtp" && (!parsed.data.SMTP_USER || !parsed.data.SMTP_PASSWORD)) {
        throw new Error("EMAIL_PROVIDER=smtp requires SMTP_USER and SMTP_PASSWORD.");
      }
    }
    cached = parsed.data;
  }
  return cached;
}

/** Sign-in codes are shown on screen only in development with the manual email provider. */
export function canShowDevCodes(): boolean {
  const c = config();
  return c.APP_ENV === "development" && c.EMAIL_PROVIDER === "manual" && c.DEV_SHOW_SIGNIN_CODES;
}

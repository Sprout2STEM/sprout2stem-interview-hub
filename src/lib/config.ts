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
  TOMBSTONE_PEPPER: z.string().min(24),
  JOBS_TICK_SECRET: z.string().min(16).optional(),
  EMAIL_PROVIDER: z.enum(["manual", "resend"]).default("manual"),
  EMAIL_FROM: z.string().default("Sprout2STEM Recruitment <recruitment@example.invalid>"),
  EMAIL_REPLY_TO: z.string().optional(),
  RESEND_API_KEY: z.string().optional(),
  EMAIL_DAILY_LIMIT: z.coerce.number().int().min(0).max(100).default(90),
  EMAIL_MONTHLY_LIMIT: z.coerce.number().int().min(0).max(3000).default(2700),
  DEV_SHOW_SIGNIN_CODES: z.string().optional().transform((v) => v === "true"),
  VIDEO_PROVIDER: z.enum(["meet"]).default("meet"),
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

import "server-only";
import type postgres from "postgres";
import { config } from "@/lib/config";
import { pool } from "./pools";

export type Tx = postgres.TransactionSql;

async function setContext(tx: Tx, userId: string | null, chapterId: string | null, actorKind: string) {
  await tx`select set_config('app.user_id', ${userId ?? ""}, true),
                  set_config('app.chapter_id', ${chapterId ?? ""}, true),
                  set_config('app.actor_kind', ${actorKind}, true)`;
}

/** Applicant-facing work. Runs as hub_applicant_rt with the applicant's identity. */
export async function withApplicant<T>(userId: string | null, fn: (tx: Tx) => Promise<T>): Promise<T> {
  const chapterId = await defaultChapterId();
  return (await pool("applicant").begin(async (tx) => {
    await setContext(tx, userId, chapterId, "applicant");
    return fn(tx);
  })) as T;
}

/** Staff work. Runs as hub_staff_rt; row-level security scopes every query to the user's roles. */
export async function withStaff<T>(userId: string, fn: (tx: Tx) => Promise<T>, chapterId?: string): Promise<T> {
  const chapter = chapterId ?? (await defaultChapterId());
  return (await pool("staff").begin(async (tx) => {
    await setContext(tx, userId, chapter, "staff");
    return fn(tx);
  })) as T;
}

/** Scheduled jobs. Runs as hub_jobs_rt, which cannot read scores, evidence or notes. */
export async function withJobs<T>(chapterId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return (await pool("jobs").begin(async (tx) => {
    await setContext(tx, null, chapterId, "system");
    return fn(tx);
  })) as T;
}

/** Sign-in tables only (schema hub_auth). */
export function authSql(): postgres.Sql {
  return pool("auth");
}

let chapterCache: { slug: string; id: string } | undefined;

export async function defaultChapterId(): Promise<string> {
  const slug = config().DEFAULT_CHAPTER_SLUG;
  if (chapterCache?.slug === slug) return chapterCache.id;
  const rows = await pool("applicant")<{ id: string }[]>`select id from hub.chapters where slug = ${slug}`;
  const id = rows[0]?.id;
  if (!id) throw new Error(`Chapter "${slug}" not found. Run \`npm run db:seed\` or create the chapter.`);
  chapterCache = { slug, id };
  return id;
}

export async function allChapterIds(): Promise<string[]> {
  const rows = await pool("jobs")<{ id: string }[]>`select id from hub.chapters order by created_at`;
  return rows.map((r) => r.id);
}

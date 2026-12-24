import "server-only";
import { config } from "@/lib/config";

/** The full link people open to join a Sprout2STEM meeting. */
export function meetingUrl(slug: string): string {
  return new URL(`/m/${slug}`, config().APP_BASE_URL).toString();
}

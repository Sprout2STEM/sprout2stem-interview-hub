// Runs the scheduled job tick once (email queue, reminders, decision release, retention report).
// Usable from a terminal, a local loop (`npm run dev` runs it every minute) or a scheduler.
import { loadEnv } from "./lib/env";

loadEnv();
const { runTick } = await import("../src/lib/jobs/tick");
const report = await runTick();
if (!process.argv.includes("--quiet") || report.released || report.emails.sent || report.emails.failed) {
  console.log(`[jobs] ${JSON.stringify(report)}`);
}
process.exit(0);
